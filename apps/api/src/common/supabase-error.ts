import { BadRequestException, HttpException, ServiceUnavailableException } from '@nestjs/common';

/**
 * Turning a supabase-js `error` into the right HTTP status.
 *
 * Services used to answer every PostgREST/Storage error with
 * `new BadRequestException(error.message)`. That is right when the database
 * rejected the request (bad uuid, constraint violation) and wrong when the
 * database could not be reached at all: with the Docker stack stopped or the
 * hosted project paused, supabase-js reports `TypeError: fetch failed` and the
 * API answered `400` — telling clients not to retry and keeping the outage off
 * every dashboard that counts 5xx. `apps/web/lib/api-server.js`'s
 * `readForStaticPage` deliberately skips its retry on a 4xx, so a storefront
 * build during an outage gave up immediately.
 */

/**
 * What the services read off a supabase-js error. Covers the shapes they wrap:
 *   - PostgREST's plain `{ message, details, hint, code }` object;
 *   - storage-js `upload()`'s error, which in 2.7 is the storage API's own JSON
 *     body passed through — `{ statusCode: '413', error, message }`, newer
 *     storage servers adding a `code` such as `NoSuchBucket` — despite being
 *     typed as `StorageError`;
 *   - storage-js's `StorageError` subclasses, which its other methods return
 *     (`name`, plus `status` on a `StorageApiError`).
 */
export interface SupabaseErrorLike {
  message: string;
  code?: string | null;
  name?: string;
  status?: number | string;
  statusCode?: number | string;
}

/**
 * A Postgres error code: five characters, the first two the class. Postgres's
 * classes are a digit followed by a character, or `F0` `HV` `P0` `XX`. Matching
 * the class rather than any five characters matters: a five-letter errno such as
 * `EPIPE` would otherwise read as a SQLSTATE and come back as a 400.
 */
const SQLSTATE = /^(?:[0-9][0-9A-Z]|F0|HV|P0|XX)[0-9A-Z]{3}$/;

/** PostgREST's own codes, e.g. `PGRST116`, `PGRST202`, `PGRSTX00`. */
const POSTGREST_CODE = /^PGRST[0-9A-Z]{3}$/;

/**
 * PostgREST's connection group: `PGRST000` could not connect to the database,
 * `PGRST001` database client error, `PGRST002` could not load the schema cache,
 * `PGRST003` timed out waiting for a pool connection.
 */
const POSTGREST_CONNECTION_CODE = /^PGRST00[0-3]$/;

/**
 * SQLSTATE classes that describe the database's condition, not the request's:
 * `08` connection exception, `53` insufficient resources (`53300`
 * too_many_connections), `57` operator intervention (`57014` statement
 * timeout, `57P01` admin shutdown, `57P03` cannot connect now) and `58` system
 * / I/O error. The same request would succeed later.
 */
const UNAVAILABLE_SQLSTATE_CLASSES = new Set(['08', '53', '57', '58']);

/**
 * Serialization failure and deadlock — Postgres aborted the transaction because
 * of what *other* transactions were doing, and a retry is the documented fix.
 * The rest of class `40` (e.g. `40002`, a deferred constraint failing at
 * commit) can be the request's own fault, so it is not included wholesale.
 */
const UNAVAILABLE_SQLSTATES = new Set(['40001', '40P01']);

const UNAVAILABLE_MESSAGE = 'The service is temporarily unavailable. Please try again shortly.';

/**
 * True when the error says the database or the path to it failed, rather than
 * that the database looked at the request and rejected it.
 *
 * The structural test is the `code`. Every error PostgREST produces carries a
 * SQLSTATE or a `PGRST` code — that is how a database verdict looks. An error
 * without one never came from PostgREST:
 *   - no response at all: postgrest-js turns a rejected `fetch` into
 *     `{ message: 'TypeError: fetch failed', code: '' }` (undici puts the
 *     errno on `cause`, which postgrest-js drops), or carries the errno
 *     (`ECONNREFUSED`) from other fetch implementations;
 *   - a response from something in front of PostgREST: Kong's 502 when the
 *     upstream is down, a CDN error page, a paused project — postgrest-js
 *     wraps a non-JSON body as `{ message: body }`.
 * Checking the code's shape rather than matching message text means neither
 * case depends on wording supabase-js or undici may change.
 *
 * The HTTP status PostgREST answered with would be more direct, but the
 * services destructure `{ data, error }` and the status is not on the error.
 */
export function isUpstreamUnavailable(error: SupabaseErrorLike): boolean {
  // Storage first: its `code`s (`NoSuchBucket`, `EntityTooLarge`) are neither
  // SQLSTATE nor PGRST, and would otherwise read as "not from PostgREST".
  // `StorageUnknownError` means the request failed or the body was not the
  // storage API's JSON (a gateway page); the other two carry the storage API's
  // own HTTP status.
  if (error.name === 'StorageUnknownError') return true;
  if (error.name === 'StorageApiError') return Number(error.status) >= 500;
  if (error.statusCode !== undefined) return Number(error.statusCode) >= 500;

  const code = error.code ?? '';
  if (POSTGREST_CODE.test(code)) return POSTGREST_CONNECTION_CODE.test(code);
  if (SQLSTATE.test(code)) {
    return UNAVAILABLE_SQLSTATE_CLASSES.has(code.slice(0, 2)) || UNAVAILABLE_SQLSTATES.has(code);
  }
  return true;
}

/**
 * Client-facing text for a database verdict, by error class. The database's own
 * message names tables, columns, constraints and types — a free schema map for
 * anyone probing the API — so it is logged (as the exception's `cause`, which
 * `AllExceptionsFilter` writes out) and never returned.
 *
 * Two kinds of message are passed through because they were written for
 * customers: `P0001` (a plpgsql `RAISE EXCEPTION` in our own functions, e.g.
 * `place_order`'s "This promo code has expired.") and the storage API's
 * (`The object exceeded the maximum allowed size`).
 */
export function clientMessageFor(error: SupabaseErrorLike): string {
  const code = error.code ?? '';
  if (code === 'P0001') return error.message;
  if (error.statusCode !== undefined || error.name === 'StorageApiError') return error.message;
  if (code === '23505') return 'That record already exists.';
  if (code === '23503') return 'The request refers to a record that does not exist.';
  if (code.startsWith('23')) return 'The request conflicts with the data rules for this record.';
  if (code.startsWith('22')) return 'The request contains an invalid value.';
  if (code === 'PGRST116') return 'The requested record was not found or was not unique.';
  return 'The request could not be processed.';
}

/**
 * The exception a service should throw for a supabase-js error: `503` when the
 * database is unavailable, otherwise a `400` with a generic, class-appropriate
 * message ({@link clientMessageFor}).
 *
 * Either way the original error rides along as `cause`, which
 * `AllExceptionsFilter` logs with the request — that is where to look.
 */
export function toHttpException(error: SupabaseErrorLike): HttpException {
  if (isUpstreamUnavailable(error)) {
    return new ServiceUnavailableException(UNAVAILABLE_MESSAGE, { cause: error });
  }
  return new BadRequestException(clientMessageFor(error), { cause: error });
}

/**
 * True when PostgREST/Postgres rejected a request because a column does not
 * exist — PostgREST's schema-cache miss `PGRST204` or Postgres `42703`
 * (undefined_column). In practice: a migration has not been applied yet.
 */
export function isUnknownColumnError(error: SupabaseErrorLike | null | undefined): boolean {
  const code = error?.code ?? '';
  return code === 'PGRST204' || code === '42703';
}

/**
 * True when PostgREST/Postgres rejected an RPC because the function does not
 * exist — PostgREST's schema-cache miss `PGRST202` or Postgres `42883`
 * (undefined_function). In practice: a migration has not been applied yet.
 */
export function isUnknownFunctionError(error: SupabaseErrorLike | null | undefined): boolean {
  const code = error?.code ?? '';
  return code === 'PGRST202' || code === '42883';
}
