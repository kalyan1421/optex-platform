import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { validateDoctorSchedule, validateLeave } from './clinic-followup-rules';
import type {
  CreateConsultationTypeDto,
  CreateLeaveDto,
  LeaveQueryDto,
  ReplaceScheduleDto,
  UpdateConsultationTypeDto,
} from './dto/clinic-settings.dto';
import { nairobiToday } from './consultation-rules';

const TYPE_COLUMNS =
  'id, name, duration_minutes, fee_kes, active, sort_order, owner_to_confirm, created_at, updated_at';

export interface ConsultationTypeRow {
  id: string;
  name: string;
  duration_minutes: number;
  fee_kes: number;
  active: boolean;
  sort_order: number;
  owner_to_confirm: boolean;
  created_at: string;
  updated_at: string;
}

export interface ScheduleRow {
  id: string;
  optometrist_id: string;
  branch_id: string;
  weekday: string;
  start_time: string;
  end_time: string;
}

export interface LeaveRow {
  id: string;
  optometrist_id: string;
  start_date: string;
  end_date: string;
  reason: string | null;
  created_at: string;
}

/**
 * Clinic configuration (R5 follow-ups): consultation types (0082) and the
 * optometrists' weekly working pattern and leave (0083). Writes need
 * `clinic.manage` (Super Admin by default) and are audit-logged; a
 * branch-scoped holder only edits patterns at their own branch.
 */
@Injectable()
export class ClinicSettingsService {
  private readonly logger = new Logger(ClinicSettingsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  // ── Consultation types ────────────────────────────────────────────────────

  async listTypes(includeInactive: boolean): Promise<ConsultationTypeRow[]> {
    let q = this.db
      .from('consultation_types')
      .select(TYPE_COLUMNS)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true });
    if (!includeInactive) q = q.eq('active', true);
    const { data, error } = await q.returns<ConsultationTypeRow[]>();
    if (error) throw toHttpException(error);
    return (data ?? []).map((r) => ({ ...r, fee_kes: Number(r.fee_kes) }));
  }

  async createType(dto: CreateConsultationTypeDto, user: AuthUser): Promise<ConsultationTypeRow> {
    const { data, error } = await this.db
      .from('consultation_types')
      .insert({
        name: dto.name.trim(),
        duration_minutes: dto.durationMinutes,
        fee_kes: dto.feeKes ?? 0,
        active: dto.active ?? true,
        sort_order: dto.sortOrder ?? 0,
      })
      .select(TYPE_COLUMNS)
      .single<ConsultationTypeRow>();
    if (error) throw this.typeError(error);
    await this.auditLog.record({
      actor: user,
      action: 'consultation_types.create',
      resourceType: 'consultation_types',
      resourceId: data.id,
      after: data,
    });
    return { ...data, fee_kes: Number(data.fee_kes) };
  }

  async updateType(
    id: string,
    dto: UpdateConsultationTypeDto,
    user: AuthUser,
  ): Promise<ConsultationTypeRow> {
    const before = await this.loadType(id);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.durationMinutes !== undefined) patch.duration_minutes = dto.durationMinutes;
    if (dto.feeKes !== undefined) patch.fee_kes = dto.feeKes;
    if (dto.active !== undefined) patch.active = dto.active;
    if (dto.sortOrder !== undefined) patch.sort_order = dto.sortOrder;
    // Saving the name, duration or fee is the owner confirming the row.
    if (dto.name !== undefined || dto.durationMinutes !== undefined || dto.feeKes !== undefined) {
      patch.owner_to_confirm = false;
    }
    const { data, error } = await this.db
      .from('consultation_types')
      .update(patch)
      .eq('id', id)
      .select(TYPE_COLUMNS)
      .single<ConsultationTypeRow>();
    if (error) throw this.typeError(error);
    await this.auditLog.record({
      actor: user,
      action: 'consultation_types.update',
      resourceType: 'consultation_types',
      resourceId: id,
      before,
      after: data,
    });
    return { ...data, fee_kes: Number(data.fee_kes) };
  }

  private async loadType(id: string): Promise<ConsultationTypeRow> {
    const { data, error } = await this.db
      .from('consultation_types')
      .select(TYPE_COLUMNS)
      .eq('id', id)
      .maybeSingle<ConsultationTypeRow>();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Consultation type not found');
    return data;
  }

  private typeError(error: { code?: string; message: string }) {
    if (error.code === '23505') {
      return new BadRequestException({
        code: 'DUPLICATE_CONSULTATION_TYPE',
        message: 'A consultation type with that name already exists.',
      });
    }
    return toHttpException(error);
  }

  // ── Optometrists ──────────────────────────────────────────────────────────

  /** Public booking option: active optometrists working at a branch (name only). */
  async publicOptometrists(branchId: string): Promise<{ id: string; name: string }[]> {
    const { data, error } = await this.db
      .from('staff_users')
      .select('auth_user_id, full_name')
      .eq('role_id', 'doctor')
      .eq('branch_id', branchId)
      .is('deactivated_at', null)
      .order('full_name', { ascending: true })
      .returns<{ auth_user_id: string; full_name: string }[]>();
    if (error) throw toHttpException(error);
    return (data ?? []).map((d) => ({ id: d.auth_user_id, name: d.full_name }));
  }

  /** Admin: every optometrist (scoped to the caller's branch if any) with their patterns. */
  async optometrists(user: AuthUser) {
    let q = this.db
      .from('staff_users')
      .select(
        'auth_user_id, full_name, email, branch_id, registration_number, deactivated_at, branch:branches(name)',
      )
      .eq('role_id', 'doctor')
      .order('full_name', { ascending: true });
    if (user.branchId) q = q.eq('branch_id', user.branchId);
    const { data, error } = await q.returns<Record<string, unknown>[]>();
    if (error) throw toHttpException(error);
    const ids = (data ?? []).map((d) => d.auth_user_id as string);
    const schedules: ScheduleRow[] = [];
    if (ids.length) {
      const { data: rows, error: sErr } = await this.db
        .from('optometrist_schedules')
        .select('id, optometrist_id, branch_id, weekday, start_time, end_time')
        .in('optometrist_id', ids)
        .order('start_time', { ascending: true })
        .returns<ScheduleRow[]>();
      if (sErr) throw toHttpException(sErr);
      schedules.push(...(rows ?? []));
    }
    return (data ?? []).map((d) => {
      const branch = Array.isArray(d.branch) ? d.branch[0] : d.branch;
      return {
        id: d.auth_user_id as string,
        name: d.full_name as string,
        email: (d.email as string | null) ?? null,
        branch_id: (d.branch_id as string | null) ?? null,
        branch_name: (branch as { name?: string } | null)?.name ?? null,
        registration_number: (d.registration_number as string | null) ?? null,
        active: !d.deactivated_at,
        schedule: schedules
          .filter((s) => s.optometrist_id === d.auth_user_id)
          .map((s) => ({
            id: s.id,
            branch_id: s.branch_id,
            weekday: s.weekday,
            start: s.start_time,
            end: s.end_time,
          })),
      };
    });
  }

  /**
   * Replaces an optometrist's weekly pattern at one branch. Delete-then-insert;
   * if the insert fails the previous rows are put back, so a bad save never
   * leaves the branch without the doctor's pattern.
   */
  async replaceSchedule(optometristId: string, dto: ReplaceScheduleDto, user: AuthUser) {
    if (user.branchId && dto.branchId !== user.branchId) {
      throw new NotFoundException('Branch not found');
    }
    await this.assertOptometrist(optometristId);
    const problems = validateDoctorSchedule(dto.windows);
    if (problems.length) {
      throw new BadRequestException({ code: 'INVALID_SCHEDULE', message: problems });
    }

    const { data: previous, error: readErr } = await this.db
      .from('optometrist_schedules')
      .select('optometrist_id, branch_id, weekday, start_time, end_time')
      .eq('optometrist_id', optometristId)
      .eq('branch_id', dto.branchId)
      .returns<Omit<ScheduleRow, 'id'>[]>();
    if (readErr) throw toHttpException(readErr);

    const { error: delErr } = await this.db
      .from('optometrist_schedules')
      .delete()
      .eq('optometrist_id', optometristId)
      .eq('branch_id', dto.branchId);
    if (delErr) throw toHttpException(delErr);

    if (dto.windows.length) {
      const { error: insErr } = await this.db.from('optometrist_schedules').insert(
        dto.windows.map((w) => ({
          optometrist_id: optometristId,
          branch_id: dto.branchId,
          weekday: w.weekday,
          start_time: w.start,
          end_time: w.end,
        })),
      );
      if (insErr) {
        if (previous?.length) {
          const { error: restoreErr } = await this.db
            .from('optometrist_schedules')
            .insert(previous);
          if (restoreErr) {
            this.logger.error(
              `Schedule restore failed for ${optometristId}@${dto.branchId}: ${restoreErr.message}`,
            );
          }
        }
        throw toHttpException(insErr);
      }
    }

    await this.auditLog.record({
      actor: user,
      action: 'optometrist_schedules.replace',
      resourceType: 'optometrist_schedules',
      resourceId: optometristId,
      before: previous ?? [],
      after: dto.windows,
      metadata: { branchId: dto.branchId },
    });
    return (await this.optometrists(user)).find((o) => o.id === optometristId) ?? null;
  }

  // ── Leave ─────────────────────────────────────────────────────────────────

  async listLeave(query: LeaveQueryDto, user: AuthUser): Promise<LeaveRow[]> {
    let q = this.db
      .from('optometrist_leave')
      .select('id, optometrist_id, start_date, end_date, reason, created_at')
      .gte('end_date', query.from ?? nairobiToday(new Date()))
      .order('start_date', { ascending: true })
      .limit(500);
    if (query.optometristId) q = q.eq('optometrist_id', query.optometristId);
    if (user.branchId) {
      const ids = (await this.optometrists(user)).map((o) => o.id);
      if (!ids.length) return [];
      q = q.in('optometrist_id', ids);
    }
    const { data, error } = await q.returns<LeaveRow[]>();
    if (error) throw toHttpException(error);
    return data ?? [];
  }

  async addLeave(dto: CreateLeaveDto, user: AuthUser): Promise<LeaveRow> {
    const doctor = await this.assertOptometrist(dto.optometristId);
    if (user.branchId && doctor.branch_id !== user.branchId) {
      throw new NotFoundException('Optometrist not found');
    }
    const problems = validateLeave(dto.startDate, dto.endDate);
    if (problems.length) {
      throw new BadRequestException({ code: 'INVALID_LEAVE', message: problems });
    }
    const { data, error } = await this.db
      .from('optometrist_leave')
      .insert({
        optometrist_id: dto.optometristId,
        start_date: dto.startDate,
        end_date: dto.endDate,
        reason: dto.reason?.trim() || null,
        created_by: user.id,
      })
      .select('id, optometrist_id, start_date, end_date, reason, created_at')
      .single<LeaveRow>();
    if (error) throw toHttpException(error);
    await this.auditLog.record({
      actor: user,
      action: 'optometrist_leave.create',
      resourceType: 'optometrist_leave',
      resourceId: data.id,
      after: data,
    });
    return data;
  }

  async deleteLeave(id: string, user: AuthUser): Promise<void> {
    const { data: row, error } = await this.db
      .from('optometrist_leave')
      .select('id, optometrist_id, start_date, end_date, reason, created_at')
      .eq('id', id)
      .maybeSingle<LeaveRow>();
    if (error) throw toHttpException(error);
    if (!row) throw new NotFoundException('Leave not found');
    if (user.branchId) {
      const doctor = await this.assertOptometrist(row.optometrist_id);
      if (doctor.branch_id !== user.branchId) throw new NotFoundException('Leave not found');
    }
    const { error: delErr } = await this.db.from('optometrist_leave').delete().eq('id', id);
    if (delErr) throw toHttpException(delErr);
    await this.auditLog.record({
      actor: user,
      action: 'optometrist_leave.delete',
      resourceType: 'optometrist_leave',
      resourceId: id,
      before: row,
    });
  }

  private async assertOptometrist(
    authUserId: string,
  ): Promise<{ auth_user_id: string; branch_id: string | null }> {
    const { data, error } = await this.db
      .from('staff_users')
      .select('auth_user_id, branch_id')
      .eq('auth_user_id', authUserId)
      .eq('role_id', 'doctor')
      .maybeSingle<{ auth_user_id: string; branch_id: string | null }>();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Optometrist not found');
    return data;
  }
}
