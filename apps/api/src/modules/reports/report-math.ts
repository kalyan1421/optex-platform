import { BadRequestException } from '@nestjs/common';

/**
 * Pure range / period / ranking helpers for the CR-01 R3 + R4 reports.
 * Kept free of Nest/Supabase so the arithmetic is unit-tested directly
 * (test/unit/reports.spec.ts).
 *
 * Dates are business days in Kenya: the admin picks inclusive calendar dates
 * and a day runs Africa/Nairobi midnight to midnight (UTC+3, no DST), so a
 * sale at 01:00 EAT on the 2nd belongs to the 2nd, not to the 1st as a UTC
 * cut-off would say.
 */

export const NAIROBI_OFFSET = '+03:00';
const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Longest range one request may cover (days, inclusive). */
export const MAX_REPORT_DAYS = 366;
/** Range used when `from`/`to` are omitted: the last 30 days including today. */
export const DEFAULT_REPORT_DAYS = 30;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ReportRange {
  /** Inclusive first calendar day (`YYYY-MM-DD`). */
  from: string;
  /** Inclusive last calendar day (`YYYY-MM-DD`). */
  to: string;
  /** Number of calendar days covered (≥ 1). */
  days: number;
  /** Instant the range starts (Nairobi midnight of `from`), ISO UTC. */
  fromIso: string;
  /** Instant just after the range (Nairobi midnight after `to`), ISO UTC — exclusive. */
  toIso: string;
}

/** `true` for a real calendar date in `YYYY-MM-DD` form (rejects 2026-02-30). */
export function isCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Today's calendar date in Nairobi. */
export function nairobiToday(now: Date = new Date()): string {
  return new Date(now.getTime() + NAIROBI_OFFSET_MS).toISOString().slice(0, 10);
}

/** Add whole days to a `YYYY-MM-DD` date. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Inclusive day count between two `YYYY-MM-DD` dates. */
export function dayCount(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY) + 1
  );
}

/** The UTC instant of Nairobi midnight at the start of `date`. */
export function nairobiMidnightIso(date: string): string {
  return new Date(`${date}T00:00:00${NAIROBI_OFFSET}`).toISOString();
}

function build(from: string, to: string): ReportRange {
  return {
    from,
    to,
    days: dayCount(from, to),
    fromIso: nairobiMidnightIso(from),
    toIso: nairobiMidnightIso(addDays(to, 1)),
  };
}

/**
 * Resolve the requested range. Either bound may be omitted: no `to` means
 * today; no `from` means 30 days ending at `to`. Rejects a reversed or
 * over-long range with a stable `code`.
 */
export function resolveReportRange(
  query: { from?: string; to?: string },
  now: Date = new Date(),
): ReportRange {
  for (const [key, value] of [
    ['from', query.from],
    ['to', query.to],
  ] as const) {
    if (value !== undefined && !isCalendarDate(value)) {
      throw new BadRequestException({
        code: 'INVALID_DATE',
        message: `${key} must be a calendar date (YYYY-MM-DD)`,
      });
    }
  }
  const to = query.to ?? nairobiToday(now);
  const from = query.from ?? addDays(to, -(DEFAULT_REPORT_DAYS - 1));
  if (from > to) {
    throw new BadRequestException({
      code: 'INVALID_RANGE',
      message: 'from must be on or before to',
    });
  }
  const days = dayCount(from, to);
  if (days > MAX_REPORT_DAYS) {
    throw new BadRequestException({
      code: 'RANGE_TOO_LONG',
      message: `A report can cover at most ${MAX_REPORT_DAYS} days`,
    });
  }
  return build(from, to);
}

/** The equal-length period that ends the day before `range` starts. */
export function previousPeriod(range: ReportRange): ReportRange {
  const to = addDays(range.from, -1);
  const from = addDays(to, -(range.days - 1));
  return build(from, to);
}

/**
 * Percentage change from `previous` to `current`, one decimal. `null` when
 * there is no previous figure to compare with — "new" and "flat" are
 * different answers, and +∞% helps nobody.
 */
export function pctChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return round1(((current - previous) / previous) * 100);
}

/** `part / whole` as a one-decimal percentage, or `null` when `whole` is 0. */
export function pct(part: number, whole: number): number | null {
  if (!whole) return null;
  return round1((part / whole) * 100);
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Sell-through: units sold as a share of units available over the period,
 * approximated as `sold / (sold + stock on hand now)`. `null` with neither.
 */
export function sellThroughPct(unitsSold: number, currentStock: number): number | null {
  return pct(unitsSold, unitsSold + Math.max(currentStock, 0));
}

/**
 * Days of cover: how long current stock lasts at the period's average daily
 * sales rate. `null` when nothing sold (cover is unbounded, not zero).
 */
export function daysOfCover(currentStock: number, unitsSold: number, days: number): number | null {
  if (unitsSold <= 0 || days <= 0) return null;
  return round1(Math.max(currentStock, 0) / (unitsSold / days));
}

/**
 * Competition ranks ("1, 2, 2, 4") by `value` descending. Equal values share
 * a rank. Returns ranks in the same order as the input.
 */
export function competitionRanks(values: number[]): number[] {
  return values.map((v) => values.filter((other) => other > v).length + 1);
}

/**
 * Stable sort by a key. `null` values always sort last regardless of
 * direction (an unknown days-of-cover is not "the smallest"); ties fall back
 * to `tieBreak` ascending so pages never shuffle between requests.
 */
export function sortRows<T>(
  rows: T[],
  key: (row: T) => number | string | null,
  dir: 'asc' | 'desc',
  tieBreak: (row: T) => string,
): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = key(a);
    const vb = key(b);
    if (va === null && vb !== null) return 1;
    if (vb === null && va !== null) return -1;
    if (va !== null && vb !== null && va !== vb) {
      if (typeof va === 'string' && typeof vb === 'string') {
        return sign * va.localeCompare(vb);
      }
      return sign * (va < vb ? -1 : 1);
    }
    return tieBreak(a).localeCompare(tieBreak(b));
  });
}

/** Slice one page (1-based) out of `rows`. */
export function paginate<T>(rows: T[], page: number, pageSize: number): T[] {
  const start = (Math.max(page, 1) - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}

/**
 * Gross margin from sold units' recorded cost (wave 4, CR-01 R3 remainder).
 *
 * Cost is known only for units received through a GRN (`product_serials.
 * cost_price_kes`); opening stock and "found" units have NULL cost and are
 * NEVER given one. So margin is computed on the costed units only:
 *
 *   grossMargin    = costedRevenue - cogs          (KES, costed units only)
 *   grossMarginPct = grossMargin / costedRevenue   (%)
 *   coverage       = costedUnits / unitsSold       (%)
 *
 * With no costed unit every margin figure is `null` (unknown, not 0 or 100%).
 * Revenue figures are already net of refunds (migration 0092).
 */
export interface MarginInput {
  unitsSold: number;
  costedUnits: number;
  costedRevenueKes: number;
  cogsKes: number;
}

export interface MarginFigures {
  costedUnits: number;
  costCoveragePct: number | null;
  cogsKes: number | null;
  grossMarginKes: number | null;
  grossMarginPct: number | null;
}

export function marginFigures(m: MarginInput): MarginFigures {
  const costed = Math.min(Math.max(m.costedUnits, 0), Math.max(m.unitsSold, 0));
  const coverage = pct(costed, m.unitsSold);
  if (costed <= 0) {
    return {
      costedUnits: 0,
      costCoveragePct: coverage,
      cogsKes: null,
      grossMarginKes: null,
      grossMarginPct: null,
    };
  }
  const margin = round2(m.costedRevenueKes - m.cogsKes);
  return {
    costedUnits: costed,
    costCoveragePct: coverage,
    cogsKes: round2(m.cogsKes),
    grossMarginKes: margin,
    grossMarginPct: pct(margin, m.costedRevenueKes),
  };
}
