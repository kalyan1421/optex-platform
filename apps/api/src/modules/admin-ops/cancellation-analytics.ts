import { CANCELLATION_REASONS, reasonLabel } from '../orders/cancellation-reasons';

/**
 * SPEC-06 R8 aggregation, pure so it is unit-testable: cancelled orders and
 * cancellation requests in a window → counts by reason, by source and by
 * period (day / ISO week / month).
 */

export type PeriodBucket = 'day' | 'week' | 'month';

export interface CancelledOrderRow {
  cancel_reason_code: string | null;
  cancel_source: string | null;
  cancelled_at: string;
}

export interface CancellationRequestRow {
  reason_code: string | null;
  reason: string | null;
  status: string;
  created_at: string;
}

export interface ReasonBreakdown {
  code: string;
  label: string;
  cancelled: number;
  requested: number;
  declined: number;
  /** Share of cancelled orders in the window (0..1). */
  share: number;
}

export interface CancellationReasonsReport {
  from: string;
  to: string;
  bucket: PeriodBucket;
  totalCancelled: number;
  totalRequests: number;
  reasons: ReasonBreakdown[];
  bySource: Record<'customer_request' | 'admin' | 'system' | 'unknown', number>;
  periods: { period: string; total: number; byReason: Record<string, number> }[];
}

export const UNSPECIFIED = 'unspecified';

/** Day buckets up to a month, weeks up to ~6 months, months beyond. */
export function pickBucket(fromIso: string, toIso: string): PeriodBucket {
  const days = (new Date(toIso).getTime() - new Date(fromIso).getTime()) / 86_400_000;
  if (days <= 31) return 'day';
  if (days <= 186) return 'week';
  return 'month';
}

/** Bucket key in Africa/Nairobi (+03:00, no DST). Weeks start Monday. */
export function periodKey(iso: string, bucket: PeriodBucket): string {
  const local = new Date(new Date(iso).getTime() + 3 * 3_600_000);
  if (bucket === 'month') return local.toISOString().slice(0, 7);
  if (bucket === 'week') {
    const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
    local.setUTCDate(local.getUTCDate() - dow);
  }
  return local.toISOString().slice(0, 10);
}

function requestCode(r: CancellationRequestRow): string {
  if (r.reason_code) return r.reason_code;
  return r.reason && r.reason.trim() ? 'other' : UNSPECIFIED;
}

export function aggregateCancellationReasons(
  orders: CancelledOrderRow[],
  requests: CancellationRequestRow[],
  fromIso: string,
  toIso: string,
  bucket: PeriodBucket = pickBucket(fromIso, toIso),
): CancellationReasonsReport {
  const byCode = new Map<string, ReasonBreakdown>();
  const row = (code: string) => {
    let r = byCode.get(code);
    if (!r) {
      r = {
        code,
        label: code === UNSPECIFIED ? 'Not given' : reasonLabel(code),
        cancelled: 0,
        requested: 0,
        declined: 0,
        share: 0,
      };
      byCode.set(code, r);
    }
    return r;
  };

  const bySource = { customer_request: 0, admin: 0, system: 0, unknown: 0 };
  const periods = new Map<string, { total: number; byReason: Record<string, number> }>();

  for (const o of orders) {
    const code = o.cancel_reason_code ?? UNSPECIFIED;
    row(code).cancelled += 1;
    const src = o.cancel_source as keyof typeof bySource | null;
    if (src && src in bySource) bySource[src] += 1;
    else bySource.unknown += 1;
    const key = periodKey(o.cancelled_at, bucket);
    const p = periods.get(key) ?? { total: 0, byReason: {} };
    p.total += 1;
    p.byReason[code] = (p.byReason[code] ?? 0) + 1;
    periods.set(key, p);
  }
  for (const r of requests) {
    const b = row(requestCode(r));
    b.requested += 1;
    if (r.status === 'declined') b.declined += 1;
  }

  const total = orders.length;
  const order = CANCELLATION_REASONS.map((r) => r.code as string);
  const reasons = [...byCode.values()]
    .map((r) => ({ ...r, share: total ? r.cancelled / total : 0 }))
    .sort(
      (a, b) =>
        b.cancelled - a.cancelled ||
        b.requested - a.requested ||
        order.indexOf(a.code) - order.indexOf(b.code),
    );

  return {
    from: fromIso,
    to: toIso,
    bucket,
    totalCancelled: total,
    totalRequests: requests.length,
    reasons,
    bySource,
    periods: [...periods.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, v]) => ({ period, ...v })),
  };
}
