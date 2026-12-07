/**
 * Error monitoring (wave 4). Off unless `SENTRY_DSN` is set.
 *
 * The SDK is loaded with `require` only when the DSN is present, so an API
 * without monitoring never pays its start-up time or memory (Render free
 * instances are small). Every event passes through {@link scrubEvent}: no
 * emails, phone numbers, tokens, cookies or bodies leave the process.
 *
 * Tags: `environment` = SENTRY_ENVIRONMENT, else NODE_ENV; `release` =
 * SENTRY_RELEASE, else Render's RENDER_GIT_COMMIT when present.
 */
import { scrubEvent } from './scrub';

type SentryLike = {
  init: (options: Record<string, unknown>) => unknown;
  captureException: (e: unknown, hint?: Record<string, unknown>) => string;
};

let sentry: SentryLike | null = null;

export function sentryEnabled(): boolean {
  return sentry !== null;
}

export function initSentry(env: NodeJS.ProcessEnv = process.env): boolean {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn || sentry) return sentry !== null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sdk = require('@sentry/nestjs') as SentryLike;
    const rate = Number(env.SENTRY_TRACES_SAMPLE_RATE ?? 0);
    sdk.init({
      dsn,
      environment: env.SENTRY_ENVIRONMENT?.trim() || env.NODE_ENV || 'development',
      release: env.SENTRY_RELEASE?.trim() || env.RENDER_GIT_COMMIT || undefined,
      sendDefaultPii: false,
      tracesSampleRate: Number.isFinite(rate) ? Math.min(Math.max(rate, 0), 1) : 0,
      beforeSend: (event: unknown) => scrubEvent(event),
      beforeSendTransaction: (event: unknown) => scrubEvent(event),
      beforeBreadcrumb: (crumb: { category?: string }) =>
        // Console breadcrumbs repeat log lines, which can carry customer data.
        crumb.category === 'console' ? null : crumb,
    });
    sentry = sdk;
    return true;
  } catch (err) {
    console.error(`[sentry] could not start error monitoring: ${(err as Error).message}`);
    return false;
  }
}

/** Report an unexpected (5xx) error. A no-op when monitoring is off. */
export function captureServerError(
  exception: unknown,
  context: { method?: string; route?: string; requestId?: string; status?: number },
): void {
  if (!sentry) return;
  try {
    sentry.captureException(exception, {
      tags: {
        method: context.method,
        route: context.route,
        status: context.status,
      },
      extra: undefined,
      contexts: { request_meta: { requestId: context.requestId } },
    });
  } catch {
    // Monitoring must never affect a response.
  }
}
