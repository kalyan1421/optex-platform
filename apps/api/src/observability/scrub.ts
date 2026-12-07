/**
 * PII scrubbing for error-monitoring events (wave 4). Pure, unit-tested.
 *
 * Nothing that identifies a customer may leave for Sentry: no emails, phone
 * numbers, tokens, cookies or request/response bodies. Events keep what is
 * needed to debug — the route, status, stack, release and environment.
 *
 * Kept free of Sentry types (the SDK's `Event` is structurally compatible) so
 * this file costs nothing when monitoring is off.
 */

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Kenyan MSISDNs and any other long digit runs that look like phone numbers.
const PHONE_RE = /(?<![\w-])\+?\d[\d\s-]{8,14}\d(?![\w-])/g;
// JWTs and bearer tokens.
const JWT_RE = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;

/** Query-string keys whose values are always dropped. */
const SENSITIVE_KEYS =
  /(token|secret|password|passwd|auth|key|code|otp|email|phone|msisdn|signature|session)/i;

/** Request headers worth keeping; everything else is removed. */
const SAFE_HEADERS = new Set(['user-agent', 'content-type', 'accept', 'x-optex-client', 'referer']);

export function scrubText(text: string): string {
  return text
    .replace(JWT_RE, '[token]')
    .replace(BEARER_RE, 'Bearer [token]')
    .replace(EMAIL_RE, '[email]')
    .replace(PHONE_RE, '[phone]');
}

function scrubUrl(url: string): string {
  const q = url.indexOf('?');
  if (q === -1) return scrubText(url);
  const base = url.slice(0, q);
  const params = url
    .slice(q + 1)
    .split('&')
    .map((pair) => {
      const [k] = pair.split('=');
      return SENSITIVE_KEYS.test(k ?? '') ? `${k}=[filtered]` : scrubText(pair);
    });
  return `${scrubText(base)}?${params.join('&')}`;
}

type Loose = Record<string, unknown>;

/** Mutates and returns a Sentry-shaped event with PII removed. */
export function scrubEvent<T>(event: T): T {
  const e = event as unknown as Loose;
  if (!e || typeof e !== 'object') return event;

  // Who: keep an opaque id only, never email / IP / username.
  if (e.user && typeof e.user === 'object') {
    const id = (e.user as Loose).id;
    e.user = typeof id === 'string' || typeof id === 'number' ? { id } : undefined;
  }

  const req = e.request as Loose | undefined;
  if (req && typeof req === 'object') {
    delete req.data;
    delete req.cookies;
    delete req.env;
    if (typeof req.url === 'string') req.url = scrubUrl(req.url);
    if (typeof req.query_string === 'string') {
      req.query_string = scrubUrl(`?${req.query_string}`).slice(1);
    } else if (req.query_string) {
      delete req.query_string;
    }
    if (req.headers && typeof req.headers === 'object') {
      const kept: Loose = {};
      for (const [k, v] of Object.entries(req.headers as Loose)) {
        if (SAFE_HEADERS.has(k.toLowerCase())) kept[k] = typeof v === 'string' ? scrubText(v) : v;
      }
      req.headers = kept;
    }
  }

  if (typeof e.message === 'string') e.message = scrubText(e.message);

  const exception = e.exception as { values?: Loose[] } | undefined;
  for (const value of exception?.values ?? []) {
    if (typeof value.value === 'string') value.value = scrubText(value.value);
  }

  const breadcrumbs = e.breadcrumbs as Loose[] | undefined;
  if (Array.isArray(breadcrumbs)) {
    for (const b of breadcrumbs) {
      if (typeof b.message === 'string') b.message = scrubText(b.message);
      // Breadcrumb data carries URLs and sometimes bodies; keep only safe bits.
      if (b.data && typeof b.data === 'object') {
        const d = b.data as Loose;
        const kept: Loose = {};
        if (typeof d.url === 'string') kept.url = scrubUrl(d.url);
        if (typeof d.method === 'string') kept.method = d.method;
        if (typeof d.status_code === 'number') kept.status_code = d.status_code;
        b.data = kept;
      }
    }
  }

  // Free-form extras and contexts can hold anything — drop extras outright.
  delete e.extra;
  return event;
}
