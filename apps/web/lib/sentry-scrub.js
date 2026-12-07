/**
 * PII scrubbing for Sentry events (wave 4). Same rules as apps/admin/lib/sentry-scrub.ts and the API's
 * `src/observability/scrub.ts`: no emails, phone numbers, tokens, cookies or
 * request bodies leave the app. Free of Sentry types so it costs nothing
 * when monitoring is off.
 */
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /(?<![\w-])\+?\d[\d\s-]{8,14}\d(?![\w-])/g;
const JWT_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;
const SENSITIVE_KEYS =
  /(token|secret|password|auth|key|code|otp|email|phone|msisdn|signature|session)/i;
const SAFE_HEADERS = new Set(['user-agent', 'content-type', 'accept', 'referer']);

export function scrubText(text) {
  return text
    .replace(JWT_RE, '[token]')
    .replace(BEARER_RE, 'Bearer [token]')
    .replace(EMAIL_RE, '[email]')
    .replace(PHONE_RE, '[phone]');
}

function scrubUrl(url) {
  const q = url.indexOf('?');
  if (q === -1) return scrubText(url);
  const params = url
    .slice(q + 1)
    .split('&')
    .map((pair) => {
      const [k] = pair.split('=');
      return SENSITIVE_KEYS.test(k ?? '') ? `${k}=[filtered]` : scrubText(pair);
    });
  return `${scrubText(url.slice(0, q))}?${params.join('&')}`;
}

export function scrubEvent(event) {
  const e = event;
  if (!e || typeof e !== 'object') return event;
  if (e.user && typeof e.user === 'object') {
    const id = e.user.id;
    e.user = typeof id === 'string' ? { id } : undefined;
  }
  const req = e.request;
  if (req && typeof req === 'object') {
    delete req.data;
    delete req.cookies;
    delete req.env;
    if (typeof req.url === 'string') req.url = scrubUrl(req.url);
    if (typeof req.query_string === 'string') {
      req.query_string = scrubUrl(`?${req.query_string}`).slice(1);
    } else {
      delete req.query_string;
    }
    if (req.headers && typeof req.headers === 'object') {
      const kept = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (SAFE_HEADERS.has(k.toLowerCase())) kept[k] = v;
      }
      req.headers = kept;
    }
  }
  if (typeof e.message === 'string') e.message = scrubText(e.message);
  for (const v of e.exception?.values ?? []) {
    if (typeof v.value === 'string') v.value = scrubText(v.value);
  }
  for (const b of e.breadcrumbs ?? []) {
    if (typeof b.message === 'string') b.message = scrubText(b.message);
    if (b.data && typeof b.data === 'object') {
      const d = b.data;
      b.data = {
        ...(typeof d.url === 'string' ? { url: scrubUrl(d.url) } : {}),
        ...(typeof d.method === 'string' ? { method: d.method } : {}),
        ...(typeof d.status_code === 'number' ? { status_code: d.status_code } : {}),
      };
    }
  }
  delete e.extra;
  return event;
}

/** Shared init options (release / environment tags, no PII, errors only). */
export function sentryOptions(dsn) {
  return {
    dsn,
    environment:
      process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ||
      process.env.NEXT_PUBLIC_VERCEL_ENV ||
      process.env.NODE_ENV,
    release: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA,
    sendDefaultPii: false,
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (crumb) =>
      crumb.category === 'console' || crumb.category === 'ui.input' ? null : crumb,
  };
}
