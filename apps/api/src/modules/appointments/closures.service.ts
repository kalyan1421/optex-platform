import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { hhmm } from './closures';
import { minutesOf } from './slot-schedule';
import type { ClosureDto, ClosureQueryDto, CreateClosureDto } from './dto/closure.dto';

interface ClosureRow {
  id: string;
  branch_id: string | null;
  closed_on: string;
  start_time: string | null;
  end_time: string | null;
  reason: string;
  created_at: string;
  branch?: { name: string } | null;
}

const COLUMNS =
  'id, branch_id, closed_on, start_time, end_time, reason, created_at, branch:branches(name)';

/** Nairobi (UTC+3, no DST) calendar date today, `YYYY-MM-DD`. */
export function nairobiToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Admin management of `branch_closures` (migration 0087): public holidays and
 * one-off closures. Branch-scoped callers (Branch Manager) see their own
 * branch's closures plus the all-branch ones, may only add closures for their
 * own branch, and cannot remove an all-branch closure; another branch's
 * closure is a 404, matching the other branch-scoped surfaces.
 */
@Injectable()
export class ClosuresService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(query: ClosureQueryDto, user: AuthUser): Promise<ClosureDto[]> {
    let q = this.supabase.client
      .from('branch_closures')
      .select(COLUMNS)
      .gte('closed_on', query.from ?? nairobiToday())
      .order('closed_on')
      .order('start_time', { nullsFirst: true })
      .limit(500);
    if (query.to) q = q.lte('closed_on', query.to);
    if (user.branchId) q = q.or(`branch_id.is.null,branch_id.eq.${user.branchId}`);
    const { data, error } = await q;
    if (error) throw toHttpException(error);
    return ((data ?? []) as unknown as ClosureRow[]).map(toDto);
  }

  async create(dto: CreateClosureDto, user: AuthUser): Promise<ClosureDto> {
    const branchId = dto.branchId ?? null;
    if (user.branchId && branchId !== user.branchId) {
      // A branch-scoped manager may close only their own branch.
      if (branchId === null) {
        throw new ForbiddenException({
          code: 'CLOSURE_SCOPE',
          message: 'Only a Super Admin can add a closure for every branch',
        });
      }
      throw new NotFoundException('Branch not found');
    }
    const start = dto.startTime ?? null;
    const end = dto.endTime ?? null;
    if ((start === null) !== (end === null)) {
      throw new BadRequestException({
        code: 'INVALID_CLOSURE',
        message: 'Give both a start and an end time, or neither for an all-day closure',
      });
    }
    if (start && end && minutesOf(start) >= minutesOf(end)) {
      throw new BadRequestException({
        code: 'INVALID_CLOSURE',
        message: 'The closure must start before it ends',
      });
    }

    const { data, error } = await this.supabase.client
      .from('branch_closures')
      .insert({
        branch_id: branchId,
        closed_on: dto.date,
        start_time: start,
        end_time: end,
        reason: dto.reason.trim(),
        created_by: user.id,
      })
      .select(COLUMNS)
      .single();
    if (error) {
      // 23503: the branch id does not exist.
      if (error.code === '23503') throw new NotFoundException('Branch not found');
      throw toHttpException(error);
    }
    const created = toDto(data as unknown as ClosureRow);
    await this.auditLog.record({
      actor: user,
      action: 'branch_closures.create',
      resourceType: 'branch_closures',
      resourceId: created.id,
      after: created,
    });
    return created;
  }

  async remove(id: string, user: AuthUser): Promise<void> {
    const { data, error } = await this.supabase.client
      .from('branch_closures')
      .select(COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) throw toHttpException(error);
    const row = data as unknown as ClosureRow | null;
    if (!row || (user.branchId && row.branch_id !== null && row.branch_id !== user.branchId)) {
      throw new NotFoundException('Closure not found');
    }
    if (user.branchId && row.branch_id === null) {
      throw new ForbiddenException({
        code: 'CLOSURE_SCOPE',
        message: 'Only a Super Admin can remove a closure for every branch',
      });
    }
    const { error: delError } = await this.supabase.client
      .from('branch_closures')
      .delete()
      .eq('id', id);
    if (delError) throw toHttpException(delError);
    await this.auditLog.record({
      actor: user,
      action: 'branch_closures.delete',
      resourceType: 'branch_closures',
      resourceId: id,
      before: toDto(row),
    });
  }
}

function toDto(r: ClosureRow): ClosureDto {
  return {
    id: r.id,
    branchId: r.branch_id,
    branchName: r.branch_id ? (r.branch?.name ?? null) : null,
    date: r.closed_on,
    startTime: hhmm(r.start_time),
    endTime: hhmm(r.end_time),
    reason: r.reason,
    createdAt: r.created_at,
  };
}
