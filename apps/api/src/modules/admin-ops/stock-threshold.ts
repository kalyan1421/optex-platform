/**
 * Low-stock threshold rules (wave 3, admin-ops). The SQL view
 * `inventory_low_stock` (migration 0073) applies the same chain; this copy is
 * what the API uses to validate input and build the daily alert, and what the
 * unit tests pin down.
 */

/** Seeded in app_settings by 0073; used if that row is missing or malformed. */
export const FALLBACK_DEFAULT_REORDER_POINT = 4;
export const MAX_REORDER_POINT = 100_000;

export type ReorderPointSource = 'branch' | 'product' | 'default';

/** Branch override → product default → global default. */
export function effectiveReorderPoint(
  branchPoint: number | null | undefined,
  productPoint: number | null | undefined,
  globalDefault: number | null | undefined,
): { point: number; source: ReorderPointSource } {
  if (isValidReorderPoint(branchPoint)) return { point: branchPoint, source: 'branch' };
  if (isValidReorderPoint(productPoint)) return { point: productPoint, source: 'product' };
  return {
    point: isValidReorderPoint(globalDefault) ? globalDefault : FALLBACK_DEFAULT_REORDER_POINT,
    source: 'default',
  };
}

export function isValidReorderPoint(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_REORDER_POINT;
}

/** Low = at or below the reorder point (so a point of 0 flags only stock-outs). */
export function isLowStock(stock: number, reorderPoint: number): boolean {
  return stock <= reorderPoint;
}

/** Units needed to get back up to the reorder point (never negative). */
export function shortfall(stock: number, reorderPoint: number): number {
  return Math.max(reorderPoint - stock, 0);
}

/** Reads `app_settings` jsonb `value` as a reorder point, else the fallback. */
export function parseDefaultReorderPoint(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : value;
  return isValidReorderPoint(n) ? n : FALLBACK_DEFAULT_REORDER_POINT;
}

export interface LowStockRow {
  product_id: string;
  branch_id: string;
  product_name: string;
  sku: string;
  branch_name: string;
  stock: number;
  reorder_point: number;
}

export interface AlertRecipient {
  email: string;
  /** null = all branches (unscoped role). */
  branchId: string | null;
}

/**
 * Who gets which rows in the daily alert: unscoped recipients get every low
 * row, branch-scoped ones only their branch's. Recipients with nothing to
 * read are dropped, and an address listed twice gets one email (the widest
 * scope wins).
 */
export function buildAlertDigests(
  rows: LowStockRow[],
  recipients: AlertRecipient[],
): { email: string; rows: LowStockRow[] }[] {
  const byEmail = new Map<string, AlertRecipient>();
  for (const r of recipients) {
    const key = r.email.trim().toLowerCase();
    if (!key) continue;
    const prev = byEmail.get(key);
    if (!prev || r.branchId === null) byEmail.set(key, { email: key, branchId: r.branchId });
  }
  const out: { email: string; rows: LowStockRow[] }[] = [];
  for (const r of byEmail.values()) {
    const mine = r.branchId === null ? rows : rows.filter((x) => x.branch_id === r.branchId);
    if (mine.length > 0) out.push({ email: r.email, rows: mine });
  }
  return out;
}
