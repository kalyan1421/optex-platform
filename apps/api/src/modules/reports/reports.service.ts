import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { csvDocument } from '../../common/csv';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import type { BranchReportQueryDto, ProductReportQueryDto } from './dto/report-query.dto';
import type {
  BranchReportResponse,
  ProductReportResponse,
  ReportPeriod,
} from './dto/report-response.dto';
import { paginate, previousPeriod, resolveReportRange, type ReportRange } from './report-math';
import {
  branchTotals,
  buildBranchRows,
  buildProductRows,
  defaultBranchDir,
  filterProductRows,
  movers,
  sortBranchRows,
  sortProductRows,
  summariseProducts,
  type BranchRevenueDbRow,
  type ProductSalesDbRow,
} from './report-rows';

/** PostgREST hands back at most this many rows per request (db-max-rows). */
const RPC_PAGE = 1000;
/** Upper bound on rows read from one report function — and on CSV size. */
const ROW_CAP = 10000;

const period = (r: ReportRange): ReportPeriod => ({ from: r.from, to: r.to, days: r.days });

/**
 * CR-01 R3 (product analysis) + R4 (branch revenue ranking).
 *
 * The aggregation is SQL (`report_product_sales`, `report_branch_revenue`,
 * migration 0062); this service applies branch scope, then groups, sorts,
 * ranks and paginates in TypeScript (report-rows.ts). One read of the
 * catalogue per request — even a few thousand SKUs is a small payload, and
 * it lets the summary, movers and never-sold counts come from the same rows
 * as the table.
 *
 * Branch scope follows the other scoped surfaces: a caller whose JWT carries
 * `branch_id` sees only that branch, whatever they ask for.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly supabase: SupabaseService) {}

  // ── R3 ─────────────────────────────────────────────────────────────────────

  async products(query: ProductReportQueryDto, user: AuthUser): Promise<ProductReportResponse> {
    const { range, branchId, scoped, rows, grouped, perProduct, groupBy, sort, dir, only } =
      await this.productRows(query, user);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    // Movers and summary describe the whole (unfiltered) report, not the page.
    return {
      period: period(range),
      branchId,
      scoped,
      groupBy,
      sort,
      dir,
      only,
      page,
      pageSize,
      total: rows.length,
      summary: summariseProducts(grouped, perProduct),
      ...movers(grouped),
      items: paginate(rows, page, pageSize),
    };
  }

  async productsCsv(query: ProductReportQueryDto, user: AuthUser): Promise<string> {
    const { rows, groupBy } = await this.productRows(query, user);
    const header = [
      groupBy === 'product' ? 'Product' : groupBy === 'brand' ? 'Brand' : 'Category',
      'SKU',
      'Brand',
      'Category',
      'Products',
      'Units sold',
      // Line prices exclude VAT (place_order adds 16% on top), are pre-discount,
      // and are net of recorded refunds (0092).
      'Net revenue excl. VAT (KES)',
      'Orders',
      'Cancelled units',
      'Refunded units',
      'Return rate %',
      'Avg selling price (KES)',
      'List price (KES)',
      'Current stock',
      'Sell-through %',
      'Days of cover',
      'Last sold',
      'Never sold',
      'Units with known cost',
      'Cost coverage %',
      'COGS (KES, known-cost units)',
      'Gross margin (KES, known-cost units)',
      'Gross margin %',
    ];
    return csvDocument(
      header,
      rows.map((r) => [
        r.label,
        r.sku,
        r.brand,
        r.categoryName,
        r.productCount,
        r.unitsSold,
        r.revenueKes.toFixed(2),
        r.orders,
        r.cancelledUnits,
        r.refundedUnits,
        r.returnRatePct,
        r.avgSellingPriceKes?.toFixed(2),
        r.listPriceKes?.toFixed(2),
        r.currentStock,
        r.sellThroughPct,
        r.daysOfCover,
        r.lastSoldAt,
        r.neverSold ? 'yes' : 'no',
        r.costedUnits,
        r.costCoveragePct,
        r.cogsKes?.toFixed(2),
        r.grossMarginKes?.toFixed(2),
        r.grossMarginPct,
      ]),
    );
  }

  private async productRows(query: ProductReportQueryDto, user: AuthUser) {
    const range = resolveReportRange(query);
    const scoped = !!user.branchId;
    const branchId = user.branchId ?? query.branchId ?? null;
    const groupBy = query.groupBy ?? 'product';
    const sort = query.sort ?? 'revenue';
    const dir = query.dir ?? (sort === 'name' ? 'asc' : 'desc');
    const only = query.only ?? 'all';

    const db = await this.rpcAll<ProductSalesDbRow>('report_product_sales', {
      p_from: range.fromIso,
      p_to: range.toIso,
      p_branch_id: branchId,
    });
    const perProduct = buildProductRows(db, 'product', range.days);
    const grouped = groupBy === 'product' ? perProduct : buildProductRows(db, groupBy, range.days);
    const rows = sortProductRows(filterProductRows(grouped, only, query.search), sort, dir);
    return { range, branchId, scoped, rows, grouped, perProduct, groupBy, sort, dir, only };
  }

  // ── R4 ─────────────────────────────────────────────────────────────────────

  async branches(query: BranchReportQueryDto, user: AuthUser): Promise<BranchReportResponse> {
    const range = resolveReportRange(query);
    const prev = previousPeriod(range);
    const conversionDays = query.conversionDays ?? 30;
    const sort = query.sort ?? 'rank';
    const dir = query.dir ?? defaultBranchDir(sort);

    const [current, previous] = await Promise.all([
      this.rpcAll<BranchRevenueDbRow>('report_branch_revenue', {
        p_from: range.fromIso,
        p_to: range.toIso,
        p_conversion_days: conversionDays,
      }),
      this.rpcAll<BranchRevenueDbRow>('report_branch_revenue', {
        p_from: prev.fromIso,
        p_to: prev.toIso,
        p_conversion_days: conversionDays,
      }),
    ]);

    // Rank across every branch first, then narrow — a branch manager sees
    // their own row with its true rank, and nothing about the others.
    let rows = buildBranchRows(current, previous);
    const rankedBranches = rows.filter((r) => r.branchId !== null).length;
    const scoped = !!user.branchId;
    if (scoped) rows = rows.filter((r) => r.branchId === user.branchId);

    return {
      period: period(range),
      previousPeriod: period(prev),
      conversionDays,
      scoped,
      rankedBranches,
      sort,
      dir,
      totals: branchTotals(rows),
      items: sortBranchRows(rows, sort, dir),
    };
  }

  async branchesCsv(query: BranchReportQueryDto, user: AuthUser): Promise<string> {
    const report = await this.branches(query, user);
    const header = [
      'Rank',
      'Branch',
      // Order totals: after discounts, including VAT and delivery.
      'Revenue incl. VAT (KES)',
      'Orders',
      'AOV (KES)',
      'Units',
      'COD revenue (KES)',
      'COD orders',
      'Online revenue (KES)',
      'Online orders',
      'COD share %',
      'Appointments',
      'Appointments completed',
      'Converted appointments',
      'Conversion %',
      `Previous revenue (KES) ${report.previousPeriod.from}..${report.previousPeriod.to}`,
      'Change %',
      'Previous rank',
    ];
    return csvDocument(
      header,
      report.items.map((r) => [
        r.rank,
        r.branchName,
        r.revenueKes.toFixed(2),
        r.orders,
        r.aovKes.toFixed(2),
        r.units,
        r.codRevenueKes.toFixed(2),
        r.codOrders,
        r.onlineRevenueKes.toFixed(2),
        r.onlineOrders,
        r.codSharePct,
        r.appointments,
        r.appointmentsCompleted,
        r.convertedAppointments,
        r.conversionPct,
        r.previousRevenueKes.toFixed(2),
        r.changePct,
        r.previousRank,
      ]),
    );
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  /** Read every row of a set-returning RPC, past PostgREST's per-request cap. */
  private async rpcAll<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
    const out: T[] = [];
    for (let offset = 0; offset < ROW_CAP; offset += RPC_PAGE) {
      const { data, error } = await this.supabase.client
        .rpc(fn, args)
        .range(offset, offset + RPC_PAGE - 1);
      if (error) throw toHttpException(error);
      const batch = (data ?? []) as T[];
      out.push(...batch);
      if (batch.length < RPC_PAGE) break;
    }
    return out;
  }
}
