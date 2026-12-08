/**
 * Branch P&L, ROI and break-even arithmetic (SPEC-12 C). Pure — no Nest, no
 * Supabase — so it is unit-tested directly (test/unit/branch-pnl.spec.ts).
 *
 * Inputs are the sales aggregate from `report_branch_pnl_sales` (0101) and
 * the cost rows from `branch_costs` (0100). Dates are inclusive Nairobi
 * calendar days (`YYYY-MM-DD`); months are `YYYY-MM-01`.
 *
 * Definitions:
 *   * gross margin       = revenue (excl. VAT, net of refunds) − COGS
 *   * opex in a range    = one-off opex dated in the range + recurring monthly
 *                          opex pro-rated by day (each day costs
 *                          amount ÷ days in that calendar month)
 *   * operating profit   = gross margin − opex
 *   * capex to date      = capex dated on or before the end of the range
 *   * cumulative op. profit = operating profit from the branch's first cost
 *                          entry (the start of the investment) to the end of
 *                          the range, month by month
 *   * ROI %              = cumulative operating profit ÷ capex to date × 100
 *   * break-even         = capex ÷ average monthly operating profit over the
 *                          last (up to) 3 complete months; "not yet
 *                          profitable" when that average is ≤ 0.
 */

export type CostKind = 'capex' | 'opex';

export interface CostEntry {
  kind: CostKind;
  amountKes: number;
  /** YYYY-MM-DD */
  incurredOn: string;
  recurringMonthly: boolean;
  /** YYYY-MM-DD inclusive, recurring rows only; null = still running. */
  endsOn: string | null;
}

export interface SalesFigures {
  revenueKes: number;
  cogsKes: number;
}

export interface MonthPnl {
  /** YYYY-MM-01 */
  month: string;
  revenueKes: number;
  cogsKes: number;
  opexKes: number;
  operatingProfitKes: number;
  /** False for the month containing the range end when it ends before month-end. */
  complete: boolean;
}

export type BreakEvenStatus =
  | 'no_capex'
  | 'recovered'
  | 'insufficient_data'
  | 'not_yet_profitable'
  | 'estimate';

export interface BreakEven {
  status: BreakEvenStatus;
  /** Months the average monthly operating profit is taken over (0–3). */
  basisMonths: number;
  /** Average monthly operating profit over `basisMonths`, KES; null with no complete month. */
  avgMonthlyOperatingProfitKes: number | null;
  /** capex ÷ average monthly operating profit — total payback period, months. */
  paybackMonths: number | null;
  /** (capex − cumulative operating profit) ÷ average, months still to go. */
  monthsRemaining: number | null;
  /** YYYY-MM-01 of the month the branch is expected to break even. */
  estimatedMonth: string | null;
}

export const BREAK_EVEN_WINDOW_MONTHS = 3;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const round1 = (n: number) => Math.round(n * 10) / 10;

/** `part ÷ whole × 100`, 1 dp, or null when `whole` is not positive. */
export function pct(part: number, whole: number): number | null {
  return whole > 0 ? round1((part / whole) * 100) : null;
}

const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** `YYYY-MM-01` of a date. */
export function monthOf(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/** Days in the calendar month of `date`. */
export function daysInMonth(date: string): number {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Last day (`YYYY-MM-DD`) of the month of `date`. */
export function monthEnd(date: string): string {
  return `${date.slice(0, 8)}${String(daysInMonth(date)).padStart(2, '0')}`;
}

/** First day of the month `n` months after the month of `date`. */
export function addMonths(date: string, n: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + n;
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}

const maxDate = (a: string, b: string) => (a > b ? a : b);
const minDate = (a: string, b: string) => (a < b ? a : b);

/**
 * Opex charged in `[from, to]` (inclusive dates). One-off opex counts when
 * dated in the range; recurring monthly opex is pro-rated by day over the
 * part of its run that falls in the range. Capex is ignored.
 */
export function opexForRange(costs: CostEntry[], from: string, to: string): number {
  let total = 0;
  for (const c of costs) {
    if (c.kind !== 'opex') continue;
    if (!c.recurringMonthly) {
      if (c.incurredOn >= from && c.incurredOn <= to) total += c.amountKes;
      continue;
    }
    const start = maxDate(from, c.incurredOn);
    const end = minDate(to, c.endsOn ?? to);
    if (start > end) continue;
    // Walk month segments: each day of a month costs amount ÷ days in it.
    let segStart = start;
    while (segStart <= end) {
      const segEnd = minDate(monthEnd(segStart), end);
      const days = Math.round((dayMs(segEnd) - dayMs(segStart)) / MS_PER_DAY) + 1;
      total += (c.amountKes * days) / daysInMonth(segStart);
      segStart = isoOf(dayMs(segEnd) + MS_PER_DAY);
    }
  }
  return round2(total);
}

/** Capex dated on or before `to`. */
export function capexToDate(costs: CostEntry[], to: string): number {
  return round2(
    costs
      .filter((c) => c.kind === 'capex' && c.incurredOn <= to)
      .reduce((s, c) => s + c.amountKes, 0),
  );
}

/** Earliest `incurredOn` of any cost, or null with none. */
export function investmentStart(costs: CostEntry[]): string | null {
  return costs.reduce<string | null>(
    (min, c) => (min === null || c.incurredOn < min ? c.incurredOn : min),
    null,
  );
}

/** Period P&L lines for one branch. */
export function periodPnl(sales: SalesFigures, opexKes: number) {
  const revenueKes = round2(sales.revenueKes);
  const cogsKes = round2(sales.cogsKes);
  const grossMarginKes = round2(revenueKes - cogsKes);
  const operatingProfitKes = round2(grossMarginKes - opexKes);
  return {
    revenueKes,
    cogsKes,
    grossMarginKes,
    grossMarginPct: pct(grossMarginKes, revenueKes),
    opexKes: round2(opexKes),
    operatingProfitKes,
    operatingMarginPct: pct(operatingProfitKes, revenueKes),
  };
}

/**
 * Month-by-month operating profit from the month of `start` to the month of
 * `to`. `sales` is keyed by `YYYY-MM-01`. Opex for each month covers its
 * first day to its last day, or to `to` for the final, possibly partial,
 * month (which is flagged `complete: false`).
 */
export function monthlySeries(
  start: string,
  to: string,
  sales: Map<string, SalesFigures>,
  costs: CostEntry[],
): MonthPnl[] {
  const out: MonthPnl[] = [];
  const last = monthOf(to);
  for (let m = monthOf(start); m <= last; m = addMonths(m, 1)) {
    const end = minDate(monthEnd(m), to);
    const s = sales.get(m) ?? { revenueKes: 0, cogsKes: 0 };
    const opexKes = opexForRange(costs, m, end);
    out.push({
      month: m,
      revenueKes: round2(s.revenueKes),
      cogsKes: round2(s.cogsKes),
      opexKes,
      operatingProfitKes: round2(s.revenueKes - s.cogsKes - opexKes),
      complete: end === monthEnd(m),
    });
  }
  return out;
}

/** Sum of operating profit over a series. */
export function cumulativeOperatingProfit(series: MonthPnl[]): number {
  return round2(series.reduce((s, m) => s + m.operatingProfitKes, 0));
}

/** ROI %, 1 dp: cumulative operating profit ÷ capex. Null without capex. */
export function roiPct(cumulativeOperatingProfitKes: number, capexKes: number): number | null {
  return pct(cumulativeOperatingProfitKes, capexKes);
}

/**
 * Break-even estimate. The average is over the last (up to)
 * `BREAK_EVEN_WINDOW_MONTHS` COMPLETE months of the series, so a half-month
 * at the end of the range does not drag it down.
 */
export function breakEven(
  capexKes: number,
  cumulativeOperatingProfitKes: number,
  series: MonthPnl[],
  windowMonths: number = BREAK_EVEN_WINDOW_MONTHS,
): BreakEven {
  const basis = series.filter((m) => m.complete).slice(-windowMonths);
  const avg = basis.length
    ? round2(basis.reduce((s, m) => s + m.operatingProfitKes, 0) / basis.length)
    : null;
  const base = {
    basisMonths: basis.length,
    avgMonthlyOperatingProfitKes: avg,
    paybackMonths: null,
    monthsRemaining: null,
    estimatedMonth: null,
  };
  if (!(capexKes > 0)) return { status: 'no_capex', ...base };
  if (cumulativeOperatingProfitKes >= capexKes) {
    return { ...base, status: 'recovered', monthsRemaining: 0 };
  }
  if (avg === null) return { status: 'insufficient_data', ...base };
  if (avg <= 0) return { status: 'not_yet_profitable', ...base };
  const remaining = (capexKes - cumulativeOperatingProfitKes) / avg;
  const lastMonth = series.length ? series[series.length - 1].month : null;
  return {
    ...base,
    status: 'estimate',
    paybackMonths: round1(capexKes / avg),
    monthsRemaining: round1(remaining),
    estimatedMonth: lastMonth ? addMonths(lastMonth, Math.ceil(remaining)) : null,
  };
}

/** Human label for a break-even result (CSV and UI). */
export function breakEvenLabel(b: BreakEven): string {
  switch (b.status) {
    case 'no_capex':
      return 'No capex recorded';
    case 'recovered':
      return 'Capex recovered';
    case 'insufficient_data':
      return 'Not enough data (no complete month)';
    case 'not_yet_profitable':
      return 'Not yet profitable';
    case 'estimate':
      return `~${b.paybackMonths} months (${b.monthsRemaining} to go)`;
  }
}
