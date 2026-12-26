import { ConflictException, Logger } from '@nestjs/common';
import type { AuthUser } from '../../src/auth/auth-user';
import { HealthController } from '../../src/health/health.controller';
import { PaymentsService } from '../../src/modules/payments/payments.service';

/**
 * Resolving a payments-attention item as `refunded_manually` used to write the
 * resolution row and then, in a second call, set the order to `refunded`. A
 * failure between the two hid the item as resolved while the order still
 * counted as revenue. 0096's `resolve_payment_attention` does both in one
 * transaction.
 */
const actor = { id: 'admin-1', role: 'super_admin' } as unknown as AuthUser;
const ORDER = '11111111-1111-4111-8111-111111111111';
const resolvedRow = {
  id: 'res-1',
  order_id: ORDER,
  transaction_id: null,
  outcome: 'refunded_manually',
  resolved_at: '2026-12-08T10:00:00.000Z',
};

function build(rpcResult: { data: unknown; error: unknown }) {
  const tablesWritten: string[] = [];
  const from = (table: string) => {
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'insert', 'update']) {
      b[m] = () => {
        if (m === 'insert' || m === 'update') tablesWritten.push(`${m}:${table}`);
        return b;
      };
    }
    b.maybeSingle = () =>
      Promise.resolve({
        data: { id: ORDER, status: 'cancelled', payment_status: 'paid' },
        error: null,
      });
    b.single = () => Promise.resolve({ data: resolvedRow, error: null });
    return b;
  };
  const rpc = jest.fn().mockResolvedValue(rpcResult);
  const auditLog = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new PaymentsService(
    { client: { from, rpc } } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    auditLog as never,
    { get: () => undefined } as never,
    {} as never,
  );
  jest.spyOn(service, 'adminPaymentsNeedingAttention').mockResolvedValue({
    paidAndCancelled: [{ orderId: ORDER }],
    latePayments: [],
    reversed: [],
  } as never);
  return { service, rpc, tablesWritten, auditLog };
}

beforeEach(() => {
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('adminResolveAttention (0096, atomic)', () => {
  it('records the resolution and the refund status in one RPC', async () => {
    const { service, rpc, tablesWritten, auditLog } = build({ data: resolvedRow, error: null });
    const res = await service.adminResolveAttention(
      { orderId: ORDER, outcome: 'refunded_manually', note: '  Reversed via M-Pesa  ' },
      actor,
    );
    expect(rpc).toHaveBeenCalledWith('resolve_payment_attention', {
      p_order_id: ORDER,
      p_transaction_id: null,
      p_provider: null,
      p_outcome: 'refunded_manually',
      p_note: 'Reversed via M-Pesa',
      p_actor_id: 'admin-1',
    });
    // No separate writes that could half-succeed.
    expect(tablesWritten).toEqual([]);
    expect(res).toEqual({
      id: 'res-1',
      orderId: ORDER,
      transactionId: null,
      outcome: 'refunded_manually',
      resolvedAt: '2026-12-08T10:00:00.000Z',
    });
    expect(auditLog.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'payments.attention_resolve',
        after: { outcome: 'refunded_manually', payment_status: 'refunded' },
      }),
    );
  });

  it('answers 409 ALREADY_RESOLVED on a duplicate, as before', async () => {
    const { service } = build({
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint' },
    });
    const err = await service
      .adminResolveAttention({ orderId: ORDER, outcome: 'no_action', note: 'Kept, policy' }, actor)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect((err as ConflictException).getResponse()).toMatchObject({ code: 'ALREADY_RESOLVED' });
  });

  it('surfaces any other RPC failure instead of reporting success', async () => {
    const { service, auditLog } = build({
      data: null,
      error: { code: '08006', message: 'connection failure' },
    });
    await expect(
      service.adminResolveAttention(
        { orderId: ORDER, outcome: 'refunded_manually', note: 'Reversed' },
        actor,
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(auditLog.record).not.toHaveBeenCalled();
  });
});

describe('HealthController.ready probes resolve_payment_attention (0096)', () => {
  function healthDb(rpcError: unknown) {
    const from = () => {
      const b: Record<string, unknown> = {};
      for (const m of ['select', 'limit', 'abortSignal']) b[m] = () => b;
      b.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null });
      return b;
    };
    const rpcBuilder = {
      abortSignal: () => Promise.resolve({ data: null, error: rpcError }),
    };
    const rpc = jest.fn().mockReturnValue(rpcBuilder);
    return { client: { from, rpc }, rpc };
  }

  it('reports 0096 missing when PostgREST does not know the function', async () => {
    const db = healthDb({ code: 'PGRST202', message: 'Could not find the function' });
    const res = await new HealthController(db as never).ready();
    // Every function probe fails in this fake, so 0107's and 0110's are listed too.
    expect(res.missingMigrations).toEqual(['0096', '0107', '0110']);
    expect(db.rpc).toHaveBeenCalledWith('resolve_payment_attention', expect.any(Object));
  });

  it('is ok when the probe call succeeds', async () => {
    const res = await new HealthController(healthDb(null) as never).ready();
    expect(res.missingMigrations).toEqual([]);
  });
});
