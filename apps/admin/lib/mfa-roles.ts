import { STAFF_ROLES } from './roles';

/**
 * Roles that must complete the aal2 (TOTP) step-up. Env `MFA_REQUIRED_ROLES`,
 * a comma list read at request time by `middleware.ts`; default
 * `super_admin`, which is always included. Mirrors
 * `apps/api/src/auth/mfa-roles.ts` — set the same value on both deployments,
 * or the API answers 403 "requires step-up" to a role the panel let through.
 */
export function parseMfaRequiredRoles(raw: string | undefined | null): Set<string> {
  const roles = new Set<string>(['super_admin']);
  for (const part of (raw ?? '').split(',')) {
    const role = part.trim().toLowerCase();
    if ((STAFF_ROLES as readonly string[]).includes(role)) roles.add(role);
  }
  return roles;
}

export function mfaRequiredFor(role: unknown): boolean {
  return (
    typeof role === 'string' && parseMfaRequiredRoles(process.env.MFA_REQUIRED_ROLES).has(role)
  );
}
