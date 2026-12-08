import { costProblems } from '../../src/modules/reports/branch-costs.service';
import {
  addMonths,
  breakEven,
  breakEvenLabel,
  capexToDate,
  cumulativeOperatingProfit,
  daysInMonth,
  investmentStart,
  monthlySeries,
  opexForRange,
  periodPnl,
  roiPct,
  type CostEntry,
  type SalesFigures,
} from '../../src/modules/reports/pnl-math';
import {
  daySupply,
  slotsTaken,
  utilisationRates,
  weekdayOf,
  type BranchDayInput,
} from '../../src/modules/reports/utilisation-math';

const capex = (amountKes: number, incurredOn: string): CostEntry => ({
  kind: 'capex',
  amountKes,
  incurredOn,
  recurringMonthly: false,
  endsOn: null,
});
const opex = (
  amountKes: number,
  incurredOn: string,
  recurringMonthly = false,
  endsOn: string | null = null,
): CostEntry => ({ kind: 'opex', amountKes, incurredOn, recurringMonthly, endsOn });

// ─── calendar helpers ────────────────────────────────────────────────────────

describe('pnl-math calendar helpers', () => {
  it('knows month lengths, including leap February', () => {
    expect(daysInMonth('2026-02-10')).toBe(28);
    expect(daysInMonth('2028-02-01')).toBe(29);
    expect(daysInMonth('2026-12-31')).toBe(31);
  });

  it('adds months across a year end', () => {
    expect(addMonths('2026-11-15', 1)).toBe('2026-12-01');
    expect(addMonths('2026-12-01', 2)).toBe('2027-02-01');
  });
});

// ─── opex ────────────────────────────────────────────────────────────────────

describe('opexForRange', () => {
  it('counts a one-off opex only when dated in the range', () => {
    const costs = [opex(5000, '2026-11-10')];
    expect(opexForRange(costs, '2026-11-01', '2026-11-30')).toBe(5000);
    expect(opexForRange(costs, '2026-11-11', '2026-11-30')).toBe(0);
  });

  it('charges a recurring monthly cost in full for a whole month', () => {
    expect(opexForRange([opex(90000, '2026-01-01', true)], '2026-11-01', '2026-11-30')).toBe(90000);
  });

  it('pro-rates a recurring cost by day', () => {
    // 10 of 30 days in November.
    expect(opexForRange([opex(90000, '2026-01-01', true)], '2026-11-01', '2026-11-10')).toBe(30000);
    // Starts mid-month: 16–30 November = 15 days.
    expect(opexForRange([opex(30000, '2026-11-16', true)], '2026-11-01', '2026-11-30')).toBe(15000);
  });

  it('pro-rates across months of different length', () => {
    // 31 Jan (1/31 of 31,000) + all of Feb 2026 (28,000).
    expect(opexForRange([opex(31000, '2026-01-01', true)], '2026-01-31', '2026-02-28')).toBe(
      1000 + 31000,
    );
  });

  it('stops a recurring cost after ends_on', () => {
    expect(
      opexForRange([opex(30000, '2026-11-01', true, '2026-11-15')], '2026-11-01', '2026-11-30'),
    ).toBe(15000);
  });

  it('ignores capex', () => {
    expect(opexForRange([capex(1_000_000, '2026-11-01')], '2026-11-01', '2026-11-30')).toBe(0);
  });
});

describe('capex and investment start', () => {
  it('sums capex dated up to the end of the range', () => {
    const costs = [
      capex(1_000_000, '2026-01-05'),
      capex(200_000, '2026-12-01'),
      opex(5, '2025-12-01'),
    ];
    expect(capexToDate(costs, '2026-11-30')).toBe(1_000_000);
    expect(capexToDate(costs, '2026-12-31')).toBe(1_200_000);
    expect(investmentStart(costs)).toBe('2025-12-01');
    expect(investmentStart([])).toBeNull();
  });
});

// ─── period P&L ──────────────────────────────────────────────────────────────

describe('periodPnl', () => {
  it('derives gross margin, operating profit and margins', () => {
    expect(periodPnl({ revenueKes: 500_000, cogsKes: 200_000 }, 100_000)).toEqual({
      revenueKes: 500_000,
      cogsKes: 200_000,
      grossMarginKes: 300_000,
      grossMarginPct: 60,
      opexKes: 100_000,
      operatingProfitKes: 200_000,
      operatingMarginPct: 40,
    });
  });

  it('has no margin percentages without revenue', () => {
    const p = periodPnl({ revenueKes: 0, cogsKes: 0 }, 50_000);
    expect(p.operatingProfitKes).toBe(-50_000);
    expect(p.grossMarginPct).toBeNull();
    expect(p.operatingMarginPct).toBeNull();
  });
});

// ─── ROI and break-even ──────────────────────────────────────────────────────

describe('ROI and break-even', () => {
  it('SPEC-12 accept: capex 1,200,000 and 100,000/month → ROI 8.3% after one month, break-even ~12 months', () => {
    const costs = [capex(1_200_000, '2026-11-01')];
    // One full month whose operating profit is KES 100,000.
    const sales = new Map<string, SalesFigures>([
      ['2026-11-01', { revenueKes: 160_000, cogsKes: 60_000 }],
    ]);
    const series = monthlySeries('2026-11-01', '2026-11-30', sales, costs);
    expect(series).toHaveLength(1);
    expect(series[0].operatingProfitKes).toBe(100_000);
    expect(series[0].complete).toBe(true);

    const cumulative = cumulativeOperatingProfit(series);
    const cap = capexToDate(costs, '2026-11-30');
    expect(roiPct(cumulative, cap)).toBe(8.3);

    const b = breakEven(cap, cumulative, series);
    expect(b.status).toBe('estimate');
    expect(b.avgMonthlyOperatingProfitKes).toBe(100_000);
    expect(b.paybackMonths).toBe(12);
    expect(b.monthsRemaining).toBe(11);
    expect(b.estimatedMonth).toBe('2027-10-01');
    expect(breakEvenLabel(b)).toBe('~12 months (11 to go)');
  });

  it('includes recurring opex in each month of the series', () => {
    const costs = [capex(600_000, '2026-09-01'), opex(50_000, '2026-09-01', true)];
    const sales = new Map<string, SalesFigures>([
      ['2026-09-01', { revenueKes: 150_000, cogsKes: 50_000 }],
      ['2026-10-01', { revenueKes: 150_000, cogsKes: 50_000 }],
      ['2026-11-01', { revenueKes: 150_000, cogsKes: 50_000 }],
    ]);
    const series = monthlySeries('2026-09-01', '2026-11-30', sales, costs);
    expect(series.map((m) => m.operatingProfitKes)).toEqual([50_000, 50_000, 50_000]);
    const b = breakEven(600_000, cumulativeOperatingProfit(series), series);
    expect(b.paybackMonths).toBe(12);
    expect(b.monthsRemaining).toBe(9);
  });

  it('averages only the last three complete months, ignoring a partial final month', () => {
    const series = monthlySeries(
      '2026-07-01',
      '2026-11-15',
      new Map<string, SalesFigures>([
        ['2026-07-01', { revenueKes: 10_000, cogsKes: 0 }],
        ['2026-08-01', { revenueKes: 20_000, cogsKes: 0 }],
        ['2026-09-01', { revenueKes: 30_000, cogsKes: 0 }],
        ['2026-10-01', { revenueKes: 40_000, cogsKes: 0 }],
        ['2026-11-01', { revenueKes: 1_000, cogsKes: 0 }],
      ]),
      [],
    );
    expect(series.at(-1)?.complete).toBe(false);
    const b = breakEven(1_000_000, cumulativeOperatingProfit(series), series);
    expect(b.basisMonths).toBe(3);
    expect(b.avgMonthlyOperatingProfitKes).toBe(30_000);
  });

  it('says "not yet profitable" when the average is zero or negative', () => {
    const costs = [capex(500_000, '2026-10-01'), opex(80_000, '2026-10-01', true)];
    const sales = new Map<string, SalesFigures>([
      ['2026-10-01', { revenueKes: 60_000, cogsKes: 0 }],
      ['2026-11-01', { revenueKes: 80_000, cogsKes: 0 }],
    ]);
    const series = monthlySeries('2026-10-01', '2026-11-30', sales, costs);
    const b = breakEven(500_000, cumulativeOperatingProfit(series), series);
    expect(b.status).toBe('not_yet_profitable');
    expect(b.paybackMonths).toBeNull();
    expect(breakEvenLabel(b)).toBe('Not yet profitable');
  });

  it('handles no capex, recovered capex and no complete month', () => {
    const one = monthlySeries(
      '2026-11-01',
      '2026-11-30',
      new Map([['2026-11-01', { revenueKes: 10, cogsKes: 0 }]]),
      [],
    );
    expect(breakEven(0, 10, one).status).toBe('no_capex');
    expect(roiPct(10, 0)).toBeNull();
    expect(breakEven(5, 10, one).status).toBe('recovered');
    const partial = monthlySeries('2026-11-01', '2026-11-20', new Map(), []);
    expect(breakEven(100, 0, partial).status).toBe('insufficient_data');
  });

  it('gives a negative ROI for a loss', () => {
    expect(roiPct(-60_000, 1_200_000)).toBe(-5);
  });
});

// ─── branch cost validation ──────────────────────────────────────────────────

describe('costProblems', () => {
  const ok = {
    kind: 'opex' as const,
    incurredOn: '2026-11-01',
    recurringMonthly: true,
    endsOn: null,
  };
  it('accepts a valid recurring opex', () => {
    expect(costProblems(ok)).toEqual([]);
  });
  it('rejects recurring capex, endsOn without recurrence and reversed dates', () => {
    expect(costProblems({ ...ok, kind: 'capex' })).toContain('Only opex can recur monthly');
    expect(costProblems({ ...ok, recurringMonthly: false, endsOn: '2026-12-01' })).toContain(
      'endsOn applies to recurring costs only',
    );
    expect(costProblems({ ...ok, endsOn: '2026-10-01' })).toContain(
      'endsOn must be on or after incurredOn',
    );
    expect(costProblems({ ...ok, incurredOn: '2026-02-30' })).toContain(
      'incurredOn must be a calendar date',
    );
  });
});

// ─── clinic utilisation ──────────────────────────────────────────────────────

describe('clinic utilisation', () => {
  // 2026-12-07 is a Monday.
  const day = (over: Partial<BranchDayInput> = {}): BranchDayInput => ({
    date: '2026-12-07',
    hours: ['09:00', '12:00'],
    breaks: [],
    closures: [],
    slotMinutes: 30,
    capacity: 2,
    shifts: [],
    leave: [],
    optometristIds: [],
    ...over,
  });

  it('maps dates to weekdays', () => {
    expect(weekdayOf('2026-12-07')).toBe('mon');
    expect(weekdayOf('2026-12-13')).toBe('sun');
  });

  it('counts branch supply as grid slots × capacity, minus breaks', () => {
    expect(daySupply(day()).branchSlots).toBe(12);
    expect(daySupply(day({ breaks: [['10:00', '11:00']] })).branchSlots).toBe(8);
    expect(daySupply(day({ hours: null })).branchSlots).toBe(0);
  });

  it('removes closures (all-day and windows)', () => {
    const allDay = { branch_id: null, start_time: null, end_time: null, reason: 'Holiday' };
    expect(daySupply(day({ closures: [allDay] })).branchSlots).toBe(0);
    const morning = {
      branch_id: 'b',
      start_time: '09:00:00',
      end_time: '10:00:00',
      reason: 'Staff',
    };
    expect(daySupply(day({ closures: [morning] })).branchSlots).toBe(8);
  });

  it('counts each optometrist only in the slots they work and not on leave', () => {
    const shifts = [
      { optometristId: 'a', weekday: 'mon' as const, start: '09:00', end: '12:00' },
      { optometristId: 'b', weekday: 'mon' as const, start: '09:00', end: '10:30' },
      { optometristId: 'c', weekday: 'tue' as const, start: '09:00', end: '12:00' },
    ];
    const s = daySupply(day({ shifts, optometristIds: ['a', 'b', 'c'] }));
    expect(s.byOptometrist.get('a')).toBe(6);
    expect(s.byOptometrist.get('b')).toBe(3);
    expect(s.byOptometrist.get('c')).toBe(0);

    const onLeave = daySupply(
      day({
        shifts,
        optometristIds: ['a'],
        leave: [{ optometristId: 'a', startDate: '2026-12-07', endDate: '2026-12-08' }],
      }),
    );
    expect(onLeave.byOptometrist.get('a')).toBe(0);
  });

  it('counts slots a longer consultation takes', () => {
    expect(slotsTaken(null, 30)).toBe(1);
    expect(slotsTaken(20, 30)).toBe(1);
    expect(slotsTaken(45, 30)).toBe(2);
    expect(slotsTaken(60, 30)).toBe(2);
  });

  it('computes utilisation and no-show rates', () => {
    expect(
      utilisationRates({ availableSlots: 40, booked: 9, bookedSlots: 10, completed: 6, noShow: 2 }),
    ).toEqual({ utilisationPct: 25, noShowPct: 25 });
    expect(
      utilisationRates({ availableSlots: 0, booked: 0, bookedSlots: 0, completed: 0, noShow: 0 }),
    ).toEqual({ utilisationPct: null, noShowPct: null });
    expect(
      utilisationRates({ availableSlots: null, booked: 1, bookedSlots: 1, completed: 1, noShow: 0 })
        .utilisationPct,
    ).toBeNull();
  });
});
