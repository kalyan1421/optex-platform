/**
 * Browser error monitoring (wave 4). Off unless NEXT_PUBLIC_SENTRY_DSN is set
 * at build time. The SDK is loaded lazily in its own chunk after start-up, so
 * a build without the DSN ships none of it and one with it does not grow the
 * main bundle. Events are scrubbed of PII.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  void Promise.all([import('@sentry/nextjs'), import('./lib/sentry-scrub')])
    .then(([Sentry, { sentryOptions }]) => {
      Sentry.init(sentryOptions(dsn) as Parameters<typeof Sentry.init>[0]);
    })
    .catch(() => {
      // Monitoring must never break the app.
    });
}
