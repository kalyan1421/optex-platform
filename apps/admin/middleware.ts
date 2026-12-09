import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isStaffRole } from './lib/roles';
import { decodeAal } from './lib/aal';
import { mfaRequiredFor } from './lib/mfa-roles';

/** Reachable by a signed-in MFA-required role regardless of AAL — see the redirect below. */
const MFA_ROUTES = ['/mfa-setup', '/mfa-challenge'];

/**
 * Same switch, same name and same default (enforced unless exactly `'false'`)
 * as `apps/api/src/auth/permissions.guard.ts`, so one setting turns the
 * super_admin 2FA step-up off across both tiers. Set it in the environment of
 * BOTH deployments — turning it off here alone leaves the API answering 403
 * "requires step-up authentication" on every privileged call. Read at request
 * time, deliberately not a `NEXT_PUBLIC_*` var: it is not for the browser.
 */
const MFA_OVERRIDE_REQUESTED = process.env.MFA_ENFORCEMENT_ENABLED === 'false';

/**
 * Production guard, mirroring `apps/api/src/config/env.ts` (which refuses to
 * boot with the override set in production unless
 * `ALLOW_MFA_OFF_IN_PRODUCTION=true` is set too). A production build that is
 * the real production deployment — `VERCEL_ENV=production`, or `VERCEL_ENV`
 * unset (not on Vercel, e.g. Docker/standalone) — honours the override only
 * with that same second opt-in (owner decision, 2026-12-09); without it the
 * step-up stays on. Dev, test, Vercel preview, and the CI admin-e2e run
 * (which never sets the override) keep the existing behaviour.
 *
 * Note: a local `next build && next start` is also NODE_ENV=production with
 * no VERCEL_ENV, so it needs the opt-in too — or use `next dev`.
 */
const IS_PRODUCTION_DEPLOYMENT =
  process.env.NODE_ENV === 'production' &&
  (process.env.VERCEL_ENV === undefined || process.env.VERCEL_ENV === 'production');

const PRODUCTION_OPT_OUT_CONFIRMED =
  process.env.ALLOW_MFA_OFF_IN_PRODUCTION?.trim().toLowerCase() === 'true';

const MFA_ENFORCEMENT_ENABLED =
  !MFA_OVERRIDE_REQUESTED || (IS_PRODUCTION_DEPLOYMENT && !PRODUCTION_OPT_OUT_CONFIRMED);

// Module scope: evaluated once per cold start, so the warning is logged once.
if (MFA_OVERRIDE_REQUESTED && IS_PRODUCTION_DEPLOYMENT) {
  console.warn(
    PRODUCTION_OPT_OUT_CONFIRMED
      ? '[admin middleware] Staff 2FA step-up is OFF in production ' +
          '(MFA_ENFORCEMENT_ENABLED=false, ALLOW_MFA_OFF_IN_PRODUCTION=true).'
      : '[admin middleware] MFA_ENFORCEMENT_ENABLED=false is ignored in production without ' +
          'ALLOW_MFA_OFF_IN_PRODUCTION=true — staff 2FA step-up stays enforced.',
  );
}

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request: { headers: request.headers } });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name) {
          return request.cookies.get(name)?.value;
        },
        set(name, value, options) {
          request.cookies.set({ name, value, ...options });
          response = NextResponse.next({ request: { headers: request.headers } });
          response.cookies.set({ name, value, ...options });
        },
        remove(name, options) {
          // H-6 FIX: expire via maxAge: 0 to ensure the cookie is truly deleted.
          const deleteOptions = { ...options, maxAge: 0 };
          request.cookies.set({ name, value: '', ...deleteOptions });
          response = NextResponse.next({ request: { headers: request.headers } });
          response.cookies.set({ name, value: '', ...deleteOptions });
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isLoginPage = request.nextUrl.pathname === '/login';
  const isApiRoute = request.nextUrl.pathname.startsWith('/api/');

  if (!isLoginPage && !isApiRoute) {
    // C-1 FIX: Read role from app_metadata, which is only writable via the
    // service-role Admin API. user_metadata is user-writable and must NOT be
    // trusted for authorization decisions.
    //
    // CR-01 R1: this only gates "is this one of the 7 known staff roles" —
    // NOT what a role can see or do, which is entirely data-driven
    // (`role_permissions`, read via `GET /auth/me` and enforced page-by-page
    // by `PermissionGate`). A `doctor` login reaches every route past this
    // check and then sees an empty sidebar / access-denied everywhere, which
    // is correct: the role exists, it just has zero permissions until the
    // consultation module (R5) ships.
    const role = (user?.app_metadata as Record<string, unknown> | null)?.role;
    if (!isStaffRole(role)) {
      return NextResponse.redirect(new URL('/login', request.url));
    }

    // R1 1e: super_admin (and, since wave 4, every role in MFA_REQUIRED_ROLES —
    // lib/mfa-roles.ts) must complete an aal2 step-up before reaching
    // anything but the MFA pages themselves — mirrors PermissionsGuard's
    // server-side enforcement (apps/api/src/auth/permissions.guard.ts), which
    // is the check that actually matters; this one exists so a super_admin
    // hits a purpose-built setup/challenge screen instead of a wall of 403s
    // from every page they land on.
    const isMfaRoute = MFA_ROUTES.some((r) => request.nextUrl.pathname.startsWith(r));
    if (MFA_ENFORCEMENT_ENABLED && mfaRequiredFor(role) && !isMfaRoute) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const aal = session ? decodeAal(session.access_token) : undefined;
      if (aal !== 'aal2') {
        return NextResponse.redirect(new URL('/mfa-challenge', request.url));
      }
    }
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon\\.ico|images/).*)'],
};
