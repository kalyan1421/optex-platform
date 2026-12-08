import {
  firstReachedAt,
  sortHistory,
  toCustomerHistory,
  type StatusHistoryRow,
} from '../../src/modules/orders/status-history';

/** SPEC-12 A: pure helpers over `order_status_history` rows (migration 0098). */
describe('order status history helpers', () => {
  const row = (
    id: string,
    to: string,
    at: string,
    from: string | null = null,
  ): StatusHistoryRow => ({
    id,
    from_status: from,
    to_status: to,
    changed_at: at,
    actor_type: 'system',
    actor_id: null,
    note: null,
  });

  const rows = [
    row('c', 'dispatched', '2026-12-10T11:00:00Z', 'processing'),
    row('a', 'pending_payment', '2026-12-09T06:00:00Z'),
    row('b', 'processing', '2026-12-09T08:00:00Z', 'pending_payment'),
  ];

  it('sorts oldest first, breaking ties by id', () => {
    const tied = [
      row('z', 'received', '2026-12-09T06:00:00Z'),
      row('y', 'processing', '2026-12-09T06:00:00Z'),
    ];
    expect(sortHistory(tied).map((r) => r.id)).toEqual(['y', 'z']);
    expect(sortHistory(rows).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('maps to the customer shape with status and time only', () => {
    expect(toCustomerHistory(rows)).toEqual([
      { status: 'pending_payment', at: '2026-12-09T06:00:00Z' },
      { status: 'processing', at: '2026-12-09T08:00:00Z' },
      { status: 'dispatched', at: '2026-12-10T11:00:00Z' },
    ]);
  });

  it('gives each status the first time it was reached, and none for a skipped one', () => {
    const reached = firstReachedAt([
      ...rows,
      row('d', 'processing', '2026-12-11T00:00:00Z', 'dispatched'),
    ]);
    expect(reached.processing).toBe('2026-12-09T08:00:00Z');
    expect(reached.dispatched).toBe('2026-12-10T11:00:00Z');
    // pending_payment → processing skipped `received`: no invented date.
    expect(reached.received).toBeUndefined();
  });

  it('handles an empty history', () => {
    expect(toCustomerHistory([])).toEqual([]);
    expect(firstReachedAt([])).toEqual({});
  });
});
