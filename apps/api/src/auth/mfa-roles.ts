/**
 * Which staff roles must complete the aal2 (TOTP) step-up before reaching a
 * permission-gated route. Env `MFA_REQUIRED_ROLES`, a comma list; default
 * `super_admin`. Mirrored in `apps/admin/lib/mfa-roles.ts` — keep both in step.
 *
 * `super_admin` is ALWAYS included, whatever the variable says: the setting
 * can widen the step-up to more roles, never switch it off for the role that
 * holds every permission (the production guard in `config/env.ts` refuses
 * `MFA_ENFORCEMENT_ENABLED=false` for the same reason). Unknown role names are
 * dropped, so a typo cannot silently lock a real role out or in.
 */

export const STAFF_ROLES = [
  'super_admin',
  'branch_manager',
  'branch_staff',
  'inventory_manager',
  'accountant',
  'marketing',
  'doctor',
] as const;

export const DEFAULT_MFA_ROLES = ['super_admin'] as const;

export function parseMfaRequiredRoles(raw: string | undefined | null): Set<string> {
  const roles = new Set<string>(DEFAULT_MFA_ROLES);
  for (const part of (raw ?? '').split(',')) {
    const role = part.trim().toLowerCase();
    if ((STAFF_ROLES as readonly string[]).includes(role)) roles.add(role);
  }
  return roles;
}

/** Unknown names in the variable, for a start-up warning. */
export function unknownMfaRoles(raw: string | undefined | null): string[] {
  return (raw ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !(STAFF_ROLES as readonly string[]).includes(p.toLowerCase()));
}

/** Read per call (see permissions.guard.ts for why not at import). */
export function mfaRequiredFor(role: string | undefined | null): boolean {
  if (!role) return false;
  return parseMfaRequiredRoles(process.env.MFA_REQUIRED_ROLES).has(role);
}
