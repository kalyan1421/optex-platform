import type { SupabaseErrorLike } from './supabase-error';

/**
 * The most rows PostgREST returns for one request on hosted Supabase
 * (`max_rows`, RPC results included). Rows past it are dropped without an
 * error. `docker-compose.yml` sets the same cap locally.
 */
export const POSTGREST_MAX_ROWS = 1000;

/**
 * Reads every row of a list a page at a time, for lists that can pass the
 * row cap and whose callers want all of it (an admin queue the panel filters
 * itself, say).
 *
 * `page(from, to)` must build a fresh query that ends in `.range(from, to)`
 * and is ordered on a unique last key (usually `id`): offset pages over tied
 * rows come back in no fixed order and repeat or skip rows.
 *
 * Stops at the first error and returns it with the rows read so far, so the
 * caller keeps its own error handling.
 */
export async function readAllPages<T, E extends SupabaseErrorLike = SupabaseErrorLike>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: E | null }>,
): Promise<{ data: T[]; error: E | null }> {
  const rows: T[] = [];
  for (let from = 0; ; from += POSTGREST_MAX_ROWS) {
    const { data, error } = await page(from, from + POSTGREST_MAX_ROWS - 1);
    if (error) return { data: rows, error };
    const got = data ?? [];
    rows.push(...got);
    if (got.length < POSTGREST_MAX_ROWS) return { data: rows, error: null };
  }
}
