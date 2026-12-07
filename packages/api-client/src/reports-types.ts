/**
 * CR-01 R3 (product analysis) + R4 (branch revenue ranking) report types.
 * Mirrors `apps/api/src/modules/reports/dto/report-*.dto.ts` — change both.
 *
 * Dates are inclusive `YYYY-MM-DD` calendar days in Africa/Nairobi.
 */

export type ReportSortDir = 'asc' | 'desc';
export type ProductReportGroup = 'product' | 'brand' | 'category';
export type ProductReportSort =
  | 'name'
  | 'units'
  | 'revenue'
  | 'orders'
  | 'returns'
  | 'asp'
  | 'stock'
  | 'sellThrough'
  | 'daysOfCover'
  | 'lastSold'
  | 'margin'
  | 'marginPct';
export type ProductReportOnly = 'all' | 'sold' | 'unsold' | 'never_sold';
export type BranchReportSort =
  | 'rank'
  | 'name'
  | 'revenue'
  | 'orders'
  | 'aov'
  | 'units'
  | 'codShare'
  | 'conversion'
  | 'change';

export interface ReportPeriod {
  from: string;
  to: string;
  days: number;
}

export interface ProductReportQuery {
  from?: string;
  to?: string;
  /** Ignored for branch-scoped staff (always their own branch). */
  branchId?: string;
  groupBy?: ProductReportGroup;
  sort?: ProductReportSort;
  dir?: ReportSortDir;
  only?: ProductReportOnly;
  search?: string;
  page?: number;
  /** 1–200, default 50. */
  pageSize?: number;
}

export interface ProductReportRow {
  key: string;
  label: string;
  sku: string | null;
  brand: string | null;
  categoryName: string | null;
  productCount: number;
  listPriceKes: number | null;
  isActive: boolean;
  unitsSold: number;
  /** Line revenue, quantity × unit price (frame + lens): excl. VAT, before promo discounts. */
  revenueKes: number;
  orders: number;
  cancelledUnits: number;
  refundedUnits: number;
  returnRatePct: number | null;
  avgSellingPriceKes: number | null;
  currentStock: number;
  sellThroughPct: number | null;
  daysOfCover: number | null;
  lastSoldAt: string | null;
  neverSold: boolean;
  /**
   * Wave 4 margin. Revenue is net of refunds. Cost is known only for units
   * received through a GRN; margin covers those units alone and is null when
   * none has a cost (never estimated).
   */
  costedUnits: number;
  costCoveragePct: number | null;
  cogsKes: number | null;
  grossMarginKes: number | null;
  grossMarginPct: number | null;
}

export interface ProductReportSummary {
  unitsSold: number;
  revenueKes: number;
  cancelledUnits: number;
  refundedUnits: number;
  currentStock: number;
  rowsSold: number;
  productsNeverSold: number;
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
  scoped: boolean;
  groupBy: ProductReportGroup;
  sort: ProductReportSort;
  dir: ReportSortDir;
  only: ProductReportOnly;
  page: number;
  pageSize: number;
  total: number;
  summary: ProductReportSummary;
  topMovers: ProductReportRow[];
  bottomMovers: ProductReportRow[];
  items: ProductReportRow[];
}

export interface BranchReportQuery {
  from?: string;
  to?: string;
  sort?: BranchReportSort;
  dir?: ReportSortDir;
  /** 0–180, default 30. */
  conversionDays?: number;
}

export interface BranchReportRow {
  /** `null` = the "Unattributed" row (orders with no fulfilling branch). */
  branchId: string | null;
  branchName: string;
  isActive: boolean;
  rank: number | null;
  previousRank: number | null;
  /** Order totals: after discounts, incl. 16% VAT and delivery. */
  revenueKes: number;
  orders: number;
  units: number;
  aovKes: number;
  codRevenueKes: number;
  codOrders: number;
  onlineRevenueKes: number;
  onlineOrders: number;
  codSharePct: number | null;
  appointments: number;
  appointmentsCompleted: number;
  convertedAppointments: number;
  conversionPct: number | null;
  previousRevenueKes: number;
  previousOrders: number;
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
  scoped: boolean;
  rankedBranches: number;
  sort: BranchReportSort;
  dir: ReportSortDir;
  totals: BranchReportTotals;
  items: BranchReportRow[];
}
