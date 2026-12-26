import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { assertPromoCodesEnabled, promoCodesEnabled } from '../../common/promo-codes';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import type { LensSelectionDto } from '../lenses/dto/lens-selection.dto';
import {
  describeStoredSelection,
  priceLensSelection,
  quoteDelivery,
  type DeliveryQuote,
  type LensSelectionView,
} from '../lenses/lens-pricing';
import { LensesService } from '../lenses/lenses.service';

/**
 * VAT rate applied to the (post-discount) cart subtotal. Optex Opticians is
 * VAT-registered in Kenya, where the standard rate is 16% — this mirrors the
 * `0.16` figure documented on the `orders` schema and used in the orders query
 * helper (`packages/db/src/queries/orders.ts`).
 */
const VAT_RATE = 0.16;

/** A single cart line joined to its product (name, price, image). */
export interface CartItemView {
  id: string;
  productId: string;
  quantity: number;
  /**
   * Free-form line configuration, WITHOUT the reserved `lens` key — the lens
   * choice is returned priced in `lens` instead.
   */
  lensOption: unknown | null;
  /** Priced lens choice (current prices), or null for a frame as sold. */
  lens: (LensSelectionView & { unavailable: boolean }) | null;
  /** Per-unit lens price (0 without lenses). */
  lensPriceKes: number;
  /** Frame + lens, per unit. */
  unitPriceKes: number;
  product: {
    id: string;
    slug: string;
    name: string;
    brand: string | null;
    priceKes: number;
    image: string | null;
  };
  lineTotalKes: number;
}

/** Applied-promo summary embedded in the cart view. */
export interface AppliedPromoView {
  code: string;
  discountType: 'percent' | 'fixed';
  value: number;
  discountKes: number;
}

/** Fully-computed cart returned by every cart endpoint. */
export interface CartView {
  cartId: string;
  items: CartItemView[];
  itemCount: number;
  /** Frames + lenses, before discount and VAT. */
  subtotalKes: number;
  /** The lens part of `subtotalKes`. */
  lensesKes: number;
  /**
   * Delivery quote at this subtotal. `totalKes` does NOT include it — the
   * fee depends on the delivery/pickup choice made at checkout.
   */
  delivery: DeliveryQuote;
  promo: AppliedPromoView | null;
  discountKes: number;
  vatKes: number;
  totalKes: number;
  /**
   * Only in the answer to an add whose `requestId` was carried out before:
   * nothing was added now, and `inCart` says whether what was added then (this
   * product with this very configuration) is still in the cart. False when it
   * was ordered or taken out since, for example on another device. Absent when
   * the earlier add predates migration 0111 and nobody noted what it was.
   */
  repeat?: { inCart: boolean };
}

/** What an earlier request added (`cart_add_requests`, 0111). */
interface EarlierAdd {
  product_id: string | null;
  lens_option: unknown;
}

/** Minimal `cart_items` row shape as returned by Supabase. */
interface CartItemRow {
  id: string;
  cart_id: string;
  product_id: string;
  quantity: number;
}

/** Minimal `promo_codes` row shape (mirrors the Supabase schema). */
interface PromoCodeRow {
  id: string;
  code: string;
  discount_type: 'percent' | 'fixed';
  value: number;
  category_id: string | null;
  max_uses: number | null;
  uses: number;
  starts_at: string | null;
  expires_at: string | null;
  is_active: boolean;
}

/** Round a KES amount to 2 decimal places. */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Server-side cart logic for the storefront. Uses the privileged service-role
 * Supabase client (`this.supabase.client`, RLS-bypassing) so ownership is
 * enforced in code: every cart/item is resolved through the caller's
 * `customers.id` (looked up from the JWT's `auth_user_id`).
 */
@Injectable()
export class CartService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly lenses: LensesService,
  ) {}

  // ─── Public API ────────────────────────────────────────────────────────────

  /** Get-or-create the caller's cart and return it fully computed. */
  async getCart(authUserId: string): Promise<CartView> {
    const cartId = await this.getOrCreateCartId(authUserId);
    return this.buildCartView(cartId);
  }

  /**
   * Add a product to the caller's cart, or increment if already present.
   *
   * With a `requestId` the add happens once however often it is sent: a repeat
   * answers with the cart as it is now (0110) and with `repeat`. Asked first,
   * because by the time of a second try the frame or the lens may have been
   * retired, and the customer must not be told that what is in the cart could
   * not be added.
   */
  async addItem(
    authUserId: string,
    productId: string,
    quantity: number,
    lensOption?: Record<string, unknown>,
    lens?: LensSelectionDto,
    requestId?: string,
  ): Promise<CartView> {
    const customerId = await this.resolveCustomerId(authUserId);
    const cartId = await this.getOrCreateCartId(authUserId, customerId);
    const qty = Math.max(1, Math.trunc(quantity || 1));

    const earlier = requestId ? await this.earlierAdd(cartId, requestId) : null;
    if (earlier) return this.buildCartView(cartId, earlier);

    // Confirm the product exists and is purchasable before touching the cart.
    const { data: product, error: productError } = await this.supabase.client
      .from('products')
      .select('id')
      .eq('id', productId)
      .eq('is_active', true)
      .maybeSingle();
    if (productError) throw toHttpException(productError);
    if (!product) {
      throw new NotFoundException('This product is no longer available.');
    }

    // Two frame colours or lens configurations of one product are separate
    // lines; the same configuration again raises the quantity of its line.
    const { data: added, error } = await this.supabase.client.rpc('add_cart_item', {
      p_cart_id: cartId,
      p_product_id: productId,
      p_quantity: qty,
      p_lens_option: await this.composeLensOption(customerId, lensOption, lens),
      p_request_id: requestId ?? null,
    });
    if (error) throw toHttpException(error);

    // False: a copy of this request got there while this one was on its way.
    const copy = added === false && requestId ? await this.earlierAdd(cartId, requestId) : null;
    return this.buildCartView(cartId, copy);
  }

  /** What this cart was given by the add called [requestId]; null for a new one. */
  private async earlierAdd(cartId: string, requestId: string): Promise<EarlierAdd | null> {
    const { data, error } = await this.supabase.client
      .from('cart_add_requests')
      .select('product_id, lens_option')
      .eq('cart_id', cartId)
      .eq('request_id', requestId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    return data as EarlierAdd | null;
  }

  /** Set the absolute quantity of a line (removing it when ≤ 0). */
  async updateItem(authUserId: string, itemId: string, quantity: number): Promise<CartView> {
    const cartId = await this.getOrCreateCartId(authUserId);
    await this.assertItemBelongsToCart(itemId, cartId);

    if (quantity <= 0) {
      const { error } = await this.supabase.client
        .from('cart_items')
        .delete()
        .eq('id', itemId)
        .eq('cart_id', cartId);
      if (error) throw toHttpException(error);
      return this.buildCartView(cartId);
    }

    const { error } = await this.supabase.client
      .from('cart_items')
      .update({ quantity: Math.min(100, Math.trunc(quantity)) })
      .eq('id', itemId)
      .eq('cart_id', cartId);
    if (error) throw toHttpException(error);

    return this.buildCartView(cartId);
  }

  /** Remove a line from the caller's cart (ownership-checked). */
  async removeItem(authUserId: string, itemId: string): Promise<CartView> {
    const cartId = await this.getOrCreateCartId(authUserId);
    await this.assertItemBelongsToCart(itemId, cartId);

    const { error } = await this.supabase.client
      .from('cart_items')
      .delete()
      .eq('id', itemId)
      .eq('cart_id', cartId);
    if (error) throw toHttpException(error);

    return this.buildCartView(cartId);
  }

  /**
   * "Change lenses" on a cart line: replace its lens choice (or drop it with
   * `null`, i.e. frame as sold). The choice is validated and priced exactly as
   * on add-to-cart — ids only, prices from `lens_options` — and the line's
   * other configuration (frame colour, …) is kept.
   *
   * If the new configuration matches another line of the same product, the
   * two are merged (quantities added, this line removed), the same rule
   * `addItem` applies, so the cart never holds two identical lines.
   */
  async updateItemLens(
    authUserId: string,
    itemId: string,
    lens: LensSelectionDto | null,
  ): Promise<CartView> {
    const customerId = await this.resolveCustomerId(authUserId);
    const cartId = await this.getOrCreateCartId(authUserId, customerId);

    const { data: row, error: readError } = await this.supabase.client
      .from('cart_items')
      .select('id, cart_id, product_id, quantity, lens_option')
      .eq('id', itemId)
      .maybeSingle();
    if (readError) throw toHttpException(readError);
    if (!row) throw new NotFoundException('This item is no longer in your cart.');
    const line = row as CartItemRow & { lens_option: unknown };
    if (line.cart_id !== cartId) {
      throw new ForbiddenException('This cart item does not belong to you');
    }

    const current =
      line.lens_option && typeof line.lens_option === 'object'
        ? { ...(line.lens_option as Record<string, unknown>) }
        : {};
    const next = await this.composeLensOption(customerId, current, lens ?? undefined);

    const { data: siblings, error: siblingError } = await this.supabase.client
      .from('cart_items')
      .select('id, lens_option')
      .eq('cart_id', cartId)
      .eq('product_id', line.product_id)
      .order('id', { ascending: true });
    if (siblingError) throw toHttpException(siblingError);
    const twin = ((siblings ?? []) as { id: string; lens_option: unknown }[]).find(
      (s) => s.id !== itemId && JSON.stringify(s.lens_option ?? null) === JSON.stringify(next),
    );

    if (twin) {
      await this.incrementItem(twin.id, line.quantity);
      const { error } = await this.supabase.client
        .from('cart_items')
        .delete()
        .eq('id', itemId)
        .eq('cart_id', cartId);
      if (error) throw toHttpException(error);
      return this.buildCartView(cartId);
    }

    const { error } = await this.supabase.client
      .from('cart_items')
      .update({ lens_option: next })
      .eq('id', itemId)
      .eq('cart_id', cartId);
    if (error) throw toHttpException(error);
    return this.buildCartView(cartId);
  }

  /**
   * Validate and apply a promo code to the caller's cart. Throws
   * `BadRequestException` with the reason when the code is unusable.
   */
  async applyPromo(authUserId: string, code: string): Promise<CartView> {
    // No promotions at launch (PROMO_CODES_ENABLED, default off).
    assertPromoCodesEnabled();
    const cartId = await this.getOrCreateCartId(authUserId);
    const normalized = code.trim().toUpperCase();

    const { data, error } = await this.supabase.client
      .from('promo_codes')
      .select(
        'id, code, discount_type, value, category_id, max_uses, uses, starts_at, expires_at, is_active',
      )
      .eq('code', normalized)
      .maybeSingle();
    if (error) {
      throw new InternalServerErrorException('Failed to look up promo code');
    }
    if (!data) {
      throw new BadRequestException('Promo code not found.');
    }

    const promo = data as PromoCodeRow;
    const now = Date.now();

    if (!promo.is_active) {
      throw new BadRequestException('This promo code is no longer active.');
    }
    if (promo.starts_at && new Date(promo.starts_at).getTime() > now) {
      throw new BadRequestException('This promo code is not yet valid.');
    }
    if (promo.expires_at && new Date(promo.expires_at).getTime() < now) {
      throw new BadRequestException('This promo code has expired.');
    }
    if (promo.max_uses !== null && promo.uses >= promo.max_uses) {
      throw new BadRequestException('This promo code has reached its usage limit.');
    }

    const { error: saveError } = await this.supabase.client
      .from('carts')
      .update({ promo_code: promo.code })
      .eq('id', cartId);
    if (saveError) throw toHttpException(saveError);
    return this.buildCartView(cartId);
  }

  /** Clear any applied promo from the caller's cart. */
  async clearPromo(authUserId: string): Promise<CartView> {
    const cartId = await this.getOrCreateCartId(authUserId);
    const { error } = await this.supabase.client
      .from('carts')
      .update({ promo_code: null })
      .eq('id', cartId);
    if (error) throw toHttpException(error);
    return this.buildCartView(cartId);
  }

  // ─── Internals ───────────────────────────────────────────────────────────

  /**
   * Resolve the caller's `customers.id` from the JWT `auth_user_id`.
   *
   * CRITICAL: the JWT `user.id` equals `customers.auth_user_id`, NOT
   * `customers.id`. Cart rows reference `customers.id`, so we must translate.
   */
  private async resolveCustomerId(authUserId: string): Promise<string> {
    const { data, error } = await this.supabase.client
      .from('customers')
      .select('id')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) {
      throw new NotFoundException('No customer profile for the current user');
    }
    return (data as { id: string }).id;
  }

  /**
   * Get-or-create the caller's cart and return its id.
   *
   * D-3 FIX: the original select-then-insert pattern races when two tabs open
   * at once (both see no cart, both INSERT, one hits the unique constraint on
   * `carts.customer_id`). We upsert with ON CONFLICT DO NOTHING and then always
   * re-select, so concurrent callers converge on the same row.
   */
  private async getOrCreateCartId(authUserId: string, knownCustomerId?: string): Promise<string> {
    const customerId = knownCustomerId ?? (await this.resolveCustomerId(authUserId));

    const { error: upsertError } = await this.supabase.client
      .from('carts')
      .upsert({ customer_id: customerId }, { onConflict: 'customer_id', ignoreDuplicates: true });
    if (upsertError) throw toHttpException(upsertError);

    const { data: cart, error } = await this.supabase.client
      .from('carts')
      .select('id')
      .eq('customer_id', customerId)
      .single();
    if (error) throw toHttpException(error);
    return (cart as { id: string }).id;
  }

  /**
   * Build the stored `lens_option`: the client's free-form keys minus the
   * reserved `lens` key (which only this method writes), plus the validated
   * lens choice — ids only, so `place_order` prices it from `lens_options`.
   * Throws a 400 with a stable `code` for a choice the customer must fix.
   */
  private async composeLensOption(
    customerId: string,
    lensOption: Record<string, unknown> | undefined,
    lens: LensSelectionDto | undefined,
  ): Promise<Record<string, unknown> | null> {
    const rest: Record<string, unknown> = { ...(lensOption ?? {}) };
    delete rest.lens;
    if (lens) {
      const options = await this.lenses.allOptionRows();
      let owns = true;
      if (lens.prescriptionId) {
        owns = await this.lenses.customerOwnsPrescription(customerId, lens.prescriptionId);
      }
      const { stored } = priceLensSelection(lens, options, () => owns);
      rest.lens = stored;
    }
    return Object.keys(rest).length > 0 ? rest : null;
  }

  /** Throw `ForbiddenException` if the item is not in the caller's cart. */
  private async assertItemBelongsToCart(itemId: string, cartId: string): Promise<void> {
    const { data, error } = await this.supabase.client
      .from('cart_items')
      .select('id, cart_id')
      .eq('id', itemId)
      .maybeSingle();
    if (error) throw toHttpException(error);
    if (!data) {
      throw new NotFoundException('This item is no longer in your cart.');
    }
    if ((data as CartItemRow).cart_id !== cartId) {
      throw new ForbiddenException('This cart item does not belong to you');
    }
  }

  /**
   * Atomically increment a line's quantity via the `increment_cart_item_qty`
   * RPC (migration 0007). Serialised by Postgres, so concurrent "+1" requests
   * never lose an increment (H-6 fix mirrored from cart.ts).
   */
  private async incrementItem(itemId: string, delta: number): Promise<void> {
    const { data, error } = await this.supabase.client.rpc('increment_cart_item_qty', {
      item_id: itemId,
      delta,
    });
    if (error) throw toHttpException(error);
    if (!data || (Array.isArray(data) && data.length === 0)) {
      throw new BadRequestException('Cart quantity cannot exceed 100 items.');
    }
  }

  /**
   * Hydrate the cart with product details, look up any applied promo, and
   * compute subtotal, discount, VAT, and total.
   *
   * VAT is charged on the post-discount taxable base (subtotal − discount),
   * matching Kenya VAT treatment; the discount math mirrors the promotions
   * module and the VAT/total arithmetic mirrors the orders query helper.
   *
   * With [earlier], the answer also says whether that add is still in the cart.
   */
  private async buildCartView(cartId: string, earlier?: EarlierAdd | null): Promise<CartView> {
    const { data, error } = await this.supabase.client
      .from('cart_items')
      .select(
        `
        id,
        cart_id,
        product_id,
        quantity,
        lens_option,
        product:products!inner ( id, slug, name, brand, images, price_kes )
        `,
      )
      .eq('cart_id', cartId)
      .order('id', { ascending: true });
    if (error) throw toHttpException(error);

    type RawJoin = {
      id: string;
      cart_id: string;
      product_id: string;
      quantity: number;
      lens_option: unknown | null;
      product: {
        id: string;
        slug: string;
        name: string;
        brand: string | null;
        images: string[] | null;
        price_kes: number;
      } | null;
    };

    const rows = (data ?? []) as unknown as RawJoin[];
    const [options, settings] = await Promise.all([
      this.lenses.allOptionRows(),
      this.lenses.settingsRow(),
    ]);

    // Drop rows whose product was deleted out from under us rather than
    // crashing the cart on render (defensive, mirrors cart.ts).
    const items: CartItemView[] = rows
      .filter((r) => r.product !== null)
      .map((r) => {
        const product = r.product!;
        const priceKes = Number(product.price_kes);
        const raw =
          r.lens_option && typeof r.lens_option === 'object'
            ? (r.lens_option as Record<string, unknown>)
            : null;
        const lens = describeStoredSelection(raw?.lens, options);
        const freeForm = raw ? { ...raw } : null;
        if (freeForm) delete freeForm.lens;
        const lensPriceKes = lens?.lensPriceKes ?? 0;
        const unitPriceKes = round2(priceKes + lensPriceKes);
        return {
          id: r.id,
          productId: r.product_id,
          quantity: r.quantity,
          lensOption: freeForm && Object.keys(freeForm).length > 0 ? freeForm : null,
          lens,
          lensPriceKes,
          unitPriceKes,
          product: {
            id: product.id,
            slug: product.slug,
            name: product.name,
            brand: product.brand,
            priceKes,
            image: product.images?.[0] ?? null,
          },
          lineTotalKes: round2(unitPriceKes * r.quantity),
        };
      });

    const subtotalKes = round2(items.reduce((sum, i) => sum + i.unitPriceKes * i.quantity, 0));
    const lensesKes = round2(items.reduce((sum, i) => sum + i.lensPriceKes * i.quantity, 0));
    const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);

    const { promo, discountKes } = await this.resolveAppliedPromo(cartId, subtotalKes);

    // VAT on the discounted taxable base; total = base + VAT (no shipping at
    // the cart stage — shipping is added at checkout in the orders module).
    const taxableBase = round2(subtotalKes - discountKes);
    const vatKes = round2(taxableBase * VAT_RATE);
    const totalKes = round2(taxableBase + vatKes);

    // Both sides come out of jsonb columns, which put the keys in one order.
    const config = (lensOption: unknown) => JSON.stringify(lensOption ?? null);
    const repeat = earlier?.product_id
      ? {
          inCart: rows.some(
            (r) =>
              r.product !== null &&
              r.product_id === earlier.product_id &&
              config(r.lens_option) === config(earlier.lens_option),
          ),
        }
      : undefined;

    return {
      cartId,
      items,
      itemCount,
      subtotalKes,
      lensesKes,
      delivery: quoteDelivery(settings, subtotalKes),
      promo,
      discountKes,
      vatKes,
      totalKes,
      ...(repeat && { repeat }),
    };
  }

  /**
   * Resolve the cart's currently-applied promo (if any) and compute its
   * discount against the supplied subtotal. Re-validates the code on every read
   * so an expired/exhausted code silently stops discounting; an invalid code is
   * dropped from the in-memory store.
   */
  private async resolveAppliedPromo(
    cartId: string,
    subtotalKes: number,
  ): Promise<{ promo: AppliedPromoView | null; discountKes: number }> {
    const { data: cart, error: cartError } = await this.supabase.client
      .from('carts')
      .select('promo_code')
      .eq('id', cartId)
      .maybeSingle();
    if (cartError) throw toHttpException(cartError);
    const code = (cart as { promo_code?: string | null } | null)?.promo_code ?? null;
    // A code stored before promotions were switched off no longer discounts:
    // checkout would refuse it, so the cart must not quote it either.
    if (!code || !promoCodesEnabled()) return { promo: null, discountKes: 0 };

    const { data, error } = await this.supabase.client
      .from('promo_codes')
      .select(
        'id, code, discount_type, value, category_id, max_uses, uses, starts_at, expires_at, is_active',
      )
      .eq('code', code)
      .maybeSingle();
    if (error || !data) {
      await this.supabase.client.from('carts').update({ promo_code: null }).eq('id', cartId);
      return { promo: null, discountKes: 0 };
    }

    const promo = data as PromoCodeRow;
    const now = Date.now();
    const stillValid =
      promo.is_active &&
      !(promo.starts_at && new Date(promo.starts_at).getTime() > now) &&
      !(promo.expires_at && new Date(promo.expires_at).getTime() < now) &&
      !(promo.max_uses !== null && promo.uses >= promo.max_uses);

    if (!stillValid) {
      await this.supabase.client.from('carts').update({ promo_code: null }).eq('id', cartId);
      return { promo: null, discountKes: 0 };
    }

    const discountKes = this.computeDiscountKes(
      promo.discount_type,
      Number(promo.value),
      subtotalKes,
    );

    return {
      promo: {
        code: promo.code,
        discountType: promo.discount_type,
        value: Number(promo.value),
        discountKes,
      },
      discountKes,
    };
  }

  /**
   * Compute the KES discount for a subtotal. Percentage discounts are
   * `subtotal * value / 100`; fixed discounts are the flat `value`. Both are
   * clamped to `[0, subtotal]` so the total never goes negative, then rounded
   * to 2 decimals (mirrors the promotions module).
   */
  private computeDiscountKes(
    discountType: 'percent' | 'fixed',
    value: number,
    subtotalKes: number,
  ): number {
    const raw = discountType === 'percent' ? (subtotalKes * value) / 100 : value;
    const clamped = Math.min(Math.max(raw, 0), subtotalKes);
    return round2(clamped);
  }
}
