import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { isCalendarDate } from './report-math';
import type {
  BranchCost,
  BranchCostQueryDto,
  CreateBranchCostDto,
  UpdateBranchCostDto,
} from './dto/branch-pnl.dto';
import type { CostEntry, CostKind } from './pnl-math';

const COLUMNS =
  'id, branch_id, kind, category, amount_kes, incurred_on, recurring_monthly, ends_on, note, created_at, updated_at, branch:branches(name)';

export interface BranchCostDbRow {
  id: string;
  branch_id: string;
  kind: CostKind;
  category: string;
  amount_kes: number | string;
  incurred_on: string;
  recurring_monthly: boolean;
  ends_on: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  branch?: { name: string } | null;
}

export function toBranchCost(r: BranchCostDbRow): BranchCost {
  return {
    id: r.id,
    branchId: r.branch_id,
    branchName: r.branch?.name ?? null,
    kind: r.kind,
    category: r.category,
    amountKes: Number(r.amount_kes),
    incurredOn: r.incurred_on,
    recurringMonthly: r.recurring_monthly,
    endsOn: r.ends_on,
    note: r.note,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toCostEntry(c: BranchCost): CostEntry {
  return {
    kind: c.kind,
    amountKes: c.amountKes,
    incurredOn: c.incurredOn,
    recurringMonthly: c.recurringMonthly,
    endsOn: c.endsOn,
  };
}

/**
 * The cross-field rules 0100's CHECK constraints enforce, checked first so
 * the caller gets a clear 400 instead of a constraint name. Returns problems
 * (empty = valid).
 */
export function costProblems(c: {
  kind: CostKind;
  incurredOn: string;
  recurringMonthly: boolean;
  endsOn: string | null;
}): string[] {
  const out: string[] = [];
  if (!isCalendarDate(c.incurredOn)) out.push('incurredOn must be a calendar date');
  if (c.endsOn !== null && !isCalendarDate(c.endsOn)) out.push('endsOn must be a calendar date');
  if (c.recurringMonthly && c.kind !== 'opex') out.push('Only opex can recur monthly');
  if (c.endsOn !== null && !c.recurringMonthly) out.push('endsOn applies to recurring costs only');
  if (c.endsOn !== null && c.endsOn < c.incurredOn)
    out.push('endsOn must be on or after incurredOn');
  return out;
}

function assertValid(c: Parameters<typeof costProblems>[0]) {
  const problems = costProblems(c);
  if (problems.length) {
    throw new BadRequestException({
      code: 'INVALID_BRANCH_COST',
      message: problems.join('; '),
      problems,
    });
  }
}

/**
 * SPEC-12 C: capex/opex entries per branch (0100), permission
 * `finance.costs`. Every mutation is audit-logged.
 */
@Injectable()
export class BranchCostsService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  async list(query: BranchCostQueryDto = {}): Promise<BranchCost[]> {
    let q = this.supabase.client
      .from('branch_costs')
      .select(COLUMNS)
      .order('incurred_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(5000);
    if (query.branchId) q = q.eq('branch_id', query.branchId);
    if (query.kind) q = q.eq('kind', query.kind);
    const { data, error } = await q.returns<BranchCostDbRow[]>();
    if (error) throw toHttpException(error);
    return (data ?? []).map(toBranchCost);
  }

  async create(actor: AuthUser, dto: CreateBranchCostDto): Promise<BranchCost> {
    const recurringMonthly = dto.recurringMonthly ?? false;
    const endsOn = dto.endsOn ?? null;
    assertValid({ kind: dto.kind, incurredOn: dto.incurredOn, recurringMonthly, endsOn });
    await this.assertBranch(dto.branchId);

    const { data, error } = await this.supabase.client
      .from('branch_costs')
      .insert({
        branch_id: dto.branchId,
        kind: dto.kind,
        category: dto.category,
        amount_kes: dto.amountKes,
        incurred_on: dto.incurredOn,
        recurring_monthly: recurringMonthly,
        ends_on: endsOn,
        note: dto.note ?? null,
        created_by: actor.id,
      })
      .select(COLUMNS)
      .single<BranchCostDbRow>();
    if (error) throw toHttpException(error);
    const created = toBranchCost(data);
    await this.auditLog.record({
      actor,
      action: 'branch_cost.create',
      resourceType: 'branch_costs',
      resourceId: created.id,
      after: created,
    });
    return created;
  }

  async update(actor: AuthUser, id: string, dto: UpdateBranchCostDto): Promise<BranchCost> {
    const before = await this.get(id);
    const next = {
      kind: dto.kind ?? before.kind,
      incurredOn: dto.incurredOn ?? before.incurredOn,
      recurringMonthly: dto.recurringMonthly ?? before.recurringMonthly,
      endsOn: dto.endsOn === undefined ? before.endsOn : dto.endsOn,
    };
    // Turning recurrence off drops an end date that no longer applies.
    if (!next.recurringMonthly && dto.endsOn === undefined) next.endsOn = null;
    assertValid(next);

    const patch: Record<string, unknown> = {
      kind: next.kind,
      incurred_on: next.incurredOn,
      recurring_monthly: next.recurringMonthly,
      ends_on: next.endsOn,
      updated_at: new Date().toISOString(),
    };
    if (dto.category !== undefined) patch.category = dto.category;
    if (dto.amountKes !== undefined) patch.amount_kes = dto.amountKes;
    if (dto.note !== undefined) patch.note = dto.note;

    const { data, error } = await this.supabase.client
      .from('branch_costs')
      .update(patch)
      .eq('id', id)
      .select(COLUMNS)
      .maybeSingle<BranchCostDbRow>();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Branch cost not found');
    const after = toBranchCost(data);
    await this.auditLog.record({
      actor,
      action: 'branch_cost.update',
      resourceType: 'branch_costs',
      resourceId: id,
      before,
      after,
    });
    return after;
  }

  async remove(actor: AuthUser, id: string): Promise<void> {
    const before = await this.get(id);
    const { error } = await this.supabase.client.from('branch_costs').delete().eq('id', id);
    if (error) throw toHttpException(error);
    await this.auditLog.record({
      actor,
      action: 'branch_cost.delete',
      resourceType: 'branch_costs',
      resourceId: id,
      before,
    });
  }

  private async get(id: string): Promise<BranchCost> {
    const { data, error } = await this.supabase.client
      .from('branch_costs')
      .select(COLUMNS)
      .eq('id', id)
      .maybeSingle<BranchCostDbRow>();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Branch cost not found');
    return toBranchCost(data);
  }

  private async assertBranch(branchId: string): Promise<void> {
    const { data, error } = await this.supabase.client
      .from('branches')
      .select('id')
      .eq('id', branchId)
      .maybeSingle<{ id: string }>();
    if (error) throw toHttpException(error);
    if (!data) {
      throw new BadRequestException({ code: 'INVALID_BRANCH', message: 'Unknown branch' });
    }
  }
}
