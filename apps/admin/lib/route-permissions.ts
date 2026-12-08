/**
 * Maps each top-level admin route to the permission that gates it — the
 * frontend mirror of the `@RequirePermission(...)` decorators on the
 * corresponding NestJS controllers (CR-01 R1). Single source of truth for
 * `PermissionGate` (page-level access), `AdminSidebar` (nav filtering), and
 * `login/page.tsx` (first-permitted-page redirect), so the three can't drift
 * out of sync with each other.
 *
 * A route's permission here is the READ permission for that surface — the
 * one that determines whether the page is reachable at all. Write actions
 * within a page (e.g. editing a product) are gated separately by the
 * relevant `.write` permission at the point of the mutation, same as the API.
 */
export const ROUTE_PERMISSIONS: Record<string, string> = {
  dashboard: 'dashboard.read',
  analytics: 'analytics.read',
  reports: 'reports.read',
  products: 'products.read',
  inventory: 'inventory.read',
  orders: 'orders.read',
  appointments: 'appointments.read',
  // CR-01 R5. Before eye-records so an optometrist (who holds both) lands here.
  clinic: 'consultations.read',
  customers: 'customers.read',
  prescriptions: 'prescriptions.read',
  'eye-records': 'eye_records.read',
  cancellations: 'cancellations.decide',
  reviews: 'reviews.moderate',
  promotions: 'promotions.read',
  branches: 'branches.read',
  payments: 'payments.read',
  staff: 'staff.manage',
  'audit-log': 'audit_log.read',
  // Wave 3: lens options + delivery fee editor (migration 0058).
  'lenses-delivery': 'settings.write',
  // Wave 4: editable policy text (migration 0088). SPEC-12 D adds
  // /content/testimonials and /content/support (WhatsApp) under the same gate.
  content: 'content.write',
  // SPEC-12 C: nested routes with their own permission. `permissionForRoute`
  // matches `segment/sub` before the top segment, so these override `reports`.
  'reports/pnl': 'finance.costs',
  'reports/branch-costs': 'finance.costs',
  // SPEC-12 E: messaging. Two-segment keys: the two pages need different
  // permissions, so they are matched before the top segment.
  'notifications/templates': 'notifications.templates',
  'notifications/broadcast': 'notifications.broadcast',
  // SPEC-12 D: newsletter subscribers + CSV export (migration 0103).
  newsletter: 'newsletter.read',
  // SPEC-12 F: /settings/delivery (delivery zones + pickup stations, 0106).
  settings: 'settings.write',
};

/** The route segment a pathname like `/inventory/foo` starts with, or `null` for `/`. */
export function routeSegment(pathname: string): string | null {
  const segment = pathname.split('/').filter(Boolean)[0];
  return segment ?? null;
}

/**
 * The permission required for a pathname, or `null` if the route isn't in the
 * map (public/unknown). A two-segment entry (`reports/pnl`) wins over the top
 * segment's (`reports`).
 */
export function permissionForRoute(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  const nested = parts.length > 1 ? ROUTE_PERMISSIONS[`${parts[0]}/${parts[1]}`] : undefined;
  return nested ?? ROUTE_PERMISSIONS[parts[0]] ?? null;
}

/** The first route (in this object's declared order) a permission set can reach. */
export function firstPermittedRoute(permissions: string[]): string | null {
  const granted = new Set(permissions);
  for (const [route, permission] of Object.entries(ROUTE_PERMISSIONS)) {
    if (granted.has(permission)) return route;
  }
  return null;
}
