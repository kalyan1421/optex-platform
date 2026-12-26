import { createHash } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { LENS_ERROR, type LensSelectionInput } from '../lenses/lens-pricing';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { CartService, type CartView } from '../cart/cart.service';
import {
  planReorder,
  type ReorderAddition,
  type ReorderProductState,
  type ReorderSourceLine,
  type ReorderUnavailableItem,
} from './reorder-plan';

/** Response of `POST /orders/:id/reorder`. */
export interface ReorderResultView {
  /** Order lines added to the cart (fully or partly). */
  added: number;
  unavailable: ReorderUnavailableItem[];
  cart: CartView;
  /**
   * Only when this `requestId` had already added every line, so that nothing
   * was added now: whether any of them is still in the cart (see `CartView`).
   */
  repeat?: { inCart: boolean };
}

interface OrderItemRow {
  product_id: string;
  quantity: number;
  lens_option: unknown;
  // PostgREST types an embedded to-one relation as an array; at runtime it is
  // a single object (or null). Both shapes are handled below.
  product:
    | { id: string; name: string; is_active: boolean }
    | { id: string; name: string; is_active: boolean }[]
    | null;
}

function embeddedProduct(
  item: OrderItemRow,
): { id: string; name: string; is_active: boolean } | null {
  const p = item.product;
  if (Array.isArray(p)) return p[0] ?? null;
  return p ?? null;
}

/**
 * "Buy again" (SPEC-06 R10). Copies the still-available lines of one of the
 * caller's orders — any status, cancelled included, which is the case R10 was
 * written for — into the caller's cart, keeping each line's lens option.
 *
 * Nothing is reserved: stock is a hint here exactly as on the product page, and
 * `place_order` re-checks it at checkout. Additions go through
 * `CartService.addItem`, so merging with lines already in the cart and the
 * product-active check follow the normal add-to-cart rules.
 */

/**
 * Wave 3 (lenses): the lens ids a past line was bought with
 * (`lens_option.lens`, written only by the API). Passed back through
 * `CartService.addItem`'s `lens` argument so the choice is re-validated and
 * re-priced at today's prices instead of being dropped.
 */
function storedLensChoice(lensOption: unknown): LensSelectionInput | undefined {
  if (!lensOption || typeof lensOption !== 'object') return undefined;
  const lens = (lensOption as Record<string, unknown>).lens;
  if (!lens || typeof lens !== 'object') return undefined;
  return lens as LensSelectionInput;
}

/** Lens-choice 400s from `priceLensSelection` (stable codes, see `LENS_ERROR`). */
const LENS_CHOICE_CODES: ReadonlySet<string> = new Set(Object.values(LENS_ERROR));

export function isLensChoiceError(err: unknown): boolean {
  if (!(err instanceof BadRequestException)) return false;
  const body = err.getResponse();
  const code = body && typeof body === 'object' ? (body as { code?: unknown }).code : undefined;
  return typeof code === 'string' && LENS_CHOICE_CODES.has(code);
}

/**
 * The id under which one line of a reorder is added (0110). Made from the line
 * itself, not from its place in the plan: the plan is worked out again on every
 * try, and a frame that has sold out in between would shift the rest. A try that
 * failed half-way is so completed by the next one, and nothing goes in twice.
 */
export function lineRequestId(
  requestId: string | undefined,
  line: Pick<ReorderAddition, 'productId' | 'lensOption'>,
): string | undefined {
  if (!requestId) return undefined;
  const key = `${line.productId}|${JSON.stringify(line.lensOption ?? null)}`;
  return `${requestId}:${createHash('sha256').update(key).digest('hex').slice(0, 24)}`;
}

@Injectable()
export class ReorderService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly cart: CartService,
  ) {}

  async reorder(
    authUserId: string,
    orderId: string,
    requestId?: string,
  ): Promise<ReorderResultView> {
    const customerId = await this.resolveCustomerId(authUserId);

    const { data: order, error } = await this.supabase.client
      .from('orders')
      .select(
        `id, customer_id,
         order_items ( product_id, quantity, lens_option,
           product:products ( id, name, is_active ) )`,
      )
      .eq('id', orderId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    // Someone else's order is indistinguishable from a missing one.
    if (!order || (order as { customer_id: string }).customer_id !== customerId) {
      throw new NotFoundException('Order not found.');
    }

    const items = ((order as unknown as { order_items?: OrderItemRow[] }).order_items ?? []).filter(
      (i) => i && i.product_id,
    );

    const products = new Map<string, ReorderProductState>();
    for (const item of items) {
      const product = embeddedProduct(item);
      if (product) {
        products.set(product.id, {
          id: product.id,
          name: product.name,
          isActive: product.is_active,
        });
      }
    }

    const stock = await this.stockTotals([...products.keys()]);

    const lines: ReorderSourceLine[] = items.map((i) => ({
      productId: i.product_id,
      quantity: i.quantity,
      lensOption: i.lens_option,
      name: embeddedProduct(i)?.name ?? null,
    }));

    const plan = planReorder(lines, products, stock);

    const unavailable = [...plan.unavailable];
    let added = 0;
    const repeats: { inCart: boolean }[] = [];
    for (const addition of plan.additions) {
      try {
        const { lensFallback, repeat } = await this.addLine(
          authUserId,
          addition,
          lineRequestId(requestId, addition),
        );
        added += 1;
        if (repeat) repeats.push(repeat);
        if (lensFallback) {
          unavailable.push({
            productId: addition.productId,
            name: products.get(addition.productId)?.name ?? 'Item',
            reason: 'lens_unavailable',
            requested: addition.quantity,
            added: addition.quantity,
          });
        }
      } catch (err) {
        // The product went inactive between the read and the add. Report it
        // rather than failing the whole reorder for one line.
        if (err instanceof NotFoundException) {
          unavailable.push({
            productId: addition.productId,
            name: products.get(addition.productId)?.name ?? 'Item',
            reason: 'discontinued',
            requested: addition.quantity,
            added: 0,
          });
          continue;
        }
        throw err;
      }
    }

    const cart = await this.cart.getCart(authUserId);
    const allRepeats = added > 0 && repeats.length === added;
    return {
      added,
      unavailable,
      cart,
      ...(allRepeats && { repeat: { inCart: repeats.some((r) => r.inCart) } }),
    };
  }

  /**
   * Adds one planned line. When its past lens choice can no longer be sold
   * (an option retired since, a coating combination now refused, or a
   * prescription that has gone), the line goes in frame-only instead of
   * failing the whole reorder half-way — earlier lines are already in the
   * cart by then. `lensFallback` says that this was done, so the caller reports
   * it as `lens_unavailable`.
   */
  private async addLine(
    authUserId: string,
    addition: ReorderAddition,
    requestId?: string,
  ): Promise<{ lensFallback: boolean; repeat?: { inCart: boolean } }> {
    const lens = storedLensChoice(addition.lensOption);
    try {
      const { repeat } = await this.cart.addItem(
        authUserId,
        addition.productId,
        addition.quantity,
        addition.lensOption,
        lens,
        requestId,
      );
      return { lensFallback: false, repeat };
    } catch (err) {
      if (!lens || !isLensChoiceError(err)) throw err;
    }
    // `composeLensOption` drops the reserved `lens` key from `lensOption`, so
    // passing no `lens` keeps the frame colour etc. and sells the frame as is.
    // The same id again: a refused add has not used it up.
    const { repeat } = await this.cart.addItem(
      authUserId,
      addition.productId,
      addition.quantity,
      addition.lensOption,
      undefined,
      requestId,
    );
    return { lensFallback: true, repeat };
  }

  /** Summed `inventory.stock` per product; products with no rows are absent. */
  private async stockTotals(productIds: string[]): Promise<Map<string, number>> {
    const totals = new Map<string, number>();
    if (productIds.length === 0) return totals;
    const { data, error } = await this.supabase.client
      .from('inventory')
      .select('product_id, stock')
      .in('product_id', productIds);
    if (error) throw toHttpException(error);
    for (const row of (data ?? []) as { product_id: string; stock: number }[]) {
      totals.set(row.product_id, (totals.get(row.product_id) ?? 0) + Number(row.stock));
    }
    return totals;
  }

  private async resolveCustomerId(authUserId: string): Promise<string> {
    const { data, error } = await this.supabase.client
      .from('customers')
      .select('id')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('No customer profile for the current user.');
    return (data as { id: string }).id;
  }
}
