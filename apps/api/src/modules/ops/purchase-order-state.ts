/**
 * Purchase-order state machine (wave 4, migration 0093). Pure, unit-tested.
 *
 *   draft → sent → partially_received → received
 *   draft | sent | partially_received → cancelled
 *
 * Staff move a PO with two actions: `send` (draft → sent) and `cancel`. The
 * receipt states are derived from line quantities when a GRN linked to the PO
 * is posted; the database trigger `apply_grn_to_purchase_order` does that
 * inside the GRN post, using the same allocation and derivation as
 * {@link allocateReceipt} / {@link deriveReceiptStatus} here.
 */

export const PO_STATUSES = [
  'draft',
  'sent',
  'partially_received',
  'received',
  'cancelled',
] as const;
export type PoStatus = (typeof PO_STATUSES)[number];

export type PoAction = 'send' | 'cancel' | 'edit' | 'receive';

const ALLOWED: Record<PoAction, readonly PoStatus[]> = {
  send: ['draft'],
  cancel: ['draft', 'sent', 'partially_received'],
  // Lines can only be changed before the supplier has the order.
  edit: ['draft'],
  // A GRN can be linked/posted only once the PO is out with the supplier.
  receive: ['sent', 'partially_received'],
};

export function canPerform(status: PoStatus, action: PoAction): boolean {
  return ALLOWED[action].includes(status);
}

/** The status a staff action leads to, or null when not allowed. */
export function nextStatus(status: PoStatus, action: 'send' | 'cancel'): PoStatus | null {
  if (!canPerform(status, action)) return null;
  return action === 'send' ? 'sent' : 'cancelled';
}

export interface PoLineQty {
  id: string;
  productId: string;
  quantityOrdered: number;
  quantityReceived: number;
}

/**
 * Status after receipt, from the lines: every line fully received →
 * `received`; anything received → `partially_received`; otherwise unchanged.
 * A cancelled or draft PO is never moved by a receipt.
 */
export function deriveReceiptStatus(current: PoStatus, lines: PoLineQty[]): PoStatus {
  if (current !== 'sent' && current !== 'partially_received') return current;
  if (lines.length === 0) return current;
  if (lines.every((l) => l.quantityReceived >= l.quantityOrdered)) return 'received';
  if (lines.some((l) => l.quantityReceived > 0)) return 'partially_received';
  return current;
}

/**
 * Spread received units over the PO's lines, by product: fill each line's
 * outstanding quantity in order, and put any excess on that product's last
 * line (an over-receipt is recorded, not refused). Products not on the PO are
 * ignored. Returns new line quantities; does not mutate the input.
 */
export function allocateReceipt(
  lines: PoLineQty[],
  received: { productId: string; quantity: number }[],
): PoLineQty[] {
  const out = lines.map((l) => ({ ...l }));
  const totals = new Map<string, number>();
  for (const r of received) totals.set(r.productId, (totals.get(r.productId) ?? 0) + r.quantity);
  for (const [productId, qty] of totals) {
    const matching = out.filter((l) => l.productId === productId);
    if (matching.length === 0) continue;
    let left = qty;
    for (const line of matching) {
      const take = Math.min(left, Math.max(line.quantityOrdered - line.quantityReceived, 0));
      line.quantityReceived += take;
      left -= take;
    }
    if (left > 0) matching[matching.length - 1].quantityReceived += left;
  }
  return out;
}

/** Ordered value of a PO at expected unit cost, KES. */
export function poExpectedTotal(
  lines: { quantityOrdered: number; expectedUnitCostKes: number }[],
): number {
  return (
    Math.round(lines.reduce((s, l) => s + l.quantityOrdered * l.expectedUnitCostKes, 0) * 100) / 100
  );
}
