import { Injectable, Logger } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  createHmac,
  createPublicKey,
  timingSafeEqual,
  verify as verifySignature,
  type JsonWebKey,
  type KeyObject,
} from 'node:crypto';
import type { Request } from 'express';

/**
 * Rate-limit tracker that keys on the CALLER, not on the TCP peer.
 *
 * WHY THIS EXISTS (audit F-01). The default `ThrottlerGuard` keys every request
 * on `req.ip`. Browser traffic reaches this API through the Next.js `/api/*`
 * rewrite proxy (see `apps/web/next.config.js`), and production adds an ingress
 * hop on top — so with the stock tracker every customer in the country presents
 * the same address and shares ONE bucket. `main.ts` sets `trust proxy` so
 * anonymous traffic resolves to the real client, and authenticated traffic is
 * keyed per user below, which is what carrier-grade NAT on Kenyan mobile
 * networks makes necessary.
 *
 * WHY IT KEYS ON THE VERIFIED SUBJECT, NOT THE TOKEN STRING. The first version
 * hashed the raw bearer token, which made the bucket per-SESSION rather than
 * per-user, and — far worse — meant ANY string minted a fresh bucket. Measured
 * against the running API before this change: 310 requests with one junk token
 * returned 429, while rotating the junk token per request returned 60/60 not
 * throttled. Rate limiting was bypassable by anyone willing to send a random
 * `Authorization` header, with no credentials at all.
 *
 * So the signature is verified here — locally, HMAC only, no network — and the
 * bucket is the token's `sub`:
 *
 *   - a validly signed token  → `u:<sub>`, so a user cannot widen their own
 *     quota by re-authenticating, and their several devices share one ceiling;
 *   - anything else           → `ip:<addr>`, so forged and junk tokens fall
 *     back to the anonymous bucket instead of minting their own.
 *
 * Verifying rather than merely decoding matters for a second reason: an
 * unverified `sub` would let an attacker spend a VICTIM's quota by forging
 * their id. A forged token fails the HMAC and never reaches the user bucket.
 *
 * ASYMMETRIC KEYS. Supabase projects moving to JWT signing keys issue RS256 or
 * ES256 tokens whose public keys are published at
 * `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`. Those are verified against
 * that key set ({@link JwksCache}). The guard never waits on the network: the
 * set is fetched in the background (at first sight of an unknown `kid` and
 * every {@link JWKS_REFRESH_MS}), and until it has a matching key the request
 * simply takes the IP bucket — stricter, never looser.
 *
 * `exp` is deliberately not checked. An expired but validly signed token still
 * identifies whose it is, which is the only question being asked here — and
 * `SupabaseAuthGuard` rejects it a moment later regardless.
 *
 * STILL OPEN — MULTI-INSTANCE. The counters live in `ThrottlerStorageService`,
 * which is per-process, so N replicas allow N times the ceiling. Sharing them
 * needs a Redis-backed storage provider and there is no Redis in the stack;
 * `ThrottlerModule.forRoot` takes a `storage` option, so it is a one-line
 * change once there is. Worth knowing that the "single container" premise this
 * was originally accepted under may already be stale: migration 0021 added
 * cron leader election specifically so the API could run more than one replica.
 * That is a deployment decision, not a code one, which is why it is documented
 * here rather than papered over.
 */

const logger = new Logger('UserAwareThrottlerGuard');
let warnedMissingSecret = false;

/**
 * Returns the `sub` of a Supabase access token whose HS256 signature checks
 * out, or `null` for anything else — malformed, wrong algorithm, bad
 * signature, or no configured secret.
 *
 * Hand-rolled rather than pulling in a JWT library: this is one HMAC and one
 * constant-time compare, the API has no other need for one, and the narrower
 * surface is easier to reason about than a general-purpose verifier whose
 * defaults would have to be audited (`algorithms`, `none`, and so on).
 */
/** How often the cached JWKS is refreshed while in use. */
export const JWKS_REFRESH_MS = 10 * 60_000;
/** After a failed fetch, the earliest retry. */
const JWKS_RETRY_MS = 60_000;
const JWKS_TIMEOUT_MS = 5_000;

type AsymmetricAlg = 'RS256' | 'ES256';

/**
 * The project's published signing keys, by `kid`. Process-wide and refreshed in
 * the background; lookups are synchronous and never block a request.
 */
export class JwksCache {
  private keys = new Map<string, { key: KeyObject; alg: AsymmetricAlg }>();
  private fetchedAt = 0;
  private lastAttempt = 0;
  private inFlight: Promise<void> | null = null;

  constructor(
    private readonly url: () => string | null,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
  ) {}

  /** The key for `kid`, or null — in which case a refresh is started if due. */
  lookup(kid: string, now: number = Date.now()): { key: KeyObject; alg: AsymmetricAlg } | null {
    const hit = this.keys.get(kid) ?? null;
    const stale = now - this.fetchedAt > JWKS_REFRESH_MS;
    if ((!hit || stale) && now - this.lastAttempt > JWKS_RETRY_MS) void this.refresh(now);
    return hit;
  }

  /** Fetch the key set now. Resolves when done; never rejects. */
  refresh(now: number = Date.now()): Promise<void> {
    if (this.inFlight) return this.inFlight;
    const url = this.url();
    if (!url) return Promise.resolve();
    this.lastAttempt = now;
    this.inFlight = (async () => {
      try {
        const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(JWKS_TIMEOUT_MS) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as {
          keys?: Array<JsonWebKey & { kid?: string; alg?: string }>;
        };
        const next = new Map<string, { key: KeyObject; alg: AsymmetricAlg }>();
        for (const jwk of body.keys ?? []) {
          const alg =
            jwk.alg ?? (jwk.kty === 'EC' ? 'ES256' : jwk.kty === 'RSA' ? 'RS256' : undefined);
          if (!jwk.kid || (alg !== 'RS256' && alg !== 'ES256')) continue;
          try {
            next.set(jwk.kid, { key: createPublicKey({ key: jwk, format: 'jwk' }), alg });
          } catch {
            // One malformed key must not cost us the others.
          }
        }
        this.keys = next;
        this.fetchedAt = Date.now();
      } catch (error) {
        logger.warn(`Could not refresh the JWT signing keys: ${(error as Error).message}`);
      } finally {
        this.inFlight = null;
      }
    })();
    return this.inFlight;
  }
}

const jwks = new JwksCache(() => {
  const base = process.env.SUPABASE_URL;
  return base ? `${base.replace(/\/+$/, '')}/auth/v1/.well-known/jwks.json` : null;
});

function subjectOf(payloadSegment: string): string | null {
  const payload = JSON.parse(Buffer.from(payloadSegment, 'base64url').toString('utf8')) as {
    sub?: unknown;
  };
  return typeof payload.sub === 'string' && payload.sub ? payload.sub : null;
}

/** RS256 / ES256 verification against the project's JWKS. */
export function verifiedAsymmetricSubject(token: string, cache: JwksCache = jwks): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerSegment, payloadSegment, signatureSegment] = parts;
  try {
    const header = JSON.parse(Buffer.from(headerSegment, 'base64url').toString('utf8')) as {
      alg?: unknown;
      kid?: unknown;
    };
    if ((header.alg !== 'RS256' && header.alg !== 'ES256') || typeof header.kid !== 'string') {
      return null;
    }
    const entry = cache.lookup(header.kid);
    // The key's own algorithm wins over the header's — no alg confusion.
    if (!entry || entry.alg !== header.alg) return null;
    const data = Buffer.from(`${headerSegment}.${payloadSegment}`);
    const signature = Buffer.from(signatureSegment, 'base64url');
    const ok =
      entry.alg === 'ES256'
        ? verifySignature('sha256', data, { key: entry.key, dsaEncoding: 'ieee-p1363' }, signature)
        : verifySignature('sha256', data, entry.key, signature);
    return ok ? subjectOf(payloadSegment) : null;
  } catch {
    return null;
  }
}

function verifiedSubject(token: string | null): string | null {
  if (!token) return null;

  // Asymmetric tokens are checked against the published keys; only HS256 needs
  // the shared secret.
  const alg = algOf(token);
  if (alg === 'RS256' || alg === 'ES256') return verifiedAsymmetricSubject(token);

  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret) {
    if (!warnedMissingSecret) {
      warnedMissingSecret = true;
      // Not fatal: the fallback is the anonymous IP bucket, which is stricter
      // than per-user, never looser. Worth saying out loud because it silently
      // costs signed-in users their own quota behind shared egress.
      logger.warn(
        'SUPABASE_JWT_SECRET is not set — rate limiting will key authenticated traffic by IP rather than by user.',
      );
    }
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerSegment, payloadSegment, signatureSegment] = parts;

  try {
    // Pin the algorithm. Accepting whatever the token declares is the classic
    // alg-confusion hole — `none` would make every signature "valid", and an
    // asymmetric alg would have us verify with the wrong key material.
    const header = JSON.parse(Buffer.from(headerSegment, 'base64url').toString('utf8')) as {
      alg?: unknown;
    };
    if (header.alg !== 'HS256') return null;

    const expected = createHmac('sha256', secret)
      .update(`${headerSegment}.${payloadSegment}`)
      .digest();
    const actual = Buffer.from(signatureSegment, 'base64url');
    // timingSafeEqual throws on a length mismatch, so check that first — and
    // a wrong length is a wrong signature anyway.
    if (actual.length !== expected.length) return null;
    if (!timingSafeEqual(actual, expected)) return null;

    return subjectOf(payloadSegment);
  } catch {
    return null;
  }
}

function algOf(token: string): unknown {
  try {
    const header = JSON.parse(
      Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8'),
    ) as { alg?: unknown };
    return header.alg;
  } catch {
    return null;
  }
}

const IP_CHARS = /^[0-9a-fA-F:.]{2,45}$/;

function single(value: string | string[] | undefined): string | undefined {
  return (Array.isArray(value) ? value[0] : value)?.trim();
}

/** Did our own Cloudflare Worker send this request? Off when no secret is set. */
function fromGateway(req: Request): boolean {
  const expected = Buffer.from(process.env.API_GATEWAY_SECRET?.trim() ?? '');
  const given = Buffer.from(single(req.headers?.['x-optex-gateway']) ?? '');
  return (
    expected.length > 0 && given.length === expected.length && timingSafeEqual(given, expected)
  );
}

/**
 * The address the anonymous bucket is keyed on.
 *
 * By default it is `req.ip`, which Express derives from `X-Forwarded-For`
 * using the `TRUST_PROXY_HOPS` hop count set in `main.ts` (rightmost-N, so a
 * client-prepended address is ignored).
 *
 * Some edges (nginx, Render, Cloudflare via a rule) instead set `X-Real-IP` to
 * the address they saw and overwrite whatever the client sent. When the
 * deployment is behind such an edge, set `CLIENT_IP_HEADER=x-real-ip` and that
 * header is used. Only enable it when the edge really overwrites the header:
 * otherwise a caller can set it and pick their own bucket. It is ignored when
 * `TRUST_PROXY_HOPS=0` (nothing in front of us is trusted).
 *
 * The Cloudflare Worker in front of this API (`apps/api-cloudflare`) is one more
 * hop, but clients can also call this server directly, so no hop count is right
 * for both. The Worker proves itself with `API_GATEWAY_SECRET` instead, and only
 * then is the address it reports used.
 */
export function clientIp(req: Request): string {
  const reported = single(req.headers?.['x-optex-client-ip']);
  if (reported && IP_CHARS.test(reported) && fromGateway(req)) return reported;

  const header = process.env.CLIENT_IP_HEADER?.trim().toLowerCase();
  const hops = Number(process.env.TRUST_PROXY_HOPS ?? 1);
  if (header === 'x-real-ip' && hops > 0) {
    const ip = single(req.headers?.['x-real-ip']);
    if (ip && IP_CHARS.test(ip)) return ip;
  }
  return req.ip ?? 'unknown';
}

function bearerFrom(req: Request): string | null {
  const header = req.headers?.['authorization'];
  if (typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer') return null;
  return token?.trim() || null;
}

@Injectable()
export class UserAwareThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Request): Promise<string> {
    const subject = verifiedSubject(bearerFrom(req));
    if (subject) return `u:${subject}`;

    // Anonymous, forged, and junk-token traffic all land here. `main.ts` trusts
    // the forwarding hops, so this is the real client rather than the proxy.
    return `ip:${clientIp(req)}`;
  }
}
