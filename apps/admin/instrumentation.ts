/**
 * Server-side error monitoring (wave 4). Off unless `SENTRY_DSN` is set; the
 * SDK is imported only then, and only in the Node.js runtime (middleware on
 * the edge runtime is left alone). Events are scrubbed of PII.
 */
export async function register() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn || process.env.NEXT_RUNTIME !== 'nodejs') return;
  const [Sentry, { sentryOptions }] = await Promise.all([
    import('@sentry/nextjs'),
    import('./lib/sentry-scrub'),
  ]);
  Sentry.init(sentryOptions(dsn) as Parameters<typeof Sentry.init>[0]);
}

export async function onRequestError(...args: unknown[]) {
  if (!process.env.SENTRY_DSN || process.env.NEXT_RUNTIME !== 'nodejs') return;
  const Sentry = await import('@sentry/nextjs');
  (Sentry.captureRequestError as (...a: unknown[]) => void)(...args);
}
