/**
 * Pure transforms from the SQL functions' rows (migration 0062) to the report
 * payloads: grouping, derived metrics, filtering, sorting, ranking. No I/O, so
 * test/unit/reports.spec.ts covers them directly.
 */
import type {
  BranchSort,
  ProductGroup,
  ProductOnly,
  ProductSort,
  SortDir,
} from './dto/report-query.dto';
import type {
  BranchReportRow,
  BranchReportTotals,
  ProductReportRow,
  ProductReportSummary,
} from './dto/report-response.dto';
import {
  competitionRanks,
  daysOfCover,
  marginFigures,
  pct,
  pctChange,
  round2,
  sellThroughPct,
  sortRows,
} from './report-math';

/** A row of `report_product_sales` as PostgREST returns it (numerics may be strings). */
export interface ProductSalesDbRow {
  product_id: string;
  sku: string;
  name: string;
  brand: string | null;
  category_id: string | null;
  category_name: string | null;
  is_active: boolean;
  price_kes: number | string;
  units_sold: number | string;
  revenue_kes: number | string;
  order_count: number | string;
  cancelled_units: number | string;
  refunded_units: number | string;
  current_stock: number | string;
  last_sold_at: string | null;
  /** Wave 4 (0092): sold units with a known GRN cost, their net revenue, and their cost. */
  costed_units?: number | string;
  costed_revenue_kes?: number | string;
  cogs_kes?: number | string;
}

/** A row of `report_branch_revenue`. */
export interface BranchRevenueDbRow {
  branch_id: string | null;
  branch_name: string;
  is_active: boolean;
  revenue_kes: number | string;
  order_count: number | string;
  units: number | string;
  cod_revenue_kes: number | string;
  cod_orders: number | string;
  online_revenue_kes: number | string;
  online_orders: number | string;
  appointments: number | string;
  appointments_completed: number | string;
  converted_appointments: number | string;
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const NO_BRAND = '(No brand)';
const NO_CATEGORY = '(No category)';

type MarginKeys = 'costCoveragePct' | 'cogsKes' | 'grossMarginKes' | 'grossMarginPct';

type RowBase = Omit<
  ProductReportRow,
  | 'returnRatePct'
  | 'avgSellingPriceKes'
  | 'sellThroughPct'
  | 'daysOfCover'
  | 'neverSold'
  | MarginKeys
> & { costedRevenueKes: number; rawCogsKes: number };

function finish(base: RowBase, days: number): ProductReportRow {
  const returns = base.cancelledUnits + base.refundedUnits;
  const { costedRevenueKes, rawCogsKes, ...rest } = base;
  const margin = marginFigures({
    unitsSold: base.unitsSold,
    costedUnits: base.costedUnits,
    costedRevenueKes,
    cogsKes: rawCogsKes,
  });
  return {
    ...rest,
    ...margin,
    revenueKes: round2(base.revenueKes),
    returnRatePct: pct(returns, base.unitsSold + returns),
    avgSellingPriceKes: base.unitsSold > 0 ? round2(base.revenueKes / base.unitsSold) : null,
    sellThroughPct: sellThroughPct(base.unitsSold, base.currentStock),
    daysOfCover: daysOfCover(base.currentStock, base.unitsSold, days),
    neverSold: base.lastSoldAt === null,
  };
}

/** Per-product rows, or rows folded by brand / category. */
export function buildProductRows(
  db: ProductSalesDbRow[],
  groupBy: ProductGroup,
  days: number,
): ProductReportRow[] {
  if (groupBy === 'product') {
    return db.map((r) =>
      finish(
        {
          key: r.product_id,
          label: r.name,
          sku: r.sku,
          brand: r.brand,
          categoryName: r.category_name,
          productCount: 1,
          listPriceKes: num(r.price_kes),
          isActive: r.is_active,
          unitsSold: num(r.units_sold),
          revenueKes: num(r.revenue_kes),
          orders: num(r.order_count),
          cancelledUnits: num(r.cancelled_units),
          refundedUnits: num(r.refunded_units),
          currentStock: num(r.current_stock),
          lastSoldAt: r.last_sold_at,
          costedUnits: num(r.costed_units),
          costedRevenueKes: num(r.costed_revenue_kes),
          rawCogsKes: num(r.cogs_kes),
        },
        days,
      ),
    );
  }

  const groups = new Map<string, RowBase>();
  for (const r of db) {
    const key =
      groupBy === 'brand'
        ? (r.brand?.trim() || NO_BRAND).toLowerCase()
        : (r.category_id ?? NO_CATEGORY);
    const label =
      groupBy === 'brand' ? r.brand?.trim() || NO_BRAND : (r.category_name ?? NO_CATEGORY);
    const g = groups.get(key) ?? {
      key,
      label,
      sku: null,
      brand: groupBy === 'brand' ? label : null,
      categoryName: groupBy === 'category' ? label : null,
      productCount: 0,
      listPriceKes: null,
      isActive: false,
      unitsSold: 0,
      revenueKes: 0,
      orders: 0,
      cancelledUnits: 0,
      refundedUnits: 0,
      currentStock: 0,
      lastSoldAt: null,
      costedUnits: 0,
      costedRevenueKes: 0,
      rawCogsKes: 0,
    };
    g.productCount += 1;
    g.isActive = g.isActive || r.is_active;
    g.unitsSold += num(r.units_sold);
    g.revenueKes += num(r.revenue_kes);
    g.orders += num(r.order_count);
    g.cancelledUnits += num(r.cancelled_units);
    g.refundedUnits += num(r.refunded_units);
    g.currentStock += num(r.current_stock);
    g.costedUnits += num(r.costed_units);
    g.costedRevenueKes += num(r.costed_revenue_kes);
    g.rawCogsKes += num(r.cogs_kes);
    if (r.last_sold_at && (!g.lastSoldAt || r.last_sold_at > g.lastSoldAt)) {
      g.lastSoldAt = r.last_sold_at;
    }
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => finish(g, days));
}

/** Rows matching `only` and the free-text `search`. */
export function filterProductRows(
  rows: ProductReportRow[],
  only: ProductOnly,
  search?: string,
): ProductReportRow[] {
  const term = search?.trim().toLowerCase();
  return rows.filter((r) => {
    if (only === 'sold' && r.unitsSold <= 0) return false;
    if (only === 'unsold' && r.unitsSold > 0) return false;
    if (only === 'never_sold' && !r.neverSold) return false;
    if (!term) return true;
    return [r.label, r.sku, r.brand, r.categoryName].some((f) => f?.toLowerCase().includes(term));
  });
}

const PRODUCT_SORT_KEY: Record<ProductSort, (r: ProductReportRow) => number | string | null> = {
  name: (r) => r.label.toLowerCase(),
  units: (r) => r.unitsSold,
  revenue: (r) => r.revenueKes,
  orders: (r) => r.orders,
  returns: (r) => r.cancelledUnits + r.refundedUnits,
  asp: (r) => r.avgSellingPriceKes,
  stock: (r) => r.currentStock,
  sellThrough: (r) => r.sellThroughPct,
  daysOfCover: (r) => r.daysOfCover,
  lastSold: (r) => r.lastSoldAt,
  margin: (r) => r.grossMarginKes,
  marginPct: (r) => r.grossMarginPct,
};

export function sortProductRows(
  rows: ProductReportRow[],
  sort: ProductSort,
  dir: SortDir,
): ProductReportRow[] {
  return sortRows(rows, PRODUCT_SORT_KEY[sort], dir, (r) => `${r.label}\u0000${r.key}`);
}

/** Top / bottom movers by units (bottom only considers rows that sold). */
export function movers(rows: ProductReportRow[], n = 5) {
  const sold = rows.filter((r) => r.unitsSold > 0);
  const tie = (r: ProductReportRow) => `${r.label}\u0000${r.key}`;
  return {
    topMovers: sortRows(sold, (r) => r.unitsSold, 'desc', tie).slice(0, n),
    bottomMovers: sortRows(sold, (r) => r.unitsSold, 'asc', tie).slice(0, n),
  };
}

export function summariseProducts(
  rows: ProductReportRow[],
  perProduct: ProductReportRow[],
): ProductReportSummary {
  const neverSold = perProduct.filter((r) => r.neverSold && r.isActive);
  // Summary margin re-derives from each row's costed subset; rows whose
  // margin is unknown contribute nothing to it (but do count toward coverage).
  const margin = marginFigures({
    unitsSold: rows.reduce((s, r) => s + r.unitsSold, 0),
    costedUnits: rows.reduce((s, r) => s + r.costedUnits, 0),
    costedRevenueKes: rows.reduce((s, r) => s + (r.grossMarginKes ?? 0) + (r.cogsKes ?? 0), 0),
    cogsKes: rows.reduce((s, r) => s + (r.cogsKes ?? 0), 0),
  });
  return {
    ...margin,
    unitsSold: rows.reduce((s, r) => s + r.unitsSold, 0),
    revenueKes: round2(rows.reduce((s, r) => s + r.revenueKes, 0)),
    cancelledUnits: rows.reduce((s, r) => s + r.cancelledUnits, 0),
    refundedUnits: rows.reduce((s, r) => s + r.refundedUnits, 0),
    currentStock: rows.reduce((s, r) => s + r.currentStock, 0),
    rowsSold: rows.filter((r) => r.unitsSold > 0).length,
    productsNeverSold: neverSold.length,
    neverSoldStockUnits: neverSold.reduce((s, r) => s + Math.max(r.currentStock, 0), 0),
  };
}

// ── R4 ───────────────────────────────────────────────────────────────────────

const branchKey = (id: string | null) => id ?? '__unattributed__';

/**
 * Join the current and previous period, compute AOV / shares / conversion,
 * and rank branches by revenue (Unattributed is listed but never ranked).
 */
export function buildBranchRows(
  current: BranchRevenueDbRow[],
  previous: BranchRevenueDbRow[],
): BranchReportRow[] {
  const prevByKey = new Map(previous.map((r) => [branchKey(r.branch_id), r]));

  const rows: BranchReportRow[] = current.map((r) => {
    const p = prevByKey.get(branchKey(r.branch_id));
    const revenue = round2(num(r.revenue_kes));
    const orders = num(r.order_count);
    const prevRevenue = round2(num(p?.revenue_kes));
    const appointments = num(r.appointments);
    const converted = num(r.converted_appointments);
    return {
      branchId: r.branch_id,
      branchName: r.branch_name,
      isActive: r.is_active,
      rank: null,
      previousRank: null,
      revenueKes: revenue,
      orders,
      units: num(r.units),
      aovKes: orders > 0 ? round2(revenue / orders) : 0,
      codRevenueKes: round2(num(r.cod_revenue_kes)),
      codOrders: num(r.cod_orders),
      onlineRevenueKes: round2(num(r.online_revenue_kes)),
      onlineOrders: num(r.online_orders),
      codSharePct: pct(num(r.cod_revenue_kes), revenue),
      appointments,
      appointmentsCompleted: num(r.appointments_completed),
      convertedAppointments: converted,
      conversionPct: pct(converted, appointments),
      previousRevenueKes: prevRevenue,
      previousOrders: num(p?.order_count),
      changePct: pctChange(revenue, prevRevenue),
    };
  });

  // Previous-period ranks over the branches present in the previous result.
  const prevBranches = previous.filter((r) => r.branch_id !== null);
  const prevRanks = competitionRanks(prevBranches.map((r) => num(r.revenue_kes)));
  const prevRankById = new Map(prevBranches.map((r, i) => [r.branch_id as string, prevRanks[i]]));

  const ranked = rows.filter((r) => r.branchId !== null);
  const ranks = competitionRanks(ranked.map((r) => r.revenueKes));
  ranked.forEach((r, i) => {
    r.rank = ranks[i];
    r.previousRank = prevRankById.get(r.branchId as string) ?? null;
  });
  return rows;
}

const BRANCH_SORT_KEY: Record<BranchSort, (r: BranchReportRow) => number | string | null> = {
  rank: (r) => r.rank,
  name: (r) => r.branchName.toLowerCase(),
  revenue: (r) => r.revenueKes,
  orders: (r) => r.orders,
  aov: (r) => r.aovKes,
  units: (r) => r.units,
  codShare: (r) => r.codSharePct,
  conversion: (r) => r.conversionPct,
  change: (r) => r.changePct,
};

export function defaultBranchDir(sort: BranchSort): SortDir {
  return sort === 'rank' || sort === 'name' ? 'asc' : 'desc';
}

export function sortBranchRows(
  rows: BranchReportRow[],
  sort: BranchSort,
  dir: SortDir,
): BranchReportRow[] {
  return sortRows(rows, BRANCH_SORT_KEY[sort], dir, (r) => r.branchName.toLowerCase());
}

export function branchTotals(rows: BranchReportRow[]): BranchReportTotals {
  const sum = (f: (r: BranchReportRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  const revenue = round2(sum((r) => r.revenueKes));
  const orders = sum((r) => r.orders);
  const prev = round2(sum((r) => r.previousRevenueKes));
  const appointments = sum((r) => r.appointments);
  const converted = sum((r) => r.convertedAppointments);
  return {
    revenueKes: revenue,
    orders,
    units: sum((r) => r.units),
    aovKes: orders > 0 ? round2(revenue / orders) : 0,
    codRevenueKes: round2(sum((r) => r.codRevenueKes)),
    onlineRevenueKes: round2(sum((r) => r.onlineRevenueKes)),
    appointments,
    convertedAppointments: converted,
    conversionPct: pct(converted, appointments),
    previousRevenueKes: prev,
    changePct: pctChange(revenue, prev),
  };
}
