import { Injectable } from '@nestjs/common';
import { csvDocument } from '../../common/csv';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { BranchCostsService, toCostEntry } from './branch-costs.service';
import type {
  BranchPnlQueryDto,
  BranchPnlResponse,
  BranchPnlRow,
  BranchPnlTotals,
} from './dto/branch-pnl.dto';
import {
  breakEven,
  breakEvenLabel,
  capexToDate,
  cumulativeOperatingProfit,
  investmentStart,
  monthlySeries,
  opexForRange,
  pct,
  periodPnl,
  roiPct,
  round2,
  type CostEntry,
  type SalesFigures,
} from './pnl-math';
import { resolveReportRange } from './report-math';

/** A row of `report_branch_pnl_sales` (0101). */
interface PnlSalesDbRow {
  branch_id: string | null;
  month: string | null;
  order_count: number | string;
  units_sold: number | string;
  revenue_incl_vat_kes: number | string;
  revenue_kes: number | string;
  costed_units: number | string;
  cogs_kes: number | string;
}

const RPC_PAGE = 1000;
const ROW_CAP = 20000;
const UNATTRIBUTED = '__unattributed__';

/**
 * SPEC-12 C: per-branch P&L, ROI and break-even. Sales come from
 * `report_branch_pnl_sales` (0101, same sale/refund rules and COGS as 0092);
 * costs from `branch_costs` (0100); the arithmetic is `pnl-math.ts`.
 *
 * Two reads of the sales function: the requested range (period P&L) and,
 * bucketed by Nairobi month, everything up to the end of the range (the
 * cumulative figures behind ROI and break-even).
 */
@Injectable()
export class BranchPnlService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly costs: BranchCostsService,
  ) {}

  async pnl(query: BranchPnlQueryDto): Promise<BranchPnlResponse> {
    const range = resolveReportRange(query);
    const [branches, costRows, period, monthly] = await Promise.all([
      this.branches(),
      this.costs.list(),
      this.sales(range.fromIso, range.toIso, false),
      this.sales(null, range.toIso, true),
    ]);

    const costsByBranch = new Map<string, CostEntry[]>();
    for (const c of costRows) {
      const list = costsByBranch.get(c.branchId) ?? [];
      list.push(toCostEntry(c));
      costsByBranch.set(c.branchId, list);
    }
    const periodByBranch = new Map(period.map((r) => [r.branch_id ?? UNATTRIBUTED, r]));
    const monthlyByBranch = new Map<string, PnlSalesDbRow[]>();
    for (const r of monthly) {
      const key = r.branch_id ?? UNATTRIBUTED;
      const list = monthlyByBranch.get(key) ?? [];
      list.push(r);
      monthlyByBranch.set(key, list);
    }

    const rows: BranchPnlRow[] = [];
    for (const b of branches) {
      const costs = costsByBranch.get(b.id) ?? [];
      const sales = periodByBranch.get(b.id);
      if (!b.is_active && !sales && costs.length === 0) continue;
      rows.push(
        this.row(b.id, b.name, b.is_active, sales, monthlyByBranch.get(b.id) ?? [], costs, range),
      );
    }
    const unattributed = periodByBranch.get(UNATTRIBUTED);
    if (unattributed) {
      rows.push(this.row(null, 'Unattributed', true, unattributed, [], [], range));
    }

    const totals: BranchPnlTotals = {
      revenueInclVatKes: round2(rows.reduce((s, r) => s + r.revenueInclVatKes, 0)),
      revenueKes: round2(rows.reduce((s, r) => s + r.revenueKes, 0)),
      cogsKes: round2(rows.reduce((s, r) => s + r.cogsKes, 0)),
      grossMarginKes: round2(rows.reduce((s, r) => s + r.grossMarginKes, 0)),
      opexKes: round2(rows.reduce((s, r) => s + r.opexKes, 0)),
      operatingProfitKes: round2(rows.reduce((s, r) => s + r.operatingProfitKes, 0)),
      capexToDateKes: round2(rows.reduce((s, r) => s + r.capexToDateKes, 0)),
    };

    return {
      period: { from: range.from, to: range.to, days: range.days },
      hasCostData: costRows.length > 0,
      totals,
      items: rows,
    };
  }

  async pnlCsv(query: BranchPnlQueryDto): Promise<string> {
    const report = await this.pnl(query);
    const header = [
      'Branch',
      'Orders',
      'Units sold',
      'Revenue incl. VAT (KES)',
      'Revenue excl. VAT, net of refunds (KES)',
      'COGS (KES)',
      'Cost coverage %',
      'Gross margin (KES)',
      'Gross margin %',
      'Opex (KES)',
      'Operating profit (KES)',
      'Operating margin %',
      'Capex to date (KES)',
      'Investment start',
      'Cumulative operating profit (KES)',
      'ROI %',
      'Avg monthly operating profit, last 3 complete months (KES)',
      'Payback (months)',
      'Months to break-even',
      'Estimated break-even month',
      'Break-even',
    ];
    return csvDocument(
      header,
      report.items.map((r) => [
        r.branchName,
        r.orders,
        r.unitsSold,
        r.revenueInclVatKes.toFixed(2),
        r.revenueKes.toFixed(2),
        r.cogsKes.toFixed(2),
        r.costCoveragePct,
        r.grossMarginKes.toFixed(2),
        r.grossMarginPct,
        r.opexKes.toFixed(2),
        r.operatingProfitKes.toFixed(2),
        r.operatingMarginPct,
        r.capexToDateKes.toFixed(2),
        r.investmentStart,
        r.cumulativeOperatingProfitKes.toFixed(2),
        r.roiPct,
        r.breakEven.avgMonthlyOperatingProfitKes?.toFixed(2),
        r.breakEven.paybackMonths,
        r.breakEven.monthsRemaining,
        r.breakEven.estimatedMonth?.slice(0, 7),
        r.branchId === null ? '' : breakEvenLabel(r.breakEven),
      ]),
    );
  }

  private row(
    branchId: string | null,
    branchName: string,
    isActive: boolean,
    sales: PnlSalesDbRow | undefined,
    monthly: PnlSalesDbRow[],
    costs: CostEntry[],
    range: { from: string; to: string },
  ): BranchPnlRow {
    const unitsSold = Number(sales?.units_sold ?? 0);
    const costedUnits = Number(sales?.costed_units ?? 0);
    const p = periodPnl(
      { revenueKes: Number(sales?.revenue_kes ?? 0), cogsKes: Number(sales?.cogs_kes ?? 0) },
      opexForRange(costs, range.from, range.to),
    );

    const byMonth = new Map<string, SalesFigures>(
      monthly
        .filter((m) => m.month)
        .map((m) => [
          String(m.month).slice(0, 10),
          { revenueKes: Number(m.revenue_kes), cogsKes: Number(m.cogs_kes) },
        ]),
    );
    // Cumulative figures start at the first cost entry (the investment); a
    // branch with no costs starts at its first sale.
    const firstSaleMonth = [...byMonth.keys()].sort()[0] ?? null;
    const start = investmentStart(costs) ?? firstSaleMonth;
    const series = start && start <= range.to ? monthlySeries(start, range.to, byMonth, costs) : [];
    const cumulative = cumulativeOperatingProfit(series);
    const capex = capexToDate(costs, range.to);

    return {
      branchId,
      branchName,
      isActive,
      hasCostData: costs.length > 0,
      orders: Number(sales?.order_count ?? 0),
      unitsSold,
      revenueInclVatKes: round2(Number(sales?.revenue_incl_vat_kes ?? 0)),
      ...p,
      costedUnits,
      costCoveragePct: pct(costedUnits, unitsSold),
      capexToDateKes: capex,
      investmentStart: investmentStart(costs),
      cumulativeOperatingProfitKes: cumulative,
      roiPct: roiPct(cumulative, capex),
      breakEven: breakEven(capex, cumulative, series),
    };
  }

  private async branches() {
    const { data, error } = await this.supabase.client
      .from('branches')
      .select('id, name, is_active')
      .order('name')
      .returns<{ id: string; name: string; is_active: boolean }[]>();
    if (error) throw toHttpException(error);
    return data ?? [];
  }

  private async sales(
    fromIso: string | null,
    toIso: string,
    byMonth: boolean,
  ): Promise<PnlSalesDbRow[]> {
    const out: PnlSalesDbRow[] = [];
    for (let offset = 0; offset < ROW_CAP; offset += RPC_PAGE) {
      const { data, error } = await this.supabase.client
        .rpc('report_branch_pnl_sales', { p_from: fromIso, p_to: toIso, p_by_month: byMonth })
        .range(offset, offset + RPC_PAGE - 1);
      if (error) throw toHttpException(error);
      const batch = (data ?? []) as PnlSalesDbRow[];
      out.push(...batch);
      if (batch.length < RPC_PAGE) break;
    }
    return out;
  }
}
