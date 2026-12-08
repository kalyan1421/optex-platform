/**
 * SPEC-12 A: pure helpers over `order_status_history` rows (migration 0098).
 * Kept free of Nest/Supabase so the unit suite can pin them down.
 */

export type StatusActorType = 'customer' | 'staff' | 'system';

/** A row as selected from `order_status_history`. */
export interface StatusHistoryRow {
  id: string;
  from_status: string | null;
  to_status: string;
  changed_at: string;
  actor_type: StatusActorType;
  actor_id: string | null;
  note: string | null;
}

/** Customer-facing entry: what happened and when, nothing about who. */
export interface StatusHistoryEntry {
  status: string;
  at: string;
}

/** Oldest first, by `changed_at` then id (ties are possible within one statement). */
export function sortHistory<T extends Pick<StatusHistoryRow, 'changed_at' | 'id'>>(
  rows: readonly T[],
): T[] {
  return [...rows].sort((a, b) => {
    const diff = Date.parse(a.changed_at) - Date.parse(b.changed_at);
    if (diff !== 0) return diff;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** `[{status, at}]`, oldest first — the shape `GET /orders/:id/tracking` returns. */
export function toCustomerHistory(rows: readonly StatusHistoryRow[]): StatusHistoryEntry[] {
  return sortHistory(rows).map((r) => ({ status: r.to_status, at: r.changed_at }));
}

/**
 * When the order first entered each status. The first entry wins: a stage's
 * date is when it was reached, and history never moves backwards through the
 * admin workflow anyway. A status the order skipped (e.g. pending_payment →
 * processing) has no entry, so its stage shows no date rather than a made-up one.
 */
export function firstReachedAt(rows: readonly StatusHistoryRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of sortHistory(rows)) {
    if (!(r.to_status in out)) out[r.to_status] = r.changed_at;
  }
  return out;
}
