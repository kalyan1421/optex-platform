import { z } from 'zod';

/**
 * The shared JWT secret baked into the local Docker stack and echoed in every
 * `.env.example`. Public by construction.
 */
const LOCAL_DEV_JWT_SECRET = 'super-secret-jwt-token-with-at-least-32-characters-long';

/** `iss` claim carried by every Supabase demo key shipped with the local stack. */
const LOCAL_DEV_JWT_ISSUER = 'supabase-demo';

/**
 * True when `token` is one of the published Supabase demo keys.
 *
 * Reads the `iss` claim rather than matching a substring of the encoded token:
 * base64 alignment shifts the payload's bytes depending on what precedes them,
 * so a hardcoded fragment silently fails to match one key while matching
 * another — which is exactly the kind of guard that looks present and isn't.
 * Signature is irrelevant here; this is a misconfiguration check, not auth.
 */
function isLocalDevSupabaseKey(token: string): boolean {
  const payload = token.split('.')[1];
  if (!payload) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      iss?: unknown;
    };
    return claims.iss === LOCAL_DEV_JWT_ISSUER;
  } catch {
    // Not a decodable JWT — nothing to assert, let the other rules judge it.
    return false;
  }
}

/**
 * Environment schema for the OPTEX API.
 *
 * Required secrets fail fast at boot. Payment / messaging provider keys are
 * intentionally optional (allow-empty) so the foundation boots in dev before
 * M-Pesa (Daraja), Pesapal, Africa's Talking, and Resend are wired up.
 */
/** An empty `KEY=` line in a copied `.env.example` means "unset". */
const blankToUndefined = (v: unknown): unknown =>
  typeof v === 'string' && v.trim() === '' ? undefined : v;

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),

    // Super Admin 2FA step-up (aal2), read by `PermissionsGuard`. Enforced unless
    // exactly `'false'`. Declared here only so a value in `.env` survives:
    // `validate()` returns the parsed output, which drops keys the schema does
    // not name, so an undeclared var only ever worked as a real shell/host env var.
    MFA_ENFORCEMENT_ENABLED: z.string().optional(),
    // Production only: confirms MFA_ENFORCEMENT_ENABLED=false (see superRefine).
    ALLOW_MFA_OFF_IN_PRODUCTION: z.string().optional(),
    // Wave 4: comma list of roles that must complete the aal2 step-up. Default
    // `super_admin`; super_admin is always included (see auth/mfa-roles.ts).
    MFA_REQUIRED_ROLES: z.string().optional(),

    // Wave 4: error monitoring. Off unless SENTRY_DSN is set. Read from the
    // real process environment by `observability/instrument.ts` (which runs
    // before ConfigModule); declared so a `.env` value survives validation.
    SENTRY_DSN: z.string().optional(),
    SENTRY_ENVIRONMENT: z.string().optional(),
    SENTRY_RELEASE: z.string().optional(),
    SENTRY_TRACES_SAMPLE_RATE: z.string().optional(),

    // Forwarding hops in front of the API whose `X-Forwarded-For` entries are
    // trusted (read by `main.ts`). Declared so a value in `.env` survives
    // validation. Count, from the API outwards, each proxy that appends to
    // X-Forwarded-For and that clients cannot bypass: Render's single edge
    // proxy = 1 (the default). Over-counting lets any direct caller spoof
    // their rate-limit bucket with a forged X-Forwarded-For.
    TRUST_PROXY_HOPS: z.string().optional(),
    // `x-real-ip` = key anonymous rate limits on the edge-set X-Real-IP header
    // instead of X-Forwarded-For (see `clientIp` in user-aware-throttler.guard).
    CLIENT_IP_HEADER: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.enum(['x-real-ip']).optional(),
    ),
    // Shared with the Cloudflare Worker in front of the API (apps/api-cloudflare).
    // Only requests carrying it may state the visitor's address for rate limits.
    API_GATEWAY_SECRET: z.preprocess(blankToUndefined, z.string().min(32).optional()),

    // --- Payments (launch-readiness sprint, C3/C5) ---
    // `mock` simulates BOTH rails with no provider account and no network call
    // (see `modules/payments/mock-payments.ts`). Anything else / unset = talk to
    // the real providers (sandbox or live per MPESA_ENV / PESAPAL_ENV).
    PAYMENTS_MODE: z.preprocess(blankToUndefined, z.enum(['mock', 'provider']).optional()),
    // Explicit opt-in for PAYMENTS_MODE=mock under NODE_ENV=production (the
    // owner's Render demo). Without exactly 'true' the API refuses to boot.
    ALLOW_MOCK_PAYMENTS_IN_PRODUCTION: z.string().optional(),
    // Minutes an unpaid (`pending_payment`) order is held before the expiry cron
    // cancels it and returns its stock. Default 60.
    ORDER_PAYMENT_TTL_MINUTES: z.preprocess(
      blankToUndefined,
      z.coerce
        .number()
        .int()
        .min(5)
        .max(7 * 24 * 60)
        .default(60),
    ),

    // --- Supabase (required) ---
    SUPABASE_URL: z.string().url(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
    // Anon (public) key — used by the API's auth module to proxy GoTrue
    // sign-in/sign-up/refresh on the frontend's behalf, so the apps never talk to
    // Supabase directly.
    SUPABASE_ANON_KEY: z.string().min(1),
    // Optional public-facing Supabase URL (e.g. http://localhost:54321 in local
    // dev). When set, storage public URLs generated by the service-role client
    // (which uses the internal SUPABASE_URL, e.g. http://supabase-kong:8000 inside
    // Docker) are rewritten so that browsers can actually fetch them.
    SUPABASE_PUBLIC_URL: z.string().url().optional(),
    // Only needed for local JWT verification without a network round-trip; the
    // foundation verifies tokens via the Supabase Auth API, so this is optional.
    SUPABASE_JWT_SECRET: z.string().optional(),

    // --- CORS ---
    // Comma-separated list of allowed origins. Falls back to web+admin dev hosts.
    CORS_ORIGINS: z.string().optional(),

    // Storefront origin the API builds redirect URLs against — currently just the
    // password-reset email's link (audit F-22). Deliberately never taken from the
    // request: accepting a client-supplied redirect would let anyone who knows a
    // victim's email address send them a genuine recovery email pointing at an
    // attacker's origin. Falls back to the same local dev default main.ts uses.
    WEB_APP_URL: z.string().url().optional(),

    // C8 cash on delivery. On unless exactly 'false'. A COD order is placed as
    // `received` (never expires) and is marked paid by staff on collection.
    COD_ENABLED: z.string().optional(),
    // Customer promo codes (cart + checkout). OFF unless exactly 'true' — no
    // promotions at launch. Admin promotions management stays available.
    PROMO_CODES_ENABLED: z.string().optional(),
    // Optional ceiling (KES) on a single COD order; unset = no cap.
    COD_MAX_KES: z.preprocess(
      (v) => (v === '' || v === undefined ? undefined : v),
      z.coerce.number().positive().optional(),
    ),

    // --- M-Pesa (Daraja) — optional until payments module ships ---
    // L-1 FIX: use .optional() without .default('') so callers can distinguish
    // "credential not set" (undefined) from "credential intentionally empty" ('').
    // MpesaService.isConfigured() / requireCreds() both treat falsy as missing.
    MPESA_CONSUMER_KEY: z.string().optional(),
    MPESA_CONSUMER_SECRET: z.string().optional(),
    MPESA_SHORTCODE: z.string().optional(),
    MPESA_PASSKEY: z.string().optional(),
    MPESA_CALLBACK_URL: z.string().optional(),
    // Simulates the STK push + Safaricom's async confirmation locally, with no
    // Daraja account, real credentials, or public callback URL needed — see
    // MpesaService.isMockMode(). Only ever consulted when NODE_ENV !==
    // 'production', and the superRefine below still requires real credentials
    // whenever it is — this flag cannot make mock mode reachable in prod.
    MPESA_MOCK_MODE: z.string().optional(),
    // Pins Daraja to `sandbox` or `production`; unset follows NODE_ENV. Testing
    // phase only: `sandbox` with Daraja sandbox credentials lets a
    // NODE_ENV=production deployment take test payments. The production checks
    // below still apply, and the API logs a warning at start-up while it is set.
    // Remove before go-live.
    MPESA_ENV: z.enum(['sandbox', 'production']).optional(),
    // Lipa Na M-Pesa Online transaction type: a PayBill shortcode takes
    // `CustomerPayBillOnline` (the default), a Buy Goods Till takes
    // `CustomerBuyGoodsOnline`. Daraja rejects the push if they disagree.
    MPESA_TRANSACTION_TYPE: z.preprocess(
      blankToUndefined,
      z.enum(['CustomerPayBillOnline', 'CustomerBuyGoodsOnline']).default('CustomerPayBillOnline'),
    ),
    // Till only: the Till number that receives the money (`PartyB`), when it
    // differs from the Head Office / Store number used as `BusinessShortCode`.
    // Unset = PartyB is MPESA_SHORTCODE, which is right for a PayBill.
    MPESA_PARTY_B: z.string().optional(),

    // --- Pesapal — optional until payments module ships ---
    PESAPAL_CONSUMER_KEY: z.string().optional(),
    PESAPAL_CONSUMER_SECRET: z.string().optional(),
    PESAPAL_IPN_URL: z.string().optional(),
    // Registered Pesapal IPN id (returned by RegisterIPN; required by
    // SubmitOrderRequest as `notification_id`). Optional so the app still boots
    // without Pesapal wired; the initiate endpoint throws cleanly if absent.
    PESAPAL_IPN_ID: z.string().optional(),
    // Browser redirect target after a Pesapal payment completes. Falls back to
    // the storefront origin when unset.
    PESAPAL_CALLBACK_URL: z.string().optional(),
    // Same as MPESA_ENV, for Pesapal (sandbox host: cybqa.pesapal.com).
    PESAPAL_ENV: z.enum(['sandbox', 'production']).optional(),

    // --- Africa's Talking (SMS) — optional until notifications module ships ---
    AT_USERNAME: z.string().optional(),
    AT_API_KEY: z.string().optional(),
    AT_SENDER_ID: z.string().optional(),

    // --- Firebase Cloud Messaging (mobile push) — optional (SPEC-11 B-1) ---
    // A Google service-account key with the "Firebase Cloud Messaging API Admin"
    // role for the Firebase project the app is registered in. Either the key
    // file's JSON or that JSON base64-encoded (a multi-line secret is awkward in
    // some hosting dashboards). Unset means push is off and everything else —
    // including the SMS that goes out alongside every notification — carries on;
    // a value that is set but unusable is logged once at start-up, not fatal.
    FCM_SERVICE_ACCOUNT_JSON: z.string().optional(),
    // Only needed to override the `project_id` inside the key file.
    FCM_PROJECT_ID: z.string().optional(),

    // --- Resend (transactional email) — optional ---
    RESEND_API_KEY: z.string().optional(),
    // Sender identity for Resend, e.g. `Optex <noreply@optexopticians.com>`.
    RESEND_FROM: z.string().optional(),
    // Destination inbox for contact-form submissions.
    CONTACT_INBOX: z.string().optional(),
  })
  .superRefine((config, ctx) => {
    if (config.NODE_ENV !== 'production') return;

    // Switching the staff 2FA step-up off in production is an owner decision
    // (2026-12-09) and needs a second, explicit opt-in — the same pattern as
    // ALLOW_MOCK_PAYMENTS_IN_PRODUCTION — so a CI/.env value copied into a real
    // deployment cannot silently drop the aal2 step-up on its own.
    if (
      config.MFA_ENFORCEMENT_ENABLED?.trim().toLowerCase() === 'false' &&
      config.ALLOW_MFA_OFF_IN_PRODUCTION?.trim().toLowerCase() !== 'true'
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MFA_ENFORCEMENT_ENABLED'],
        message:
          'is "false" when NODE_ENV=production — staff 2FA would be off. Set ' +
          'ALLOW_MFA_OFF_IN_PRODUCTION=true as well to confirm, or unset it (on by default).',
      });
    }

    // The local Docker stack signs its tokens with the well-known secret
    // published in `docker-compose.yml`, and the anon/service-role keys shipped
    // in every `.env.example` are the matching Supabase demo keys. That is
    // correct for local dev and harmless there. Carried into production it is
    // total compromise: the secret is public, so anyone can mint themselves a
    // `service_role` token and read or write every table with RLS bypassed.
    //
    // Copying an `.env.example` to `.env` on a server is exactly how that
    // happens, and nothing else in this schema would notice — the value is a
    // perfectly valid non-empty string. Refuse to boot instead.
    const localDevValues: [string, boolean][] = [
      ['SUPABASE_JWT_SECRET', config.SUPABASE_JWT_SECRET === LOCAL_DEV_JWT_SECRET],
      ['SUPABASE_SERVICE_ROLE_KEY', isLocalDevSupabaseKey(config.SUPABASE_SERVICE_ROLE_KEY)],
      ['SUPABASE_ANON_KEY', isLocalDevSupabaseKey(config.SUPABASE_ANON_KEY)],
    ];

    for (const [key, isLocalDev] of localDevValues) {
      if (isLocalDev) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message:
            'is the published local-dev value from docker-compose.yml / .env.example. ' +
            'It is public, so a service_role token can be forged against it — set the real ' +
            'project value before running in production.',
        });
      }
    }

    // Mock payments mark orders paid with no money moving. Fine for the demo
    // deployment, catastrophic for a real launch — so production must opt in
    // explicitly rather than inherit the mode from a copied env file.
    if (
      config.PAYMENTS_MODE === 'mock' &&
      config.ALLOW_MOCK_PAYMENTS_IN_PRODUCTION?.trim().toLowerCase() !== 'true'
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['PAYMENTS_MODE'],
        message:
          'is "mock" while NODE_ENV=production — orders would be marked paid with no money ' +
          'taken. Set ALLOW_MOCK_PAYMENTS_IN_PRODUCTION=true to run a demo deployment on ' +
          'purpose, or set PAYMENTS_MODE=provider with real credentials.',
      });
    }

    // In mock payment mode no provider is ever contacted, so their credentials
    // are not required — the owner runs the demo deployment this way (C3).
    const providerKeys = [
      'MPESA_CONSUMER_KEY',
      'MPESA_CONSUMER_SECRET',
      'MPESA_SHORTCODE',
      'MPESA_PASSKEY',
      'MPESA_CALLBACK_URL',
      'PESAPAL_CONSUMER_KEY',
      'PESAPAL_CONSUMER_SECRET',
      'PESAPAL_IPN_URL',
      'PESAPAL_IPN_ID',
      'PESAPAL_CALLBACK_URL',
    ] as const;
    const requiredInProduction = [
      'CORS_ORIGINS',
      'WEB_APP_URL',
      'SUPABASE_PUBLIC_URL',
      ...(config.PAYMENTS_MODE === 'mock' ? [] : providerKeys),
    ] as const;

    for (const key of requiredInProduction) {
      if (!config[key]) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: 'is required when NODE_ENV=production',
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

/**
 * Validation hook for `@nestjs/config`'s `ConfigModule.forRoot({ validate })`.
 * Throws (with a readable message) if required env vars are missing/invalid so
 * the process refuses to start in a misconfigured state.
 */
export function validate(config: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(config);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  return parsed.data;
}
