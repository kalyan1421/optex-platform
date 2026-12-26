'use client';

import { api } from '@/lib/api';

const RECENT_MS = 15 * 60_000;

/**
 * What became of an order whose answer was lost (time-out, dropped connection,
 * 5xx). `place_order` empties the cart in the same transaction that creates the
 * order, so the cart tells: still full means no order was made.
 *
 * @param {{ settleMs?: number }} [opts] The request may still be running when
 *   its answer is given up on: a cart that is still full is read again after
 *   this long.
 * @returns {Promise<{ outcome: 'placed', order: object } | { outcome: 'not_placed' | 'unknown' }>}
 */
export async function findLostOrder({ settleMs = 0 } = {}) {
  try {
    let cart = await api.cart.get();
    if (cart.items.length > 0 && settleMs > 0) {
      await new Promise((done) => setTimeout(done, settleMs));
      cart = await api.cart.get();
    }
    if (cart.items.length > 0) return { outcome: 'not_placed' };

    const { data } = await api.orders.list({ page: 1, pageSize: 1 });
    const newest = data?.[0];
    const recent = newest && Date.now() - Date.parse(newest.createdAt) < RECENT_MS;
    if (!recent || newest.status === 'cancelled') return { outcome: 'unknown' };
    const order = await api.orders.get(newest.id).catch(() => newest);
    return { outcome: 'placed', order };
  } catch (err) {
    console.error('Could not check for a lost order:', err);
    return { outcome: 'unknown' };
  }
}
