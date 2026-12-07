/**
 * Manual refund status math (wave 4). The database applies the same rules
 * under a row lock in `record_order_refund` (migration 0091); this copy lets
 * the API answer with a precise error before the round trip and is what the
 * unit tests pin down.
 *
 * Optex policy: no automatic refunds. A refund here is a RECORD of money paid
 * back outside the system (M-Pesa, bank transfer or cash).
 */

export const REFUND_METHODS = ['mpesa', 'bank', 'cash'] as const;
export type RefundMethod = (typeof REFUND_METHODS)[number];

/** payment_status values an order may be refunded from. */
export const REFUNDABLE_PAYMENT_STATUSES = ['paid', 'partially_refunded'] as const;

export type RefundErrorCode =
  | 'ORDER_NOT_REFUNDABLE'
  | 'INVALID_REFUND_AMOUNT'
  | 'REFUND_EXCEEDS_BALANCE';

export type RefundOutcome =
  | {
      ok: true;
      refundedKes: number;
      remainingKes: number;
      paymentStatus: 'refunded' | 'partially_refunded';
    }
  | { ok: false; code: RefundErrorCode; message: string };

/** Round to cents, as `numeric(12,2)` does. */
export const toCents = (n: number): number => Math.round(n * 100) / 100;

/** Amount still refundable on an order (never negative). */
export function refundableBalance(totalKes: number, refundedKes: number): number {
  return Math.max(0, toCents(totalKes - refundedKes));
}

/**
 * What recording `amountKes` against an order would do. Pure.
 *
 * - The order must have been paid (`paid` / `partially_refunded`).
 * - The amount must be positive and at most the unrefunded balance.
 * - Reaching the order total makes it `refunded`; less is `partially_refunded`.
 */
export function applyRefund(input: {
  paymentStatus: string;
  totalKes: number;
  refundedKes: number;
  amountKes: number;
}): RefundOutcome {
  const { paymentStatus, totalKes, refundedKes } = input;
  if (!(REFUNDABLE_PAYMENT_STATUSES as readonly string[]).includes(paymentStatus)) {
    return {
      ok: false,
      code: 'ORDER_NOT_REFUNDABLE',
      message: `Only a paid order can be refunded (this one is ${paymentStatus.replace(/_/g, ' ')}).`,
    };
  }
  const amount = toCents(input.amountKes);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, code: 'INVALID_REFUND_AMOUNT', message: 'Enter an amount above zero.' };
  }
  const balance = refundableBalance(totalKes, refundedKes);
  if (amount > balance) {
    return {
      ok: false,
      code: 'REFUND_EXCEEDS_BALANCE',
      message: `At most KES ${balance.toFixed(2)} can still be refunded on this order.`,
    };
  }
  const newTotal = toCents(refundedKes + amount);
  return {
    ok: true,
    refundedKes: newTotal,
    remainingKes: refundableBalance(totalKes, newTotal),
    paymentStatus: newTotal >= toCents(totalKes) ? 'refunded' : 'partially_refunded',
  };
}

/** Map the RPC's raised exception text to the stable API code. */
export function refundErrorFromDb(
  message: string | undefined,
): RefundErrorCode | 'NOT_FOUND' | null {
  if (!message) return null;
  if (message.includes('order_not_found')) return 'NOT_FOUND';
  if (message.includes('order_not_refundable')) return 'ORDER_NOT_REFUNDABLE';
  if (message.includes('refund_exceeds_balance')) return 'REFUND_EXCEEDS_BALANCE';
  if (message.includes('invalid_refund_amount') || message.includes('invalid_refund_method')) {
    return 'INVALID_REFUND_AMOUNT';
  }
  return null;
}
