import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { reasonLabel } from '../orders/cancellation-reasons';
import {
  aggregateCancellationReasons,
  type CancellationReasonsReport,
  type CancellationRequestRow,
  type CancelledOrderRow,
  type PeriodBucket,
} from './cancellation-analytics';

const DAY_MS = 86_400_000;
const MAX_SPAN_DAYS = 366;
/** Supabase JS cannot GROUP BY; rows are fetched in pages up to this cap. */
const ROW_CAP = 10_000;
const CHUNK = 1000;

export interface CancellationReasonsResponse extends CancellationReasonsReport {
  /** Latest free-text notes that came with a cancellation, for context. */
  recentNotes: {
    orderId: string;
    orderNumber: string;
    code: string | null;
    label: string;
    note: string;
    cancelledAt: string;
  }[];
  truncated: boolean;
}

/**
 * SPEC-06 R8 — cancellation reasons by period, for the admin Analytics page.
 * Counts cancelled orders (by `cancelled_at`, migration 0074) and customer
 * requests (by `created_at`) in the window. Branch-scoped callers only see
 * their branch's orders.
 */
@Injectable()
export class CancellationAnalyticsService {
  constructor(private readonly supabase: SupabaseService) {}

  private get db() {
    return this.supabase.client;
  }

  async report(
    q: { from?: string; to?: string; bucket?: PeriodBucket },
    user: AuthUser,
  ): Promise<CancellationReasonsResponse> {
    const to = q.to ? endOfDay(q.to) : new Date();
    const from = q.from ? startOfDay(q.from) : new Date(to.getTime() - 30 * DAY_MS);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      throw new BadRequestException({
        code: 'INVALID_RANGE',
        message: '`from` must be before `to`.',
      });
    }
    if ((to.getTime() - from.getTime()) / DAY_MS > MAX_SPAN_DAYS) {
      throw new BadRequestException({
        code: 'RANGE_TOO_LONG',
        message: `The range can span at most ${MAX_SPAN_DAYS} days.`,
      });
    }
    const fromIso = from.toISOString();
    const toIso = to.toISOString();
    const branch = user.branchId ?? null;

    let truncated = false;
    const orders: (CancelledOrderRow & {
      id: string;
      order_number: string;
      cancel_reason_note: string | null;
    })[] = [];
    for (let offset = 0; offset < ROW_CAP; offset += CHUNK) {
      let oq = this.db
        .from('orders')
        .select(
          'id, order_number, cancel_reason_code, cancel_reason_note, cancel_source, cancelled_at',
        )
        .eq('status', 'cancelled')
        .gte('cancelled_at', fromIso)
        .lte('cancelled_at', toIso)
        .order('cancelled_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + CHUNK - 1);
      if (branch) oq = oq.eq('branch_id', branch);
      const { data, error } = await oq;
      if (error) throw toHttpException(error);
      const page = (data ?? []) as typeof orders;
      orders.push(...page);
      if (page.length < CHUNK) break;
      if (offset + CHUNK >= ROW_CAP) truncated = true;
    }

    const requests: CancellationRequestRow[] = [];
    for (let offset = 0; offset < ROW_CAP; offset += CHUNK) {
      let rq = this.db
        .from('order_cancellation_requests')
        .select(
          branch
            ? 'reason_code, reason, status, created_at, order:orders!inner(branch_id)'
            : 'reason_code, reason, status, created_at',
        )
        .gte('created_at', fromIso)
        .lte('created_at', toIso)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + CHUNK - 1);
      if (branch) rq = rq.eq('order.branch_id', branch);
      const { data, error } = await rq;
      if (error) throw toHttpException(error);
      const page = (data ?? []) as unknown as CancellationRequestRow[];
      requests.push(...page);
      if (page.length < CHUNK) break;
      if (offset + CHUNK >= ROW_CAP) truncated = true;
    }

    const report = aggregateCancellationReasons(orders, requests, fromIso, toIso, q.bucket);
    const recentNotes = orders
      .filter((o) => o.cancel_reason_note && o.cancel_reason_note.trim())
      .slice(0, 20)
      .map((o) => ({
        orderId: o.id,
        orderNumber: o.order_number,
        code: o.cancel_reason_code,
        label: reasonLabel(o.cancel_reason_code),
        note: o.cancel_reason_note as string,
        cancelledAt: o.cancelled_at,
      }));
    return { ...report, recentNotes, truncated };
  }
}

function startOfDay(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T00:00:00+03:00`);
  return new Date(value);
}

/** A bare `YYYY-MM-DD` includes the whole day (Nairobi); a date-time is used as given. */
function endOfDay(value: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T23:59:59.999+03:00`);
  return new Date(value);
}
