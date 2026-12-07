import { ServiceUnavailableException } from '@nestjs/common';
import { isTransientDbConflict, retryOnTransientDbError } from '../../src/common/transient-retry';
import { StockCountsService } from '../../src/modules/inventory/stock-counts.service';
import type { AuthUser } from '../../src/auth/auth-user';

const deadlock = { message: 'deadlock detected', code: '40P01' };
const serialization = { message: 'could not serialize access', code: '40001' };
const noSleep = () => Promise.resolve();

describe('isTransientDbConflict', () => {
  it('is true only for deadlock and serialization failure', () => {
    expect(isTransientDbConflict(deadlock)).toBe(true);
    expect(isTransientDbConflict(serialization)).toBe(true);
    expect(isTransientDbConflict({ message: 'x', code: '40002' })).toBe(false);
    expect(isTransientDbConflict({ message: 'count_already_resolved', code: 'P0001' })).toBe(false);
    expect(isTransientDbConflict({ message: 'fetch failed', code: '' })).toBe(false);
    expect(isTransientDbConflict(null)).toBe(false);
  });
});

describe('retryOnTransientDbError', () => {
  it('retries a deadlock and returns the first clean result', async () => {
    const op = jest
      .fn()
      .mockResolvedValueOnce({ data: null, error: deadlock })
      .mockResolvedValueOnce({ data: 'ok', error: null });
    const res = await retryOnTransientDbError(op, { sleep: noSleep });
    expect(res).toEqual({ data: 'ok', error: null });
    expect(op).toHaveBeenCalledTimes(2);
  });

  it('gives up after the attempt budget and returns the last error', async () => {
    const op = jest.fn().mockResolvedValue({ data: null, error: deadlock });
    const res = await retryOnTransientDbError(op, { attempts: 3, sleep: noSleep });
    expect(res.error).toEqual(deadlock);
    expect(op).toHaveBeenCalledTimes(3);
  });

  it('does not retry a database verdict', async () => {
    const verdict = { message: 'count_already_resolved', code: 'P0001' };
    const op = jest.fn().mockResolvedValue({ data: null, error: verdict });
    const res = await retryOnTransientDbError(op, { sleep: noSleep });
    expect(res.error).toEqual(verdict);
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('backs off between attempts with a growing, bounded delay', async () => {
    const delays: number[] = [];
    const op = jest.fn().mockResolvedValue({ data: null, error: deadlock });
    await retryOnTransientDbError(op, {
      attempts: 4,
      baseDelayMs: 50,
      sleep: (ms: number) => {
        delays.push(ms);
        return Promise.resolve();
      },
      random: () => 0,
    });
    expect(delays).toEqual([50, 100, 200]);
  });
});

/** The CI failure: `accept_stock_count` lost a deadlock and the API answered 500. */
describe('StockCountsService.accept on a deadlock', () => {
  const actor = { id: 'u1', role: 'inventory_manager', branchId: null } as unknown as AuthUser;
  const count = {
    id: 'c1',
    branch_id: 'b1',
    status: 'in_progress',
    started_at: '',
    completed_at: null,
  };

  function build(rpcResults: Array<{ error: unknown }>) {
    const rpc = jest.fn();
    for (const r of rpcResults) rpc.mockResolvedValueOnce({ data: null, ...r });
    const db = { rpc };
    const service = new StockCountsService(
      { client: db } as never,
      { record: jest.fn().mockResolvedValue(undefined) } as never,
    );
    const view = { ...count, items: [] };
    jest.spyOn(service as never, 'loadInProgress' as never).mockResolvedValue(count as never);
    jest.spyOn(service as never, 'unresolvedScans' as never).mockResolvedValue([] as never);
    jest.spyOn(service, 'findById').mockResolvedValue(view as never);
    (service as unknown as { sleep: (ms: number) => Promise<void> }).sleep = noSleep;
    return { service, rpc };
  }

  it('retries the RPC and succeeds when the deadlock clears', async () => {
    const { service, rpc } = build([{ error: deadlock }, { error: null }]);
    await expect(service.accept('c1', actor)).resolves.toMatchObject({ id: 'c1' });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('answers 503, not 500, when every attempt deadlocks', async () => {
    const { service, rpc } = build([{ error: deadlock }, { error: deadlock }, { error: deadlock }]);
    await expect(service.accept('c1', actor)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(rpc).toHaveBeenCalledTimes(3);
  });
});
