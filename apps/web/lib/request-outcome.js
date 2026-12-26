/**
 * True when a failed call may still have worked on the server: no answer came
 * back (offline, time-out) or the answer was a fault (5xx). A 4xx is a refusal,
 * so nothing was changed.
 *
 * Anything that places an order or adds to a cart must ask the server what
 * happened before it is sent a second time.
 */
export function outcomeUnknown(err) {
  const status = err?.status;
  return !(typeof status === 'number' && status >= 400 && status < 500);
}

/** What the customer reads when M-Pesa certainly did not start. */
export const MPESA_NOT_SENT =
  'The M-Pesa prompt was not sent, and nothing was charged. Please try again.';

/**
 * True when an M-Pesa prompt may be on the customer's phone although asking for
 * it failed. Only a refusal (4xx) or `PAYMENT_NOT_STARTED` proves that it is
 * not; an older API sends no code, so anything else counts as unknown.
 */
export function mpesaPromptUnknown(err) {
  return outcomeUnknown(err) && err?.code !== 'PAYMENT_NOT_STARTED';
}
