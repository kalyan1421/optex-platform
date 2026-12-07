import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import type {
  AppointmentSettingsView,
  UpdateAppointmentSettingsDto,
} from './dto/appointment-settings.dto';
import {
  WEEKDAYS,
  isHhMm,
  normalizeDayBreaks,
  normalizeSlotMinutes,
  validateSlotSettings,
  type Window,
} from './slot-schedule';

export const INVALID_SLOT_SETTINGS = 'INVALID_SLOT_SETTINGS';

interface BranchScheduleRow {
  id: string;
  name: string;
  is_active: boolean;
  hours: Record<string, unknown> | null;
  breaks: Record<string, unknown> | null;
  capacity: number | null;
  slot_minutes: number | null;
}

const COLUMNS = 'id, name, is_active, hours, breaks, capacity, slot_minutes';

/**
 * Per-branch appointment slot settings (wave 3, admin-ops): slot length,
 * opening hours per weekday, breaks, max bookings per slot. Stored on
 * `branches` (hours 0001, breaks 0015, capacity 0018, slot_minutes 0072) and
 * read by `AppointmentsService` for the public slots endpoint and booking.
 *
 * Branch-scoped callers (Branch Manager) see and edit only their own branch;
 * another branch is a 404, matching the other branch-scoped surfaces.
 */
@Injectable()
export class AppointmentSettingsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(user: AuthUser): Promise<AppointmentSettingsView[]> {
    let q = this.supabase.client.from('branches').select(COLUMNS).order('name');
    if (user.branchId) q = q.eq('id', user.branchId);
    const { data, error } = await q;
    if (error) throw toHttpException(error);
    return ((data ?? []) as BranchScheduleRow[]).map((r) => this.toView(r));
  }

  async get(branchId: string, user: AuthUser): Promise<AppointmentSettingsView> {
    return this.toView(await this.load(branchId, user));
  }

  async update(
    branchId: string,
    dto: UpdateAppointmentSettingsDto,
    user: AuthUser,
  ): Promise<AppointmentSettingsView> {
    const before = await this.load(branchId, user);

    const hours: Record<string, Window | null> = {};
    const breaks: Record<string, Window[]> = {};
    const unknownDays = [...Object.keys(dto.hours ?? {}), ...Object.keys(dto.breaks ?? {})].filter(
      (d) => !(WEEKDAYS as readonly string[]).includes(d),
    );
    for (const day of WEEKDAYS) {
      const h = dto.hours?.[day];
      hours[day] = Array.isArray(h) ? ([h[0], h[1]] as Window) : null;
      const b = dto.breaks?.[day];
      breaks[day] = Array.isArray(b) ? (b as Window[]) : [];
    }

    const problems = validateSlotSettings({
      slotMinutes: dto.slotMinutes,
      capacity: dto.capacity,
      hours,
      breaks,
    });
    if (unknownDays.length) problems.unshift(`unknown weekday key(s): ${unknownDays.join(', ')}`);
    for (const day of WEEKDAYS) {
      for (const w of breaks[day]) {
        if (!Array.isArray(w) || w.length !== 2 || !isHhMm(w[0]) || !isHhMm(w[1])) {
          problems.push(`${day}: each break must be ["HH:MM","HH:MM"]`);
          break;
        }
      }
    }
    if (problems.length) {
      throw new BadRequestException({
        code: INVALID_SLOT_SETTINGS,
        // An array: the exception filter forwards `message` (not extra keys),
        // and the admin page lists every problem.
        message: problems,
      });
    }

    // Breaks are stored as arrays of windows (0072); closed days as null.
    const storedBreaks: Record<string, Window[] | null> = {};
    for (const day of WEEKDAYS) storedBreaks[day] = breaks[day].length ? breaks[day] : null;

    const { data, error } = await this.supabase.client
      .from('branches')
      .update({
        slot_minutes: dto.slotMinutes,
        capacity: dto.capacity,
        hours,
        breaks: storedBreaks,
      })
      .eq('id', branchId)
      .select(COLUMNS)
      .maybeSingle<BranchScheduleRow>();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Branch not found');

    const after = this.toView(data);
    await this.auditLog.record({
      actor: user,
      action: 'appointments.settings_update',
      resourceType: 'branches',
      resourceId: branchId,
      before: this.toView(before),
      after,
    });
    return after;
  }

  private async load(branchId: string, user: AuthUser): Promise<BranchScheduleRow> {
    if (user.branchId && user.branchId !== branchId) {
      throw new NotFoundException('Branch not found');
    }
    const { data, error } = await this.supabase.client
      .from('branches')
      .select(COLUMNS)
      .eq('id', branchId)
      .maybeSingle<BranchScheduleRow>();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Branch not found');
    return data;
  }

  private toView(r: BranchScheduleRow): AppointmentSettingsView {
    const hours: Record<string, Window | null> = {};
    const breaks: Record<string, Window[]> = {};
    for (const day of WEEKDAYS) {
      const h = r.hours?.[day];
      hours[day] =
        Array.isArray(h) && h.length === 2 && isHhMm(h[0]) && isHhMm(h[1]) ? [h[0], h[1]] : null;
      breaks[day] = normalizeDayBreaks(r.breaks?.[day]);
    }
    return {
      branchId: r.id,
      branchName: r.name,
      isActive: r.is_active,
      slotMinutes: normalizeSlotMinutes(r.slot_minutes),
      capacity: r.capacity ?? 1,
      hours,
      breaks,
    };
  }
}
