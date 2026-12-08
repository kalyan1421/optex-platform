import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { csvDocument } from '../../common/csv';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import type { ClosureLike } from '../appointments/closures';
import type { DoctorLeave, DoctorShift } from '../appointments/doctor-availability';
import {
  normalizeDayBreaks,
  normalizeSlotMinutes,
  type Weekday,
  type Window,
} from '../appointments/slot-schedule';
import type {
  ClinicUtilisationQueryDto,
  ClinicUtilisationResponse,
  ClinicUtilisationRow,
} from './dto/branch-pnl.dto';
import { addDays, resolveReportRange } from './report-math';
import { daySupply, slotsTaken, utilisationRates, weekdayOf } from './utilisation-math';

interface BranchDbRow {
  id: string;
  name: string;
  is_active: boolean;
  hours: Record<string, unknown> | null;
  breaks: Record<string, unknown> | null;
  capacity: number | null;
  slot_minutes: number | null;
}

interface AppointmentDbRow {
  branch_id: string;
  optometrist_id: string | null;
  status: string;
  consultation_type_id: string | null;
}

const PAGE = 1000;
const ROW_CAP = 50000;

function windowOf(v: unknown): Window | null {
  return Array.isArray(v) && v.length >= 2 && typeof v[0] === 'string' && typeof v[1] === 'string'
    ? [v[0], v[1]]
    : null;
}

interface Tally {
  booked: number;
  bookedSlots: number;
  completed: number;
  noShow: number;
}
const emptyTally = (): Tally => ({ booked: 0, bookedSlots: 0, completed: 0, noShow: 0 });

/**
 * SPEC-12 C: clinic utilisation per branch and optometrist. Slot supply comes
 * from the booking rules (`utilisation-math.ts` → `slot-availability.ts`):
 * opening hours, breaks, closures (0087), optometrist schedules and leave
 * (0083). Demand is the non-cancelled appointments in the range.
 *
 * Permission `reports.read`; branch-scoped staff see their own branch only.
 */
@Injectable()
export class ClinicUtilisationService {
  constructor(private readonly supabase: SupabaseService) {}

  async report(
    query: ClinicUtilisationQueryDto,
    user: AuthUser,
  ): Promise<ClinicUtilisationResponse> {
    const range = resolveReportRange(query);
    const scoped = !!user.branchId;
    const branchId = user.branchId ?? query.branchId ?? null;

    const branches = await this.branches(branchId);
    const ids = branches.map((b) => b.id);
    if (ids.length === 0) {
      return {
        period: { from: range.from, to: range.to, days: range.days },
        branchId,
        scoped,
        items: [],
      };
    }

    const [closures, shifts, leave, doctors, appointments] = await Promise.all([
      this.closures(ids, range.from, range.to),
      this.shifts(ids),
      this.leave(range.from, range.to),
      this.doctors(ids),
      this.appointments(ids, range.fromIso, range.toIso),
    ]);
    const durations = await this.durations(appointments);
    const names = new Map(doctors.map((d) => [d.auth_user_id, d.full_name]));
    const missingNames = [
      ...new Set(
        [...shifts.map((s) => s.shift.optometristId), ...appointments.map((a) => a.optometrist_id)]
          .filter((id): id is string => !!id)
          .filter((id) => !names.has(id)),
      ),
    ];
    for (const s of await this.staffNames(missingNames)) names.set(s.auth_user_id, s.full_name);

    const items: ClinicUtilisationRow[] = [];
    for (const b of branches) {
      const slotMinutes = normalizeSlotMinutes(b.slot_minutes);
      const capacity = b.capacity ?? 1;
      const branchShifts = shifts.filter((s) => s.branchId === b.id).map((s) => s.shift);
      const branchAppts = appointments.filter((a) => a.branch_id === b.id);
      const optometristIds = [
        ...new Set([
          ...doctors.filter((d) => d.branch_id === b.id).map((d) => d.auth_user_id),
          ...branchShifts.map((s) => s.optometristId),
          ...branchAppts.map((a) => a.optometrist_id).filter((id): id is string => !!id),
        ]),
      ];

      // Supply, day by day.
      let branchSlots = 0;
      const supply = new Map<string, number>(optometristIds.map((id) => [id, 0]));
      for (let date = range.from; date <= range.to; date = addDays(date, 1)) {
        const weekday: Weekday = weekdayOf(date);
        const day = daySupply({
          date,
          hours: windowOf(b.hours?.[weekday]),
          breaks: normalizeDayBreaks(b.breaks?.[weekday]) as Window[],
          closures: closures.filter(
            (c) => c.closed_on === date && (c.branch_id === null || c.branch_id === b.id),
          ),
          slotMinutes,
          capacity,
          shifts: branchShifts,
          leave,
          optometristIds,
        });
        branchSlots += day.branchSlots;
        for (const [id, n] of day.byOptometrist) supply.set(id, (supply.get(id) ?? 0) + n);
      }

      // Demand.
      const total = emptyTally();
      const byDoctor = new Map<string, Tally>();
      const unassigned = emptyTally();
      for (const a of branchAppts) {
        const taken = slotsTaken(
          a.consultation_type_id ? (durations.get(a.consultation_type_id) ?? null) : null,
          slotMinutes,
        );
        const tallies = [total, a.optometrist_id ? null : unassigned];
        if (a.optometrist_id) {
          if (!byDoctor.has(a.optometrist_id)) byDoctor.set(a.optometrist_id, emptyTally());
          tallies.push(byDoctor.get(a.optometrist_id)!);
        }
        for (const t of tallies) {
          if (!t) continue;
          t.booked += 1;
          t.bookedSlots += taken;
          if (a.status === 'completed') t.completed += 1;
          if (a.status === 'no_show') t.noShow += 1;
        }
      }

      const base = { branchId: b.id, branchName: b.name };
      items.push({
        ...base,
        optometristId: null,
        optometristName: null,
        kind: 'branch',
        availableSlots: branchSlots,
        ...total,
        ...utilisationRates({ availableSlots: branchSlots, ...total }),
      });
      const doctorRows = optometristIds
        .map((id) => {
          const t = byDoctor.get(id) ?? emptyTally();
          const available = supply.get(id) ?? 0;
          return {
            ...base,
            optometristId: id,
            optometristName: names.get(id) ?? null,
            kind: 'optometrist' as const,
            availableSlots: available,
            ...t,
            ...utilisationRates({ availableSlots: available, ...t }),
          };
        })
        .sort((x, y) => (x.optometristName ?? '').localeCompare(y.optometristName ?? ''));
      items.push(...doctorRows);
      if (unassigned.booked > 0) {
        items.push({
          ...base,
          optometristId: null,
          optometristName: null,
          kind: 'unassigned',
          availableSlots: null,
          ...unassigned,
          ...utilisationRates({ availableSlots: null, ...unassigned }),
        });
      }
    }

    return {
      period: { from: range.from, to: range.to, days: range.days },
      branchId,
      scoped,
      items,
    };
  }

  async reportCsv(query: ClinicUtilisationQueryDto, user: AuthUser): Promise<string> {
    const report = await this.report(query, user);
    return csvDocument(
      [
        'Branch',
        'Row',
        'Optometrist',
        'Available slots',
        'Booked',
        'Booked slots',
        'Completed',
        'No-shows',
        'Utilisation %',
        'No-show %',
      ],
      report.items.map((r) => [
        r.branchName,
        r.kind === 'branch'
          ? 'Branch total'
          : r.kind === 'unassigned'
            ? 'Unassigned'
            : 'Optometrist',
        r.optometristName ?? (r.kind === 'optometrist' ? r.optometristId : ''),
        r.availableSlots,
        r.booked,
        r.bookedSlots,
        r.completed,
        r.noShow,
        r.utilisationPct,
        r.noShowPct,
      ]),
    );
  }

  // ── reads ──────────────────────────────────────────────────────────────────

  private async branches(branchId: string | null): Promise<BranchDbRow[]> {
    let q = this.supabase.client
      .from('branches')
      .select('id, name, is_active, hours, breaks, capacity, slot_minutes')
      .order('name');
    q = branchId ? q.eq('id', branchId) : q.eq('is_active', true);
    const { data, error } = await q.returns<BranchDbRow[]>();
    if (error) throw toHttpException(error);
    return data ?? [];
  }

  private async closures(ids: string[], from: string, to: string) {
    const { data, error } = await this.supabase.client
      .from('branch_closures')
      .select('branch_id, closed_on, start_time, end_time, reason')
      .gte('closed_on', from)
      .lte('closed_on', to)
      .or(`branch_id.is.null,branch_id.in.(${ids.join(',')})`)
      .returns<(ClosureLike & { closed_on: string })[]>();
    if (error) throw toHttpException(error);
    return data ?? [];
  }

  private async shifts(ids: string[]): Promise<{ branchId: string; shift: DoctorShift }[]> {
    const { data, error } = await this.supabase.client
      .from('optometrist_schedules')
      .select('optometrist_id, branch_id, weekday, start_time, end_time')
      .in('branch_id', ids)
      .returns<
        {
          optometrist_id: string;
          branch_id: string;
          weekday: Weekday;
          start_time: string;
          end_time: string;
        }[]
      >();
    if (error) throw toHttpException(error);
    return (data ?? []).map((r) => ({
      branchId: r.branch_id,
      shift: {
        optometristId: r.optometrist_id,
        weekday: r.weekday,
        start: r.start_time,
        end: r.end_time,
      },
    }));
  }

  private async leave(from: string, to: string): Promise<DoctorLeave[]> {
    const { data, error } = await this.supabase.client
      .from('optometrist_leave')
      .select('optometrist_id, start_date, end_date')
      .lte('start_date', to)
      .gte('end_date', from)
      .returns<{ optometrist_id: string; start_date: string; end_date: string }[]>();
    if (error) throw toHttpException(error);
    return (data ?? []).map((l) => ({
      optometristId: l.optometrist_id,
      startDate: l.start_date,
      endDate: l.end_date,
    }));
  }

  private async doctors(ids: string[]) {
    const { data, error } = await this.supabase.client
      .from('staff_users')
      .select('auth_user_id, full_name, branch_id')
      .eq('role_id', 'doctor')
      .is('deactivated_at', null)
      .in('branch_id', ids)
      .returns<{ auth_user_id: string; full_name: string; branch_id: string }[]>();
    if (error) throw toHttpException(error);
    return data ?? [];
  }

  private async staffNames(authIds: string[]) {
    if (authIds.length === 0) return [];
    const { data, error } = await this.supabase.client
      .from('staff_users')
      .select('auth_user_id, full_name')
      .in('auth_user_id', authIds)
      .returns<{ auth_user_id: string; full_name: string }[]>();
    if (error) throw toHttpException(error);
    return data ?? [];
  }

  private async appointments(
    ids: string[],
    fromIso: string,
    toIso: string,
  ): Promise<AppointmentDbRow[]> {
    const out: AppointmentDbRow[] = [];
    for (let offset = 0; offset < ROW_CAP; offset += PAGE) {
      const { data, error } = await this.supabase.client
        .from('appointments')
        .select('branch_id, optometrist_id, status, consultation_type_id')
        .in('branch_id', ids)
        .gte('scheduled_at', fromIso)
        .lt('scheduled_at', toIso)
        .neq('status', 'cancelled')
        .order('id')
        .range(offset, offset + PAGE - 1)
        .returns<AppointmentDbRow[]>();
      if (error) throw toHttpException(error);
      const batch = data ?? [];
      out.push(...batch);
      if (batch.length < PAGE) break;
    }
    return out;
  }

  private async durations(appts: AppointmentDbRow[]): Promise<Map<string, number>> {
    const ids = [
      ...new Set(appts.map((a) => a.consultation_type_id).filter((id): id is string => !!id)),
    ];
    const out = new Map<string, number>();
    if (ids.length === 0) return out;
    const { data, error } = await this.supabase.client
      .from('consultation_types')
      .select('id, duration_minutes')
      .in('id', ids)
      .returns<{ id: string; duration_minutes: number | null }[]>();
    if (error) throw toHttpException(error);
    for (const r of data ?? []) if (r.duration_minutes) out.set(r.id, r.duration_minutes);
    return out;
  }
}
