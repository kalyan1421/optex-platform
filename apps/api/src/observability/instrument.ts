/**
 * Imported first by `main.ts`, before Nest and the HTTP stack load, so the
 * Sentry SDK (when `SENTRY_DSN` is set) can instrument them. Reads the real
 * process environment: set SENTRY_* on the host (Render), not only in `.env`.
 */
import { initSentry } from './sentry';

initSentry();
