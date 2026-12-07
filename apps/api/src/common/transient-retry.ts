import type { SupabaseErrorLike } from './supabase-error';

/**
 * Deadlock (`40P01`) and serialization failure (`40001`): Postgres aborted the
 * transaction because of what other transactions were doing. The documented
 * remedy is to run it again, and an RPC is one transaction, so re-calling it is
 * safe — the aborted attempt left nothing behind.
 */
const TRANSIENT_SQLSTATES = new Set(['40P01', '40001']);

export function isTransientDbConflict(error: SupabaseErrorLike | null | undefined): boolean {
  return !!error && TRANSIENT_SQLSTATES.has(error.code ?? '');
}

export interface TransientRetryOptions {
  /** Total attempts, the first included. Default 3. */
  attempts?: number;
  /** Delay before the first retry; doubles each time. Default 50 ms. */
  baseDelayMs?: number;
  /** Injected for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected for tests; adds up to `baseDelayMs` of jitter so two losers do not collide again in step. */
  random?: () => number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs a supabase-js call (`() => db.rpc(...)`) and re-runs it, a bounded
 * number of times with a short exponential back-off, while it fails with a
 * deadlock or serialization failure. Any other result — success or a real
 * database verdict — is returned at once. After the last attempt the last
 * result is returned as is, so the caller's normal error handling applies
 * (`toHttpException` maps both codes to 503).
 */
export async function retryOnTransientDbError<T extends { error: SupabaseErrorLike | null }>(
  op: () => PromiseLike<T>,
  options: TransientRetryOptions = {},
): Promise<T> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const base = options.baseDelayMs ?? 50;
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;

  let result = await op();
  for (let attempt = 1; attempt < attempts && isTransientDbConflict(result.error); attempt++) {
    await sleep(base * 2 ** (attempt - 1) + Math.floor(random() * base));
    result = await op();
  }
  return result;
}
