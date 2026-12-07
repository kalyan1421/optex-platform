/**
 * SPEC-06 R8: the fixed set of cancellation reason codes. Mirrors the CHECK
 * constraints in migration 0074 — add a code in both places.
 *
 * `audience` says who may pick it: `customer` codes are offered to customers
 * (and to staff cancelling on a customer's behalf), `staff` codes only in the
 * admin panel, `system` codes are never picked by a person.
 */
export const CANCELLATION_REASONS = [
  { code: 'changed_mind', label: 'Changed my mind', audience: 'customer' },
  { code: 'ordered_by_mistake', label: 'Ordered by mistake', audience: 'customer' },
  { code: 'wrong_size_or_style', label: 'Wrong size, style or colour', audience: 'customer' },
  { code: 'found_better_price', label: 'Found a better price elsewhere', audience: 'customer' },
  { code: 'delivery_too_slow', label: 'Delivery takes too long', audience: 'customer' },
  { code: 'payment_issue', label: 'Problem with payment', audience: 'customer' },
  { code: 'prescription_issue', label: 'Prescription or lens problem', audience: 'customer' },
  { code: 'duplicate_order', label: 'Duplicate order', audience: 'customer' },
  { code: 'out_of_stock', label: 'Item out of stock', audience: 'staff' },
  { code: 'customer_unreachable', label: 'Customer unreachable', audience: 'staff' },
  { code: 'suspected_fraud', label: 'Suspected fraud', audience: 'staff' },
  { code: 'payment_expired', label: 'Not paid in time (automatic)', audience: 'system' },
  { code: 'other', label: 'Other', audience: 'customer' },
] as const;

export type CancellationReasonCode = (typeof CANCELLATION_REASONS)[number]['code'];
export type CancellationSource = 'customer_request' | 'admin' | 'system';

export const ALL_REASON_CODES: readonly CancellationReasonCode[] = CANCELLATION_REASONS.map(
  (r) => r.code,
);

/** Codes a customer may choose when requesting a cancellation. */
export const CUSTOMER_REASON_CODES: readonly CancellationReasonCode[] = CANCELLATION_REASONS.filter(
  (r) => r.audience === 'customer',
).map((r) => r.code);

/** Codes staff may choose when cancelling directly (customer + staff codes). */
export const STAFF_REASON_CODES: readonly CancellationReasonCode[] = CANCELLATION_REASONS.filter(
  (r) => r.audience !== 'system',
).map((r) => r.code);

export function reasonLabel(code: string | null | undefined): string {
  if (!code) return 'Not given';
  return CANCELLATION_REASONS.find((r) => r.code === code)?.label ?? code;
}

/**
 * The code to store on the order when a request is approved: the request's
 * own code; a request that only carried free text counts as `other`; none at
 * all stays null ("not given").
 */
export function resolveRequestReasonCode(
  code: string | null | undefined,
  freeText: string | null | undefined,
): CancellationReasonCode | null {
  if (code && (ALL_REASON_CODES as readonly string[]).includes(code)) {
    return code as CancellationReasonCode;
  }
  return freeText && freeText.trim() ? 'other' : null;
}
