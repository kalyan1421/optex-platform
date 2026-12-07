/**
 * Response shapes for the CR-01 R3/R4 report endpoints. Mirrored in
 * `packages/api-client/src/reports-types.ts` — change both together.
 */
import type {
  BranchSort,
  ProductGroup,
  ProductOnly,
  ProductSort,
  SortDir,
} from './report-query.dto';

export interface ReportPeriod {
  /** Inclusive first day, `YYYY-MM-DD` (Africa/Nairobi). */
  from: string;
  /** Inclusive last day, `YYYY-MM-DD`. */
  to: string;
  days: number;
}

/** One product (or brand / category, per `groupBy`). */
export interface ProductReportRow {
  /** Product id, brand name or category id — stable within one `groupBy`. */
  key: string;
  label: string;
  sku: string | null;
  brand: string | null;
  categoryName: string | null;
  /** Products in the group (1 for `groupBy=product`). */
  productCount: number;
  /** List price today (product rows only). */
  listPriceKes: number | null;
  isActive: boolean;
  unitsSold: number;
  /**
   * Line revenue, quantity × unit price (frame + lens), KES. EXCLUDES VAT
   * (place_order adds 16% on top), is before promo discounts, and is net of
   * recorded refunds (0092: scaled by 1 − refunded ÷ order total).
   */
  revenueKes: number;
  /** Orders containing the product. For groups, summed across products. */
  orders: number;
  /** Units on orders cancelled in the range (not refunded). */
  cancelledUnits: number;
  /** Units on orders refunded in the range. */
  refundedUnits: number;
  /** (cancelled + refunded) / (sold + cancelled + refunded), %, or null. */
  returnRatePct: number | null;
  avgSellingPriceKes: number | null;
  /** Units on hand now (the selected branch, or all branches). */
  currentStock: number;
  sellThroughPct: number | null;
  daysOfCover: number | null;
  /** Latest counted sale up to the end of the range (ever, not only in range). */
  lastSoldAt: string | null;
  neverSold: boolean;
  /**
   * Wave 4 margin (0092). Revenue is net of refunds. Cost is known only for
   * units received through a GRN; margin covers those units alone and is
   * `null` when none has a cost (never estimated).
   */
  costedUnits: number;
  /** costedUnits / unitsSold, %, or null with no sales. */
  costCoveragePct: number | null;
  /** Cost of the costed units sold, KES. */
  cogsKes: number | null;
  /** Net revenue of the costed units minus their cost, KES. */
  grossMarginKes: number | null;
  /** grossMarginKes / net revenue of the costed units, %. */
  grossMarginPct: number | null;
}

export interface ProductReportSummary {
  unitsSold: number;
  revenueKes: number;
  cancelledUnits: number;
  refundedUnits: number;
  currentStock: number;
  /** Rows (per groupBy) with at least one sale in the range. */
  rowsSold: number;
  /** Active products never sold (always counted per product). */
  productsNeverSold: number;
  /** Never-sold products still holding stock — the dead-stock candidates. */
  neverSoldStockUnits: number;
  costedUnits: number;
  costCoveragePct: number | null;
  cogsKes: number | null;
  grossMarginKes: number | null;
  grossMarginPct: number | null;
}

export interface ProductReportResponse {
  period: ReportPeriod;
  branchId: string | null;
  /** True when the caller is branch-scoped and `branchId` was forced. */
  scoped: boolean;
  groupBy: ProductGroup;
  sort: ProductSort;
  dir: SortDir;
  only: ProductOnly;
  page: number;
  pageSize: number;
  total: number;
  summary: ProductReportSummary;
  /** Five best rows by units sold in the range. */
  topMovers: ProductReportRow[];
  /** Five weakest rows that sold at least once in the range. */
  bottomMovers: ProductReportRow[];
  items: ProductReportRow[];
}

export interface BranchReportRow {
  /** `null` for the "Unattributed" row (orders with no fulfilling branch). */
  branchId: string | null;
  branchName: string;
  isActive: boolean;
  /** Rank by revenue among branches (1 = highest); null for Unattributed. */
  rank: number | null;
  previousRank: number | null;
  revenueKes: number;
  orders: number;
  units: number;
  aovKes: number;
  codRevenueKes: number;
  codOrders: number;
  onlineRevenueKes: number;
  onlineOrders: number;
  /** COD share of revenue, %, or null with no revenue. */
  codSharePct: number | null;
  /** Non-cancelled appointments scheduled in the range. */
  appointments: number;
  appointmentsCompleted: number;
  convertedAppointments: number;
  conversionPct: number | null;
  previousRevenueKes: number;
  previousOrders: number;
  /** Revenue change vs the previous equal period, %, or null with no previous revenue. */
  changePct: number | null;
}

export interface BranchReportTotals {
  revenueKes: number;
  orders: number;
  units: number;
  aovKes: number;
  codRevenueKes: number;
  onlineRevenueKes: number;
  appointments: number;
  convertedAppointments: number;
  conversionPct: number | null;
  previousRevenueKes: number;
  changePct: number | null;
}

export interface BranchReportResponse {
  period: ReportPeriod;
  previousPeriod: ReportPeriod;
  conversionDays: number;
  /** True when the caller is branch-scoped and only sees their own branch. */
  scoped: boolean;
  /** Branches ranked (excludes Unattributed). */
  rankedBranches: number;
  sort: BranchSort;
  dir: SortDir;
  totals: BranchReportTotals;
  items: BranchReportRow[];
}
