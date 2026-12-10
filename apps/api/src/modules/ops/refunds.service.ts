import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { csvDocument } from '../../common/csv';
import { paginated, pageRange, type Paginated } from '../../common/pagination';
import { sanitizeSearchTerm } from '../../common/search-term';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { nairobiMidnightIso, addDays } from '../reports/report-math';
import type {
  ListRefundsQueryDto,
  OrderRefundView,
  RecordRefundDto,
  RecordRefundResult,
} from './dto/refund.dto';
import { applyRefund, refundErrorFromDb, type RefundMethod } from './refund-math';

const COLUMNS =
  'id, order_id, amount_kes, method, reference, note, refunded_at, recorded_by_role, created_at, order:orders!order_id(order_number)';
const EXPORT_MAX_ROWS = 10_000;
/** Tolerated clock skew for "not in the future". */
const FUTURE_SKEW_MS = 5 * 60 * 1000;

interface RefundRow {
  id: string;
  order_id: string;
  amount_kes: number | string;
  method: RefundMethod;
  reference: string | null;
  note: string | null;
  refunded_at: string;
  recorded_by_role: string | null;
  created_at: string;
  order: { order_number: string } | { order_number: string }[] | null;
}

function toView(r: RefundRow): OrderRefundView {
  const order = Array.isArray(r.order) ? (r.order[0] ?? null) : r.order;
  return {
    id: r.id,
    orderId: r.order_id,
    orderNumber: order?.order_number ?? null,
    amountKes: Number(r.amount_kes),
    method: r.method,
    reference: r.reference,
    note: r.note,
    refundedAt: r.refunded_at,
    recordedByRole: r.recorded_by_role,
    createdAt: r.created_at,
  };
}

/**
 * Manual refund records (wave 4, migration 0091). Optex policy is no automatic
 * refunds: this records money staff paid back by M-Pesa, bank or cash. The
 * write is one RPC (`record_order_refund`) that locks the order, so the
 * refunded total and payment_status can never drift from the rows.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  async record(
    orderId: string,
    dto: RecordRefundDto,
    actor: AuthUser,
  ): Promise<RecordRefundResult> {
    const refundedAt = dto.refundedAt ? new Date(dto.refundedAt) : new Date();
    if (Number.isNaN(refundedAt.getTime()) || refundedAt.getTime() > Date.now() + FUTURE_SKEW_MS) {
      throw new BadRequestException({
        code: 'INVALID_REFUND_DATE',
        message: 'The refund date cannot be in the future.',
      });
    }

    const { data: order, error } = await this.db
      .from('orders')
      .select('id, order_number, total_kes, refunded_kes, payment_status')
      .eq('id', orderId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!order) throw new NotFoundException('Order not found.');

    // Pre-check for a precise message; the RPC re-checks under a row lock.
    const preview = applyRefund({
      paymentStatus: order.payment_status as string,
      totalKes: Number(order.total_kes),
      refundedKes: Number(order.refunded_kes ?? 0),
      amountKes: dto.amountKes,
    });
    if (!preview.ok) this.throwRefundError(preview.code, preview.message);

    const { data, error: rpcError } = await this.db.rpc('record_order_refund', {
      p_order_id: orderId,
      p_amount_kes: dto.amountKes,
      p_method: dto.method,
      p_reference: dto.reference ?? null,
      p_note: dto.note ?? null,
      p_refunded_at: refundedAt.toISOString(),
      p_actor_id: actor.id,
      p_actor_role: actor.role ?? 'unknown',
    });
    if (rpcError) {
      const code = refundErrorFromDb(rpcError.message);
      if (code === 'NOT_FOUND') throw new NotFoundException('Order not found.');
      if (code) this.throwRefundError(code, 'The order changed while recording; reload and retry.');
      throw toHttpException(rpcError);
    }
    const result = data as {
      refund_id: string;
      refunded_kes: number | string;
      payment_status: string;
    };

    const { data: row, error: rowError } = await this.db
      .from('order_refunds')
      .select(COLUMNS)
      .eq('id', result.refund_id)
      .single();
    if (rowError) throw toHttpException(rowError);
    const refund = toView(row as unknown as RefundRow);

    await this.auditLog.record({
      actor,
      action: 'payments.refund_recorded',
      resourceType: 'orders',
      resourceId: orderId,
      before: { paymentStatus: order.payment_status, refundedKes: Number(order.refunded_kes ?? 0) },
      after: { paymentStatus: result.payment_status, refundedKes: Number(result.refunded_kes) },
      metadata: {
        refundId: refund.id,
        orderNumber: order.order_number,
        amountKes: refund.amountKes,
        method: refund.method,
        reference: refund.reference,
        refundedAt: refund.refundedAt,
      },
    });

    return {
      refund,
      order: {
        id: orderId,
        totalKes: Number(order.total_kes),
        refundedKes: Number(result.refunded_kes),
        paymentStatus: result.payment_status as 'refunded' | 'partially_refunded',
      },
    };
  }

  /** Every refund on one order, oldest first. Tolerates the table being absent (pre-0091). */
  async forOrder(orderId: string): Promise<OrderRefundView[]> {
    const { data, error } = await this.db
      .from('order_refunds')
      .select(COLUMNS)
      .eq('order_id', orderId)
      .order('refunded_at', { ascending: true });
    if (error) {
      this.logger.warn(`Could not load refunds for order ${orderId}: ${error.message}`);
      return [];
    }
    return ((data ?? []) as unknown as RefundRow[]).map(toView);
  }

  async list(query: ListRefundsQueryDto): Promise<Paginated<OrderRefundView>> {
    const { page, pageSize, from, to } = pageRange(query.page, query.pageSize);
    const f = await this.filtered(query, true);
    if (f === 'nothing') return paginated([], page, pageSize, 0);
    const { data, error, count } = await f.q.range(from, to);
    if (error) throw toHttpException(error);
    return paginated(((data ?? []) as unknown as RefundRow[]).map(toView), page, pageSize, count);
  }

  async exportCsv(query: ListRefundsQueryDto): Promise<string> {
    const rows: OrderRefundView[] = [];
    const chunk = 1000;
    for (let offset = 0; offset < EXPORT_MAX_ROWS; offset += chunk) {
      const f = await this.filtered(query, false);
      if (f === 'nothing') break;
      const { data, error } = await f.q.range(offset, offset + chunk - 1);
      if (error) throw toHttpException(error);
      const batch = ((data ?? []) as unknown as RefundRow[]).map(toView);
      rows.push(...batch);
      if (batch.length < chunk) break;
    }
    return csvDocument(
      [
        'refund_id',
        'order_number',
        'amount_kes',
        'method',
        'reference',
        'note',
        'refunded_at',
        'recorded_by_role',
        'recorded_at',
        'order_id',
      ],
      rows.map((r) => [
        r.id,
        r.orderNumber,
        r.amountKes.toFixed(2),
        r.method,
        r.reference,
        r.note,
        r.refundedAt,
        r.recordedByRole,
        r.createdAt,
        r.orderId,
      ]),
    );
  }

  private async filtered(query: ListRefundsQueryDto, withCount: boolean) {
    let q = this.db
      .from('order_refunds')
      .select(COLUMNS, withCount ? { count: 'exact' } : undefined)
      .order('refunded_at', { ascending: query.sortDir === 'asc' })
      // Tie-breaker so pages and export chunks neither repeat nor skip.
      .order('id', { ascending: query.sortDir === 'asc' });
    if (query.method) q = q.eq('method', query.method);
    // Business days in Nairobi, like the reports.
    if (query.from) q = q.gte('refunded_at', nairobiMidnightIso(query.from));
    if (query.to) q = q.lt('refunded_at', nairobiMidnightIso(addDays(query.to, 1)));
    if (query.search?.trim()) {
      const term = sanitizeSearchTerm(query.search);
      if (!term) return 'nothing' as const;
      const { data: orders, error } = await this.db
        .from('orders')
        .select('id')
        .ilike('order_number', `%${term}%`)
        .limit(200);
      if (error) throw toHttpException(error);
      const ids = (orders ?? []).map((o) => o.id as string);
      q = ids.length
        ? q.or(`reference.ilike.*${term}*,order_id.in.(${ids.join(',')})`)
        : q.ilike('reference', `%${term}%`);
    }
    // Wrapped: a bare query builder is thenable, so returning it from an
    // async function would execute it.
    return { q };
  }

  private throwRefundError(code: string, message: string): never {
    if (code === 'ORDER_NOT_REFUNDABLE') throw new ConflictException({ code, message });
    throw new BadRequestException({ code, message });
  }
}
