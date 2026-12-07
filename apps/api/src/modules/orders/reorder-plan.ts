/**
 * Pure planning logic for "Buy again" (SPEC-06 R10, `POST /orders/:id/reorder`).
 *
 * Kept free of Supabase so the availability rules are unit-testable on their
 * own (`test/unit/reorder-plan.spec.ts`). The service feeds it the order's
 * lines, the current product rows and the summed branch stock, and executes
 * the plan against the cart.
 */

/** Why a line could not be (fully) put back in the cart. */
export type ReorderUnavailableReason =
  | 'discontinued'
  | 'out_of_stock'
  | 'limited_stock'
  /**
   * Added frame-only: the line's past lens choice can no longer be sold
   * (set by the service, not the planner). `added` equals `requested`.
   */
  | 'lens_unavailable';

/** One line of the original order. */
export interface ReorderSourceLine {
  productId: string;
  quantity: number;
  lensOption: unknown;
  /** Name snapshot used when the product row itself is gone. */
  name?: string | null;
}

/** The current state of a product, or undefined when it no longer exists. */
export interface ReorderProductState {
  id: string;
  name: string;
  isActive: boolean;
}

/** A line the service should add to the cart. */
export interface ReorderAddition {
  productId: string;
  quantity: number;
  lensOption: Record<string, unknown> | undefined;
}

export interface ReorderUnavailableItem {
  productId: string;
  name: string;
  reason: ReorderUnavailableReason;
  requested: number;
  added: number;
}

export interface ReorderPlan {
  additions: ReorderAddition[];
  unavailable: ReorderUnavailableItem[];
}

/** Same ceiling as `AddCartItemDto.quantity` / `CartService.updateItem`. */
export const REORDER_MAX_LINE_QTY = 100;

function lensKey(lens: unknown): string {
  return JSON.stringify(lens ?? null);
}

function asLensOption(lens: unknown): Record<string, unknown> | undefined {
  return lens && typeof lens === 'object' && !Array.isArray(lens)
    ? (lens as Record<string, unknown>)
    : undefined;
}

/**
 * Builds the reorder plan.
 *
 * - Lines with the same product AND the same lens option are merged, so an
 *   order that somehow carries duplicates does not double-count stock.
 * - A product that is missing or inactive is `discontinued`.
 * - `stock` holds the sum of `inventory.stock` across branches per product.
 *   A product with NO inventory rows is absent from the map and treated as
 *   available — the same rule the catalogue uses (`available_stock: null`)
 *   while the inventory import is pending. Checkout enforces real stock.
 * - Stock is allocated across lines of the same product in order, so two lens
 *   variants of one frame cannot both claim the last unit.
 * - When only part of a line is available, the available quantity is added
 *   and the line is also reported as `limited_stock`.
 */
export function planReorder(
  lines: ReorderSourceLine[],
  products: Map<string, ReorderProductState>,
  stock: Map<string, number>,
): ReorderPlan {
  const merged = new Map<string, ReorderSourceLine>();
  for (const line of lines) {
    const qty = Math.trunc(Number(line.quantity));
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const key = `${line.productId}|${lensKey(line.lensOption)}`;
    const existing = merged.get(key);
    if (existing) {
      existing.quantity += qty;
    } else {
      merged.set(key, { ...line, quantity: qty });
    }
  }

  const remaining = new Map(stock);
  const additions: ReorderAddition[] = [];
  const unavailable: ReorderUnavailableItem[] = [];

  for (const line of merged.values()) {
    const requested = Math.min(line.quantity, REORDER_MAX_LINE_QTY);
    const product = products.get(line.productId);
    const name = product?.name ?? line.name ?? 'Item';

    if (!product || !product.isActive) {
      unavailable.push({
        productId: line.productId,
        name,
        reason: 'discontinued',
        requested,
        added: 0,
      });
      continue;
    }

    const left = remaining.get(line.productId);
    const allowed = left === undefined ? requested : Math.max(0, Math.min(requested, left));
    if (left !== undefined) remaining.set(line.productId, left - allowed);

    if (allowed <= 0) {
      unavailable.push({
        productId: line.productId,
        name,
        reason: 'out_of_stock',
        requested,
        added: 0,
      });
      continue;
    }

    additions.push({
      productId: line.productId,
      quantity: allowed,
      lensOption: asLensOption(line.lensOption),
    });
    if (allowed < requested) {
      unavailable.push({
        productId: line.productId,
        name,
        reason: 'limited_stock',
        requested,
        added: allowed,
      });
    }
  }

  return { additions, unavailable };
}
