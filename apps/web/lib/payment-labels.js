/**
 * Customer-facing names for `orders.payment_method`. One list, so the order
 * confirmation, tracking page and profile never disagree, and a raw code such
 * as "cod" is never shown (CSS `capitalize` turned it into "Cod").
 */
export const PAYMENT_METHOD_LABELS = {
  mpesa: 'M-Pesa',
  pesapal: 'Pesapal',
  cod: 'Cash on Delivery',
};

/** Label for a payment method code; unknown codes fall back to readable words. */
export function paymentMethodLabel(method) {
  if (!method) return '—';
  return PAYMENT_METHOD_LABELS[method] ?? String(method).replace(/_/g, ' ');
}
