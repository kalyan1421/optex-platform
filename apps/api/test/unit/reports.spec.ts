import { BadRequestException, type ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import {
  BranchReportQueryDto,
  ProductReportQueryDto,
} from '../../src/modules/reports/dto/report-query.dto';
import {
  competitionRanks,
  daysOfCover,
  isCalendarDate,
  nairobiToday,
  paginate,
  pctChange,
  previousPeriod,
  resolveReportRange,
  sellThroughPct,
  sortRows,
} from '../../src/modules/reports/report-math';
import {
  branchTotals,
  buildBranchRows,
  buildProductRows,
  filterProductRows,
  movers,
  sortProductRows,
  summariseProducts,
  type BranchRevenueDbRow,
  type ProductSalesDbRow,
} from '../../src/modules/reports/report-rows';

// ─── range / previous-period math ────────────────────────────────────────────

describe('report ranges (R3/R4)', () => {
  // 2026-12-07 22:30 UTC is already 2026-12-08 01:30 in Nairobi.
  const lateUtc = new Date('2026-12-07T22:30:00Z');

  it('uses the Nairobi calendar day for "today"', () => {
    expect(nairobiToday(lateUtc)).toBe('2026-12-08');
    expect(nairobiToday(new Date('2026-12-07T20:59:59Z'))).toBe('2026-12-07');
  });

  it('defaults to the last 30 days including today', () => {
    const r = resolveReportRange({}, lateUtc);
    expect(r).toMatchObject({ from: '2026-11-09', to: '2026-12-08', days: 30 });
  });

  it('converts inclusive dates to half-open Nairobi-midnight instants', () => {
    const r = resolveReportRange({ from: '2026-11-01', to: '2026-11-30' });
    expect(r.days).toBe(30);
    expect(r.fromIso).toBe('2026-10-31T21:00:00.000Z');
    expect(r.toIso).toBe('2026-11-30T21:00:00.000Z');
  });

  it('a single day is one day long', () => {
    const r = resolveReportRange({ from: '2026-02-28', to: '2026-02-28' });
    expect(r.days).toBe(1);
    expect(r.toIso).toBe('2026-02-28T21:00:00.000Z');
  });

  it('fills a missing from relative to the given to', () => {
    expect(resolveReportRange({ to: '2026-03-01' })).toMatchObject({
      from: '2026-01-31',
      days: 30,
    });
  });

  it('previous period is the equal-length window ending the day before', () => {
    const prev = previousPeriod(resolveReportRange({ from: '2026-11-01', to: '2026-11-30' }));
    expect(prev).toMatchObject({ from: '2026-10-02', to: '2026-10-31', days: 30 });
    expect(prev.toIso).toBe(resolveReportRange({ from: '2026-11-01', to: '2026-11-30' }).fromIso);
  });

  it('previous period crosses a leap day correctly', () => {
    const prev = previousPeriod(resolveReportRange({ from: '2028-03-01', to: '2028-03-31' }));
    expect(prev).toMatchObject({ from: '2028-01-30', to: '2028-02-29', days: 31 });
  });

  it('a full-year range is allowed; one day more is not', () => {
    expect(resolveReportRange({ from: '2028-01-01', to: '2028-12-31' }).days).toBe(366);
    expect(() => resolveReportRange({ from: '2027-01-01', to: '2028-01-02' })).toThrow(
      BadRequestException,
    );
  });

  it('rejects reversed ranges and impossible dates with stable codes', () => {
    const code = (fn: () => unknown) => {
      try {
        fn();
      } catch (e) {
        return ((e as BadRequestException).getResponse() as { code: string }).code;
      }
      return null;
    };
    expect(code(() => resolveReportRange({ from: '2026-12-02', to: '2026-12-01' }))).toBe(
      'INVALID_RANGE',
    );
    expect(code(() => resolveReportRange({ from: '2026-02-30' }))).toBe('INVALID_DATE');
    expect(code(() => resolveReportRange({ from: '2025-01-01', to: '2026-12-01' }))).toBe(
      'RANGE_TOO_LONG',
    );
    expect(isCalendarDate('2026-13-01')).toBe(false);
    expect(isCalendarDate('2026-1-01')).toBe(false);
    expect(isCalendarDate('2028-02-29')).toBe(true);
  });
});

describe('report metrics', () => {
  it('pctChange is null without a previous figure', () => {
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(50, 100)).toBe(-50);
    expect(pctChange(10, 0)).toBeNull();
    expect(pctChange(1, 3)).toBe(-66.7);
  });

  it('sell-through and days of cover', () => {
    expect(sellThroughPct(25, 75)).toBe(25);
    expect(sellThroughPct(0, 0)).toBeNull();
    expect(sellThroughPct(5, -3)).toBe(100);
    expect(daysOfCover(60, 30, 30)).toBe(60);
    expect(daysOfCover(10, 0, 30)).toBeNull();
  });

  it('competition ranks share ties', () => {
    expect(competitionRanks([100, 300, 100, 50])).toEqual([2, 1, 2, 4]);
  });

  it('sorts nulls last in both directions and breaks ties stably', () => {
    const rows = [
      { k: 'b', v: null },
      { k: 'a', v: 2 },
      { k: 'c', v: 2 },
      { k: 'd', v: 5 },
    ];
    const keys = (dir: 'asc' | 'desc') =>
      sortRows(
        rows,
        (r) => r.v,
        dir,
        (r) => r.k,
      ).map((r) => r.k);
    expect(keys('desc')).toEqual(['d', 'a', 'c', 'b']);
    expect(keys('asc')).toEqual(['a', 'c', 'd', 'b']);
  });

  it('paginates 1-based', () => {
    expect(paginate([1, 2, 3, 4, 5], 2, 2)).toEqual([3, 4]);
    expect(paginate([1, 2, 3], 9, 2)).toEqual([]);
  });
});

// ─── product rows ────────────────────────────────────────────────────────────

const prod = (over: Partial<ProductSalesDbRow>): ProductSalesDbRow => ({
  product_id: 'p',
  sku: 'SKU',
  name: 'Frame',
  brand: 'Ray-Ban',
  category_id: 'c1',
  category_name: 'Eyeglasses',
  is_active: true,
  price_kes: '5000.00',
  units_sold: '0',
  revenue_kes: '0',
  order_count: '0',
  cancelled_units: '0',
  refunded_units: '0',
  current_stock: '0',
  last_sold_at: null,
  ...over,
});

describe('product report rows (R3)', () => {
  const db = [
    prod({
      product_id: 'p1',
      name: 'Aviator',
      units_sold: '10',
      revenue_kes: '45000.00',
      order_count: '8',
      cancelled_units: '1',
      refunded_units: '1',
      current_stock: '30',
      last_sold_at: '2026-11-20T10:00:00Z',
    }),
    prod({
      product_id: 'p2',
      name: 'Round',
      brand: 'ray-ban ',
      units_sold: '2',
      revenue_kes: '9000',
      order_count: '2',
      current_stock: '0',
      last_sold_at: '2026-11-25T10:00:00Z',
    }),
    prod({ product_id: 'p3', name: 'Cat Eye', brand: null, current_stock: '12' }),
    prod({
      product_id: 'p4',
      name: 'Old',
      brand: 'Oakley',
      category_id: 'c2',
      category_name: 'Sunglasses',
      current_stock: '4',
      last_sold_at: '2025-01-01T00:00:00Z',
    }),
  ];

  it('derives ASP, return rate, sell-through and cover per product', () => {
    const [a] = buildProductRows(db, 'product', 30);
    expect(a).toMatchObject({
      unitsSold: 10,
      revenueKes: 45000,
      avgSellingPriceKes: 4500,
      returnRatePct: 16.7,
      sellThroughPct: 25,
      daysOfCover: 90,
      neverSold: false,
    });
  });

  it('groups brands case-insensitively and keeps unbranded products visible', () => {
    const rows = buildProductRows(db, 'brand', 30);
    const rayban = rows.find((r) => r.key === 'ray-ban');
    expect(rayban).toMatchObject({ productCount: 2, unitsSold: 12, revenueKes: 54000 });
    expect(rayban?.lastSoldAt).toBe('2026-11-25T10:00:00Z');
    expect(rows.find((r) => r.label === '(No brand)')?.neverSold).toBe(true);
  });

  it('groups by category', () => {
    const rows = buildProductRows(db, 'category', 30);
    expect(rows.map((r) => [r.label, r.productCount])).toEqual([
      ['Eyeglasses', 3],
      ['Sunglasses', 1],
    ]);
  });

  it('filters sold / unsold / never-sold and searches', () => {
    const rows = buildProductRows(db, 'product', 30);
    expect(filterProductRows(rows, 'sold').map((r) => r.key)).toEqual(['p1', 'p2']);
    expect(filterProductRows(rows, 'unsold').map((r) => r.key)).toEqual(['p3', 'p4']);
    expect(filterProductRows(rows, 'never_sold').map((r) => r.key)).toEqual(['p3']);
    expect(filterProductRows(rows, 'all', 'OAK').map((r) => r.key)).toEqual(['p4']);
  });

  it('sorts, and summarises movers and dead stock', () => {
    const rows = buildProductRows(db, 'product', 30);
    expect(sortProductRows(rows, 'revenue', 'desc')[0].key).toBe('p1');
    expect(sortProductRows(rows, 'daysOfCover', 'asc').map((r) => r.key)).toEqual([
      'p2',
      'p1',
      'p3',
      'p4',
    ]);
    const m = movers(rows, 1);
    expect(m.topMovers[0].key).toBe('p1');
    expect(m.bottomMovers[0].key).toBe('p2');
    expect(summariseProducts(rows, rows)).toMatchObject({
      unitsSold: 12,
      revenueKes: 54000,
      rowsSold: 2,
      productsNeverSold: 1,
      neverSoldStockUnits: 12,
    });
  });
});

// ─── branch rows ─────────────────────────────────────────────────────────────

const branch = (over: Partial<BranchRevenueDbRow>): BranchRevenueDbRow => ({
  branch_id: 'b',
  branch_name: 'B',
  is_active: true,
  revenue_kes: '0',
  order_count: '0',
  units: '0',
  cod_revenue_kes: '0',
  cod_orders: '0',
  online_revenue_kes: '0',
  online_orders: '0',
  appointments: '0',
  appointments_completed: '0',
  converted_appointments: '0',
  ...over,
});

describe('branch revenue ranking (R4)', () => {
  const current = [
    branch({
      branch_id: 'b1',
      branch_name: 'CBD',
      revenue_kes: '30000',
      order_count: '3',
      cod_revenue_kes: '10000',
      online_revenue_kes: '20000',
      appointments: '4',
      converted_appointments: '1',
    }),
    branch({ branch_id: 'b2', branch_name: 'Westlands', revenue_kes: '50000', order_count: '5' }),
    branch({ branch_id: 'b3', branch_name: 'Karen' }),
    branch({ branch_id: null, branch_name: 'Unattributed', revenue_kes: '1000', order_count: '1' }),
  ];
  const previous = [
    branch({ branch_id: 'b1', branch_name: 'CBD', revenue_kes: '60000' }),
    branch({ branch_id: 'b2', branch_name: 'Westlands', revenue_kes: '40000' }),
    branch({ branch_id: 'b3', branch_name: 'Karen' }),
  ];

  it('ranks by revenue, never ranks Unattributed, and compares with the previous period', () => {
    const rows = buildBranchRows(current, previous);
    const by = (name: string) => rows.find((r) => r.branchName === name)!;
    expect(by('Westlands')).toMatchObject({
      rank: 1,
      previousRank: 2,
      changePct: 25,
      aovKes: 10000,
    });
    expect(by('CBD')).toMatchObject({
      rank: 2,
      previousRank: 1,
      changePct: -50,
      codSharePct: 33.3,
      conversionPct: 25,
    });
    expect(by('Karen')).toMatchObject({ rank: 3, changePct: null, aovKes: 0, conversionPct: null });
    expect(by('Unattributed').rank).toBeNull();
  });

  it('totals the visible rows', () => {
    const t = branchTotals(buildBranchRows(current, previous));
    expect(t).toMatchObject({
      revenueKes: 81000,
      orders: 9,
      aovKes: 9000,
      previousRevenueKes: 100000,
      changePct: -19,
      conversionPct: 25,
    });
  });
});

// ─── query validation ────────────────────────────────────────────────────────

describe('report query DTOs', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: true },
  });
  const meta = (metatype: ArgumentMetadata['metatype']): ArgumentMetadata => ({
    type: 'query',
    metatype,
  });
  const products = (q: Record<string, string>) =>
    pipe.transform(q, meta(ProductReportQueryDto)) as Promise<ProductReportQueryDto>;
  const branches = (q: Record<string, string>) =>
    pipe.transform(q, meta(BranchReportQueryDto)) as Promise<BranchReportQueryDto>;

  it('accepts a full product query and coerces paging', async () => {
    const q = await products({
      from: '2026-11-01',
      to: '2026-11-30',
      branchId: '6f1c2f8e-1b1a-4c55-9a59-1f2d3c4b5a69',
      groupBy: 'brand',
      sort: 'sellThrough',
      dir: 'asc',
      only: 'never_sold',
      search: 'ray',
      page: '2',
      pageSize: '25',
    });
    expect(q.page).toBe(2);
    expect(q.pageSize).toBe(25);
  });

  it.each([
    [{ from: '01/11/2026' }],
    [{ to: '2026-11-1' }],
    [{ branchId: 'not-a-uuid' }],
    [{ groupBy: 'supplier' }],
    [{ sort: 'margin' }],
    [{ dir: 'up' }],
    [{ only: 'dead' }],
    [{ pageSize: '500' }],
    [{ page: '0' }],
    [{ unknown: 'x' }],
  ])('rejects bad product query %j', async (q) => {
    await expect(products(q as Record<string, string>)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('validates the branch query', async () => {
    await expect(branches({ sort: 'change', conversionDays: '14' })).resolves.toMatchObject({
      conversionDays: 14,
    });
    await expect(branches({ conversionDays: '365' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      branches({ branchId: '6f1c2f8e-1b1a-4c55-9a59-1f2d3c4b5a69' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
