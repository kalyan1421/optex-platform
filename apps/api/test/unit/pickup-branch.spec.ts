import { BadRequestException, Logger } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DEFAULT_DELIVERY_SETTINGS } from '../../src/modules/lenses/lens-pricing';
import { CheckoutDto } from '../../src/modules/orders/dto/checkout.dto';
import { OrdersService, PICKUP_BRANCH_UNAVAILABLE } from '../../src/modules/orders/orders.service';

/**
 * Branch pickup names its branch: `pickupBranchId` on `POST /checkout` is
 * checked against active branches before `place_order` runs, and stored in the
 * order's `shipping` jsonb beside the free-text collection address. A client
 * that sends no id (older app or storefront) is still accepted, and logged.
 *
 * The database is a recording fake: every builder call is captured, and each
 * awaited chain is answered by table.
 */
type Call = [string, unknown[]];
type Chain = { table: string; calls: Call[] };

const BRANCH_ID = '00000000-0000-4000-8000-000000000b01';

function fakeDb(branchRow: unknown) {
  const chains: Chain[] = [];
  const respond = (chain: Chain): unknown => {
    switch (chain.table) {
      case 'customers':
        return {
          data: { id: 'cust-1', email: null, full_name: 'Wanjiru', phone: null },
          error: null,
        };
      case 'orders':
        return { data: null, count: 0, error: null };
      case 'branches':
        return { data: branchRow, error: null };
      default:
        return { data: null, error: null };
    }
  };
  const from = (table: string) => {
    const chain: Chain = { table, calls: [] };
    chains.push(chain);
    const builder: Record<string | symbol, unknown> = new Proxy(
      {},
      {
        get(_target, prop) {
          if (prop === 'then') {
            return (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
              Promise.resolve()
                .then(() => respond(chain))
                .then(resolve, reject);
          }
          return (...args: unknown[]) => {
            chain.calls.push([String(prop), args]);
            return builder;
          };
        },
      },
    );
    return builder;
  };
  // place_order refuses (an empty cart), so checkout stops right after the
  // call and the test can read exactly what it was sent.
  const rpc = jest.fn(async () => ({
    data: null,
    error: { code: 'P0001', message: 'Your cart is empty.' },
  }));
  return { client: { from, rpc }, chains };
}

function service(branchRow: unknown) {
  const db = fakeDb(branchRow);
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
    {} as never,
  );
  return { db, orders };
}

const pickup = (extra: Record<string, unknown> = {}) =>
  ({
    paymentMethod: 'mpesa',
    deliveryOption: 'pickup',
    shippingAddress: {
      name: 'Wanjiru Kamau',
      phone: '0712345678',
      address: 'Collect at Optex Westlands — Sarit Centre',
      city: 'Westlands',
      county: 'Westlands',
    },
    ...extra,
  }) as never;

const shippingSent = (db: ReturnType<typeof fakeDb>) =>
  (db.client.rpc.mock.calls[0] as unknown as [string, { p_shipping: Record<string, unknown> }])[1]
    .p_shipping;

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('CheckoutDto.pickupBranchId', () => {
  const errorsFor = async (body: Record<string, unknown>) =>
    (
      await validate(
        plainToInstance(CheckoutDto, {
          paymentMethod: 'mpesa',
          shippingAddress: {
            name: 'Wanjiru Kamau',
            phone: '0712345678',
            address: 'Collect at Optex Westlands',
            city: 'Westlands',
            county: 'Westlands',
          },
          ...body,
        }),
      )
    ).map((e) => e.property);

  it('is optional, so older clients keep working', async () => {
    expect(await errorsFor({ deliveryOption: 'pickup' })).toEqual([]);
  });

  it('accepts a uuid', async () => {
    expect(await errorsFor({ deliveryOption: 'pickup', pickupBranchId: BRANCH_ID })).toEqual([]);
  });

  it('refuses anything that is not a uuid', async () => {
    expect(await errorsFor({ deliveryOption: 'pickup', pickupBranchId: 'westlands' })).toEqual([
      'pickupBranchId',
    ]);
  });
});

describe('OrdersService.checkout — pickup branch', () => {
  it('stores the branch id and name beside the collection address', async () => {
    const { db, orders } = service({ id: BRANCH_ID, name: 'Westlands', is_active: true });
    await expect(orders.checkout('auth-1', pickup({ pickupBranchId: BRANCH_ID }))).rejects.toThrow(
      'Your cart is empty.',
    );
    const branchLookup = db.chains.find((c) => c.table === 'branches');
    expect(branchLookup?.calls).toContainEqual(['eq', ['id', BRANCH_ID]]);
    expect(shippingSent(db)).toMatchObject({
      deliveryOption: 'pickup',
      address: 'Collect at Optex Westlands — Sarit Centre',
      pickupBranchId: BRANCH_ID,
      pickupBranchName: 'Westlands',
    });
  });

  it('refuses an unknown branch before place_order', async () => {
    const { db, orders } = service(null);
    const attempt = orders.checkout('auth-1', pickup({ pickupBranchId: BRANCH_ID }));
    await expect(attempt).rejects.toBeInstanceOf(BadRequestException);
    await expect(attempt).rejects.toMatchObject({
      response: { code: PICKUP_BRANCH_UNAVAILABLE },
    });
    expect(db.client.rpc).not.toHaveBeenCalled();
  });

  it('refuses a branch that is not active', async () => {
    const { db, orders } = service({ id: BRANCH_ID, name: 'Old Town', is_active: false });
    await expect(
      orders.checkout('auth-1', pickup({ pickupBranchId: BRANCH_ID })),
    ).rejects.toMatchObject({ response: { code: PICKUP_BRANCH_UNAVAILABLE } });
    expect(db.client.rpc).not.toHaveBeenCalled();
  });

  it('accepts a pickup with no branch id as before, and logs it', async () => {
    const { db, orders } = service(null);
    await expect(orders.checkout('auth-1', pickup())).rejects.toThrow('Your cart is empty.');
    expect(db.chains.some((c) => c.table === 'branches')).toBe(false);
    expect(shippingSent(db)).not.toHaveProperty('pickupBranchId');
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      expect.stringContaining('without pickupBranchId'),
    );
  });

  it('ignores a branch id on a home delivery', async () => {
    const { db, orders } = service(null);
    await expect(
      orders.checkout('auth-1', pickup({ deliveryOption: 'delivery', pickupBranchId: BRANCH_ID })),
    ).rejects.toThrow('Your cart is empty.');
    expect(db.chains.some((c) => c.table === 'branches')).toBe(false);
    expect(shippingSent(db)).not.toHaveProperty('pickupBranchId');
  });
});
