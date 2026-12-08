import { BadRequestException, Logger, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  PROMO_CODES_DISABLED,
  assertPromoCodesEnabled,
  promoCodesEnabled,
} from '../../src/common/promo-codes';
import { CartService } from '../../src/modules/cart/cart.service';
import { UpdateCartItemLensDto } from '../../src/modules/cart/dto/update-cart-item-lens.dto';
import {
  DEFAULT_DELIVERY_SETTINGS,
  LENS_ERROR,
  type LensOptionRow,
} from '../../src/modules/lenses/lens-pricing';
import { resolveFirstImage, summaryLines } from '../../src/modules/orders/order-thumbnail';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { ReorderService, isLensChoiceError } from '../../src/modules/orders/reorder.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';

/**
 * Wave 4 checkout & orders polish: the promo-code launch switch, the reorder
 * frame-only fallback, the cart "Change lenses" PATCH and order thumbnails.
 * The database is a recording fake (same pattern as review-fixes.spec.ts).
 */
type Call = [string, unknown[]];
type Chain = { table: string; calls: Call[] };

function fakeDb(respond: (chain: Chain) => unknown) {
  const chains: Chain[] = [];
  const from = (table: string) => {
    const chain: Chain = { table, calls: [] };
    chains.push(chain);
    const b: Record<string, unknown> = {};
    for (const m of [
      'select',
      'update',
      'insert',
      'upsert',
      'delete',
      'eq',
      'in',
      'order',
      'range',
      'maybeSingle',
      'single',
    ]) {
      b[m] = (...args: unknown[]) => {
        chain.calls.push([m, args]);
        return b;
      };
    }
    b.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve()
        .then(() => respond(chain))
        .then(resolve, reject);
    return b;
  };
  const rpc = jest.fn(async () => ({ data: [{ id: 'x' }], error: null }));
  return { client: { from, rpc }, chains };
}

const has = (chain: Chain, m: string) => chain.calls.some(([cm]) => cm === m);
const argOf = (chain: Chain, m: string) => chain.calls.find(([cm]) => cm === m)?.[1][0];

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const lensOpt = (
  n: number,
  code: string,
  kind: 'vision' | 'coating',
  price: number,
  extra: Partial<LensOptionRow> = {},
): LensOptionRow => ({
  id: uuid(n),
  code,
  kind,
  name: code,
  description: null,
  price_kes: price,
  requires_prescription: false,
  sort: n,
  active: true,
  ...extra,
});

let savedEnv: string | undefined;
beforeEach(() => {
  savedEnv = process.env.PROMO_CODES_ENABLED;
  delete process.env.PROMO_CODES_ENABLED;
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  if (savedEnv === undefined) delete process.env.PROMO_CODES_ENABLED;
  else process.env.PROMO_CODES_ENABLED = savedEnv;
  jest.restoreAllMocks();
});

// ─── 1. Promo codes off at launch ────────────────────────────────────────────

describe('PROMO_CODES_ENABLED', () => {
  it('is off unless exactly "true"', () => {
    expect(promoCodesEnabled(undefined)).toBe(false);
    expect(promoCodesEnabled('')).toBe(false);
    expect(promoCodesEnabled('false')).toBe(false);
    expect(promoCodesEnabled('1')).toBe(false);
    expect(promoCodesEnabled('yes')).toBe(false);
    expect(promoCodesEnabled('true')).toBe(true);
    expect(promoCodesEnabled(' TRUE ')).toBe(true);
  });

  it('reads the environment when no value is passed', () => {
    expect(promoCodesEnabled()).toBe(false);
    process.env.PROMO_CODES_ENABLED = 'true';
    expect(promoCodesEnabled()).toBe(true);
  });

  it('refuses with 400 PROMO_CODES_DISABLED when off', () => {
    expect(() => assertPromoCodesEnabled('false')).toThrow(BadRequestException);
    try {
      assertPromoCodesEnabled(undefined);
    } catch (e) {
      expect((e as BadRequestException).getStatus()).toBe(400);
      expect((e as BadRequestException).getResponse()).toMatchObject({
        code: PROMO_CODES_DISABLED,
      });
    }
    expect(() => assertPromoCodesEnabled('true')).not.toThrow();
  });

  const payments = (env: Record<string, string | undefined>) =>
    new PaymentsService(
      {} as never,
      { isConfigured: () => false } as never,
      { isConfigured: () => false } as never,
      {} as never,
      {} as never,
      {} as never,
      { get: (key: string) => env[key] } as never,
      {} as never,
    );

  it('GET /payments/config reports promoCodes (default false)', () => {
    expect(payments({ PAYMENTS_MODE: 'mock' }).paymentsConfig().promoCodes).toBe(false);
    expect(
      payments({ PAYMENTS_MODE: 'mock', PROMO_CODES_ENABLED: 'true' }).paymentsConfig().promoCodes,
    ).toBe(true);
  });

  it('cart apply-promo answers 400 PROMO_CODES_DISABLED without touching the database', async () => {
    const db = fakeDb(() => ({ data: null, error: null }));
    const cart = new CartService(db as never, {} as never);
    await expect(cart.applyPromo('auth-1', 'WELCOME10')).rejects.toMatchObject({
      response: { code: PROMO_CODES_DISABLED },
    });
    expect(db.chains).toHaveLength(0);
  });

  it('checkout with a promo code answers 400 PROMO_CODES_DISABLED before place_order', async () => {
    const db = fakeDb(() => ({ data: null, error: null }));
    const orders = new OrdersService(
      db as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
      { notify: jest.fn() } as never,
      { get: () => undefined } as never,
      {} as never,
      { settingsRow: async () => DEFAULT_DELIVERY_SETTINGS } as never,
      {} as never,
      {} as never, // SPEC-12 F DeliveryService (unused on these paths)
    );
    await expect(
      orders.checkout('auth-1', {
        paymentMethod: 'mpesa',
        promoCode: 'WELCOME10',
        shippingAddress: {},
      } as never),
    ).rejects.toMatchObject({ response: { code: PROMO_CODES_DISABLED } });
    expect(db.client.rpc).not.toHaveBeenCalled();
    expect(db.chains).toHaveLength(0);
  });
});

// ─── 2. Reorder with a retired lens option ───────────────────────────────────

describe('ReorderService lens fallback', () => {
  const lensA = {
    visionId: uuid(1),
    coatingIds: [],
    prescriptionId: null,
    prescriptionLater: false,
  };

  function orderDb() {
    return fakeDb((chain) => {
      if (chain.table === 'customers') return { data: { id: 'c1' }, error: null };
      if (chain.table === 'orders') {
        return {
          data: {
            id: 'o1',
            customer_id: 'c1',
            order_items: [
              {
                product_id: 'p1',
                quantity: 1,
                lens_option: { frameColor: 'black', lens: lensA },
                product: { id: 'p1', name: 'Aviator', is_active: true },
              },
              {
                product_id: 'p2',
                quantity: 2,
                lens_option: null,
                product: { id: 'p2', name: 'Round', is_active: true },
              },
            ],
          },
          error: null,
        };
      }
      if (chain.table === 'inventory') return { data: [], error: null };
      return { data: null, error: null };
    });
  }

  it('adds a line whose lens was retired frame-only and reports lens_unavailable', async () => {
    const addItem = jest.fn(
      async (_u: string, _p: string, _q: number, _o: unknown, lens?: unknown) => {
        if (lens) {
          throw new BadRequestException({
            code: LENS_ERROR.OPTION_UNAVAILABLE,
            message: 'That lens type is no longer available.',
          });
        }
        return {};
      },
    );
    const cart = { addItem, getCart: jest.fn(async () => ({ cartId: 'k1' })) };
    const svc = new ReorderService(orderDb() as never, cart as never);

    const result = await svc.reorder('auth-1', 'o1');

    expect(result.added).toBe(2);
    expect(result.unavailable).toEqual([
      { productId: 'p1', name: 'Aviator', reason: 'lens_unavailable', requested: 1, added: 1 },
    ]);
    // Tried with the lens, then frame-only — keeping the frame colour.
    expect(addItem).toHaveBeenCalledTimes(3);
    expect(addItem.mock.calls[0][4]).toEqual(lensA);
    expect(addItem.mock.calls[1][4]).toBeUndefined();
    expect(addItem.mock.calls[1][3]).toMatchObject({ frameColor: 'black' });
    // The later line still went in.
    expect(addItem.mock.calls[2][1]).toBe('p2');
  });

  it('still fails the reorder for a non-lens error', async () => {
    const addItem = jest.fn(async () => {
      throw new BadRequestException('Cart quantity cannot exceed 100 items.');
    });
    const svc = new ReorderService(
      orderDb() as never,
      {
        addItem,
        getCart: jest.fn(),
      } as never,
    );
    await expect(svc.reorder('auth-1', 'o1')).rejects.toThrow('Cart quantity');
    expect(addItem).toHaveBeenCalledTimes(1);
  });

  it('isLensChoiceError recognises only the lens codes', () => {
    for (const code of Object.values(LENS_ERROR)) {
      expect(isLensChoiceError(new BadRequestException({ code, message: 'x' }))).toBe(true);
    }
    expect(isLensChoiceError(new BadRequestException({ code: 'COD_LIMIT' }))).toBe(false);
    expect(isLensChoiceError(new BadRequestException('plain'))).toBe(false);
    expect(isLensChoiceError(new NotFoundException())).toBe(false);
  });
});

// ─── 8. Change lenses on a cart line ─────────────────────────────────────────

describe('CartService.updateItemLens (PATCH /cart/items/:id/lens)', () => {
  const single = lensOpt(1, 'single_vision', 'vision', 2500);
  const frameOnly = lensOpt(2, 'frame_only', 'vision', 0);
  const retired = lensOpt(3, 'old_type', 'vision', 4000, { active: false });
  const antiGlare = lensOpt(4, 'anti_glare', 'coating', 1000);
  const options = [single, frameOnly, retired, antiGlare];
  const lenses = {
    allOptionRows: async () => options,
    settingsRow: async () => DEFAULT_DELIVERY_SETTINGS,
    customerOwnsPrescription: async () => true,
  };

  function cartDb(siblings: { id: string; lens_option: unknown }[] = []) {
    return fakeDb((chain) => {
      if (chain.table === 'customers') return { data: { id: 'c1' }, error: null };
      if (chain.table === 'carts') return { data: { id: 'k1', promo_code: null }, error: null };
      if (chain.table === 'cart_items') {
        if (has(chain, 'maybeSingle')) {
          return {
            data: {
              id: 'line1',
              cart_id: 'k1',
              product_id: 'p1',
              quantity: 2,
              lens_option: { frameColor: 'black', lens: { visionId: retired.id } },
            },
            error: null,
          };
        }
        if (has(chain, 'update') || has(chain, 'delete')) return { data: null, error: null };
        // sibling lookup / cart view read
        if (argOf(chain, 'select') === 'id, lens_option') {
          return { data: [{ id: 'line1', lens_option: null }, ...siblings], error: null };
        }
        return { data: [], error: null };
      }
      return { data: null, error: null };
    });
  }

  it('replaces the lens server-side, keeping the frame configuration', async () => {
    const db = cartDb();
    const svc = new CartService(db as never, lenses as never);
    await svc.updateItemLens('auth-1', 'line1', {
      visionId: single.id,
      coatingIds: [antiGlare.id],
    });
    const update = db.chains.find((c) => c.table === 'cart_items' && has(c, 'update'));
    expect(argOf(update!, 'update')).toEqual({
      lens_option: {
        frameColor: 'black',
        lens: {
          visionId: single.id,
          coatingIds: [antiGlare.id],
          prescriptionId: null,
          prescriptionLater: false,
        },
      },
    });
  });

  it('null takes the lenses off (frame as sold)', async () => {
    const db = cartDb();
    const svc = new CartService(db as never, lenses as never);
    await svc.updateItemLens('auth-1', 'line1', null);
    const update = db.chains.find((c) => c.table === 'cart_items' && has(c, 'update'));
    expect(argOf(update!, 'update')).toEqual({ lens_option: { frameColor: 'black' } });
  });

  it('refuses a retired option with 400 LENS_OPTION_UNAVAILABLE', async () => {
    const db = cartDb();
    const svc = new CartService(db as never, lenses as never);
    await expect(
      svc.updateItemLens('auth-1', 'line1', { visionId: retired.id }),
    ).rejects.toMatchObject({ response: { code: LENS_ERROR.OPTION_UNAVAILABLE } });
    expect(db.chains.some((c) => c.table === 'cart_items' && has(c, 'update'))).toBe(false);
  });

  it('merges into an identical line instead of duplicating it', async () => {
    const db = cartDb([{ id: 'line2', lens_option: { frameColor: 'black' } }]);
    db.client.rpc.mockResolvedValue({ data: [{ id: 'line2' }], error: null });
    const svc = new CartService(db as never, lenses as never);
    await svc.updateItemLens('auth-1', 'line1', null);
    expect(db.client.rpc).toHaveBeenCalledWith('increment_cart_item_qty', {
      item_id: 'line2',
      delta: 2,
    });
    expect(db.chains.some((c) => c.table === 'cart_items' && has(c, 'delete'))).toBe(true);
  });

  it("refuses another customer's line", async () => {
    const db = fakeDb((chain) => {
      if (chain.table === 'customers') return { data: { id: 'c1' }, error: null };
      if (chain.table === 'carts') return { data: { id: 'k1' }, error: null };
      return {
        data: { id: 'line9', cart_id: 'someone-else', product_id: 'p1', quantity: 1 },
        error: null,
      };
    });
    const svc = new CartService(db as never, lenses as never);
    await expect(svc.updateItemLens('auth-1', 'line9', null)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('DTO accepts null or a lens choice, and rejects a missing body', async () => {
    expect(await validate(plainToInstance(UpdateCartItemLensDto, { lens: null }))).toHaveLength(0);
    expect(
      await validate(plainToInstance(UpdateCartItemLensDto, { lens: { visionId: single.id } })),
    ).toHaveLength(0);
    expect((await validate(plainToInstance(UpdateCartItemLensDto, {}))).length).toBeGreaterThan(0);
    expect(
      (await validate(plainToInstance(UpdateCartItemLensDto, { lens: { visionId: 'nope' } })))
        .length,
    ).toBeGreaterThan(0);
  });
});

// ─── 4. Order thumbnails ─────────────────────────────────────────────────────

describe('resolveFirstImage (order list thumbnail)', () => {
  it("returns the first line's first image as the raw stored path", () => {
    expect(
      resolveFirstImage([
        { product: { images: ['/products/aviator/front.webp', '/products/aviator/angle.webp'] } },
        { product: { images: ['/products/round/front.webp'] } },
      ]),
    ).toBe('/products/aviator/front.webp');
  });

  it('lists each line with its frozen lens choice and lens price', () => {
    expect(
      summaryLines([
        {
          quantity: 2,
          lens_price_kes: '3500.00',
          lens_selection: {
            vision: { id: 'v1', code: 'single_vision', name: 'Single vision', price_kes: 2500 },
            coatings: [{ id: 'c1', code: 'anti_glare', name: 'Anti-glare', price_kes: 1000 }],
            requires_prescription: true,
            prescription_later: true,
            lens_price_kes: 3500,
          },
          product: { name: 'Aviator', images: [] },
        },
        { quantity: 1, lens_selection: null, product: [{ name: 'Round' }] },
      ]),
    ).toEqual([
      {
        name: 'Aviator',
        quantity: 2,
        lensPriceKes: 3500,
        lens: expect.objectContaining({
          vision: { id: 'v1', code: 'single_vision', name: 'Single vision', priceKes: 2500 },
          lensPriceKes: 3500,
          prescriptionLater: true,
        }),
      },
      { name: 'Round', quantity: 1, lens: null, lensPriceKes: 0 },
    ]);
  });

  it('handles the array form of an embedded relation and missing images', () => {
    expect(resolveFirstImage([{ product: [{ images: ['/seed/a.png'] }] }])).toBe('/seed/a.png');
    expect(resolveFirstImage([{ product: { images: [] } }])).toBeNull();
    expect(resolveFirstImage([{ product: null }])).toBeNull();
    expect(resolveFirstImage([])).toBeNull();
    expect(resolveFirstImage(null)).toBeNull();
  });
});
