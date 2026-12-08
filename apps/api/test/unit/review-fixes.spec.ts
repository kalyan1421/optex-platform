import { DEFAULT_DELIVERY_SETTINGS } from '../../src/modules/lenses/lens-pricing';
import { Logger } from '@nestjs/common';
import { sanitizeSearchTerm } from '../../src/common/search-term';
import { isUnknownColumnError } from '../../src/common/supabase-error';
import { HealthController } from '../../src/health/health.controller';
import { AccountService, isStaffRole } from '../../src/modules/account/account.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';

/**
 * Unit coverage for the fixes from the independent review of b7debde.
 * The database is a recording fake: every `from()` starts a chain of
 * `[method, args]` calls, and awaiting it asks `respond` for the result.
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
      'eq',
      'neq',
      'in',
      'or',
      'gt',
      'lt',
      'order',
      'limit',
      'range',
      'abortSignal',
    ]) {
      b[m] = (...args: unknown[]) => {
        chain.calls.push([m, args]);
        return b;
      };
    }
    b.maybeSingle = () => {
      chain.calls.push(['maybeSingle', []]);
      return b;
    };
    b.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve()
        .then(() => respond(chain))
        .then(resolve, reject);
    return b;
  };
  return { client: { from, rpc: jest.fn() }, chains };
}

const has = (chain: Chain, m: string, ...args: unknown[]) =>
  chain.calls.some(([cm, ca]) => cm === m && JSON.stringify(ca) === JSON.stringify(args));
const patchOf = (chain: Chain) =>
  chain.calls.find(([m]) => m === 'update')?.[1][0] as Record<string, unknown> | undefined;

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

// ─── #1 / #4 creditOrder ─────────────────────────────────────────────────────

describe('PaymentsService.creditOrder (review #1, #4)', () => {
  const orderRow = { id: 'o1', order_number: 'OPX-1', customer_id: null, total_kes: 100 };

  function service(respond: (chain: Chain) => unknown) {
    const db = fakeDb(respond);
    const svc = new PaymentsService(
      db as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { get: () => undefined } as never,
      {} as never,
    );
    const credit = (ref = 'RCPT1') =>
      (
        svc as unknown as { creditOrder: (o: string, p: string, r: string) => Promise<void> }
      ).creditOrder('o1', 'mpesa', ref);
    return { db, credit };
  }

  const updates = (db: { chains: Chain[] }) =>
    db.chains.filter((c) => c.calls.some(([m]) => m === 'update'));

  it('moves a pending_payment order to processing', async () => {
    const { db, credit } = service(() => ({ data: [orderRow], error: null }));
    await credit();
    const [first] = updates(db);
    expect(updates(db)).toHaveLength(1);
    expect(has(first, 'eq', 'status', 'pending_payment')).toBe(true);
    expect(patchOf(first)).toMatchObject({ payment_status: 'paid', status: 'processing' });
  });

  it('credits an order staff already advanced, without touching its status', async () => {
    let n = 0;
    const { db, credit } = service((chain) => {
      if (!chain.calls.some(([m]) => m === 'update')) return { data: null, error: null };
      n += 1;
      return { data: n === 1 ? [] : [orderRow], error: null };
    });
    await credit();
    const [, second] = updates(db);
    expect(second).toBeDefined();
    expect(patchOf(second)).toMatchObject({ payment_status: 'paid', payment_reference: 'RCPT1' });
    expect(patchOf(second)).not.toHaveProperty('status');
    expect(has(second, 'neq', 'status', 'cancelled')).toBe(true);
    expect(has(second, 'in', 'payment_status', ['pending', 'failed'])).toBe(true);
  });

  it('never credits a cancelled order (both guarded updates match nothing)', async () => {
    const { db, credit } = service((chain) =>
      chain.calls.some(([m]) => m === 'update')
        ? { data: [], error: null }
        : { data: { status: 'cancelled', payment_status: 'pending' }, error: null },
    );
    await credit();
    expect(updates(db)).toHaveLength(2);
    expect(Logger.prototype.error).toHaveBeenCalledWith(expect.stringContaining('LATE PAYMENT'));
  });

  it('retries without payment_reference when migration 0051 is missing', async () => {
    const { db, credit } = service((chain) => {
      const patch = patchOf(chain);
      if (patch && 'payment_reference' in patch) {
        return { data: null, error: { code: 'PGRST204', message: 'no column' } };
      }
      return { data: [orderRow], error: null };
    });
    await credit();
    const [first, retry] = updates(db);
    expect(patchOf(first)).toHaveProperty('payment_reference');
    expect(patchOf(retry)).not.toHaveProperty('payment_reference');
    expect(patchOf(retry)).toMatchObject({ payment_status: 'paid', status: 'processing' });
    expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('0051'));
  });
});

describe('isUnknownColumnError', () => {
  it('recognises PostgREST and Postgres unknown-column codes only', () => {
    expect(isUnknownColumnError({ code: 'PGRST204', message: '' })).toBe(true);
    expect(isUnknownColumnError({ code: '42703', message: '' })).toBe(true);
    expect(isUnknownColumnError({ code: '23505', message: '' })).toBe(false);
    expect(isUnknownColumnError(null)).toBe(false);
  });
});

// ─── #12 attention resolve ───────────────────────────────────────────────────

describe('PaymentsService.adminResolveAttention (review #12)', () => {
  it('answers 404 NOT_IN_ATTENTION for an item not on the list, writing nothing', async () => {
    const db = fakeDb(() => ({ data: [], error: null }));
    const svc = new PaymentsService(
      db as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { record: jest.fn() } as never,
      { get: () => undefined } as never,
      {} as never,
    );
    await expect(
      svc.adminResolveAttention(
        { orderId: 'some-live-order', outcome: 'refunded_manually', note: 'x' } as never,
        { id: 'admin' } as never,
      ),
    ).rejects.toMatchObject({
      status: 404,
      response: expect.objectContaining({ code: 'NOT_IN_ATTENTION' }),
    });
    expect(db.chains.some((c) => c.calls.some(([m]) => m === 'update' || m === 'insert'))).toBe(
      false,
    );
  });
});

// ─── #2 / #6 orders ──────────────────────────────────────────────────────────

describe('OrdersService (review #2, #6)', () => {
  function service(respond: (chain: Chain) => unknown) {
    const db = fakeDb(respond);
    const svc = new OrdersService(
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
    return { db, svc };
  }

  it('adminUpdateStatus answers 409 ORDER_STATE_CHANGED when the order moved underneath', async () => {
    const { db, svc } = service(() => ({
      data: { id: 'o1', status: 'pending_payment', notes: null, customer_id: 'c1' },
      error: null,
    }));
    // SPEC-12 A: the conditional write is `admin_set_order_status` (0098);
    // false means the expiry cron cancelled it meanwhile.
    db.client.rpc.mockResolvedValue({ data: false, error: null });
    await expect(
      svc.adminUpdateStatus('o1', { status: 'received' } as never, { id: 'staff' } as never),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'ORDER_STATE_CHANGED' }),
    });
    expect(db.client.rpc).toHaveBeenCalledWith(
      'admin_set_order_status',
      expect.objectContaining({
        p_order_id: 'o1',
        p_expected: 'pending_payment',
        p_next: 'received',
        p_actor_id: 'staff',
      }),
    );
  });

  it('adminUpdateStatus falls back to the conditional update before migration 0098', async () => {
    const { db, svc } = service((chain) =>
      chain.calls.some(([m]) => m === 'update')
        ? { data: [], error: null } // the expiry cron cancelled it meanwhile
        : {
            data: { id: 'o1', status: 'pending_payment', notes: null, customer_id: 'c1' },
            error: null,
          },
    );
    db.client.rpc.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function' },
    });
    await expect(
      svc.adminUpdateStatus('o1', { status: 'received' } as never, { id: 'staff' } as never),
    ).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'ORDER_STATE_CHANGED' }),
    });
    const update = db.chains.find((c) => c.calls.some(([m]) => m === 'update'))!;
    expect(has(update, 'eq', 'status', 'pending_payment')).toBe(true);
  });

  it('markCodCollected never marks a cancelled order paid', async () => {
    const { db, svc } = service((chain) =>
      chain.calls.some(([m]) => m === 'update')
        ? { data: [], error: null }
        : {
            data: {
              id: 'o1',
              order_number: 'OPX-1',
              status: 'delivered',
              payment_status: 'pending',
              payment_method: 'cod',
              notes: null,
              branch_id: null,
            },
            error: null,
          },
    );
    await expect(svc.markCodCollected('o1', undefined, { id: 's' } as never)).rejects.toMatchObject(
      { status: 409 },
    );
    const update = db.chains.find((c) => c.calls.some(([m]) => m === 'update'))!;
    expect(has(update, 'neq', 'status', 'cancelled')).toBe(true);
  });

  it('refuses a COD checkout at the open-COD-order ceiling', async () => {
    const { db, svc } = service(() => ({ count: 3, error: null }));
    const assert = (
      svc as unknown as { assertOpenCodOrderCapacity: (c: string) => Promise<void> }
    ).assertOpenCodOrderCapacity.bind(svc);
    await expect(assert('c1')).rejects.toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'TOO_MANY_OPEN_COD_ORDERS' }),
    });
    const q = db.chains[0];
    expect(has(q, 'eq', 'payment_method', 'cod')).toBe(true);
    expect(has(q, 'eq', 'payment_status', 'pending')).toBe(true);
    expect(has(q, 'in', 'status', ['received', 'processing', 'dispatched'])).toBe(true);
  });

  it('allows a COD checkout below the ceiling', async () => {
    const { svc } = service(() => ({ count: 2, error: null }));
    const assert = (
      svc as unknown as { assertOpenCodOrderCapacity: (c: string) => Promise<void> }
    ).assertOpenCodOrderCapacity.bind(svc);
    await expect(assert('c1')).resolves.toBeUndefined();
  });
});

// ─── #9 staff self-deletion ──────────────────────────────────────────────────

describe('AccountService.deleteAccount (review #9)', () => {
  it('refuses staff accounts with 403 STAFF_ACCOUNT before touching the database', async () => {
    const db = fakeDb(() => ({ data: null, error: null }));
    const svc = new AccountService(db as never, { record: jest.fn() } as never);
    await expect(svc.deleteAccount({ id: 'u1', role: 'accountant' })).rejects.toMatchObject({
      status: 403,
      response: expect.objectContaining({ code: 'STAFF_ACCOUNT' }),
    });
    expect(db.chains).toHaveLength(0);
  });

  it('classifies roles', () => {
    expect(isStaffRole('super_admin')).toBe(true);
    expect(isStaffRole('branch_staff')).toBe(true);
    expect(isStaffRole('customer')).toBe(false);
    expect(isStaffRole(undefined)).toBe(false);
    expect(isStaffRole('')).toBe(false);
  });
});

// ─── #11 search terms ────────────────────────────────────────────────────────

describe('sanitizeSearchTerm (review #11)', () => {
  it('keeps the characters of emails and phone numbers', () => {
    expect(sanitizeSearchTerm('jane.doe+eyes@example.co.ke')).toBe('jane.doe+eyes@example.co.ke');
    expect(sanitizeSearchTerm('first_last@x.com')).toBe('first_last@x.com');
    expect(sanitizeSearchTerm('+254-712-345-678')).toBe('+254-712-345-678');
  });

  it('still drops every character that could end the value or widen the match', () => {
    const out = sanitizeSearchTerm('a@b.com),status.eq.paid,(x*%"\'`\\:');
    expect(out).not.toMatch(/[,()*%"'`\\:]/);
    expect(out).toBe('a@b.com status.eq.paid x');
  });
});

// ─── #4 readiness reports missing migrations ─────────────────────────────────

describe('HealthController.ready (review #4)', () => {
  it('reports a missing column as a missing migration but stays ready', async () => {
    const db = fakeDb((chain) =>
      has(chain, 'select', 'payment_reference', { head: true })
        ? { data: null, error: { code: 'PGRST204', message: 'no column' } }
        : { data: null, error: null },
    );
    const res = await new HealthController(db as never).ready();
    expect(res.checks).toEqual({ database: 'ok', schema: 'missing_migrations' });
    expect(res.missingMigrations).toEqual(['0051']);
  });

  it('reports ok when every probe passes', async () => {
    const db = fakeDb(() => ({ data: null, error: null }));
    const res = await new HealthController(db as never).ready();
    expect(res.checks.schema).toBe('ok');
    expect(res.missingMigrations).toEqual([]);
  });
});
