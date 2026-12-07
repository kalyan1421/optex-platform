/**
 * Wave 4 ops & finance: refund status math, margin with partial cost
 * coverage, purchase-order state machine, MFA role parsing, digest content
 * and error-monitoring PII scrubbing. Pure logic only.
 */
import {
  applyRefund,
  refundErrorFromDb,
  refundableBalance,
} from '../../src/modules/ops/refund-math';
import {
  allocateReceipt,
  canPerform,
  deriveReceiptStatus,
  nextStatus,
  poExpectedTotal,
  type PoLineQty,
} from '../../src/modules/ops/purchase-order-state';
import { marginFigures } from '../../src/modules/reports/report-math';
import {
  buildBranchRows,
  buildProductRows,
  summariseProducts,
  type BranchRevenueDbRow,
  type ProductSalesDbRow,
} from '../../src/modules/reports/report-rows';
import { buildDigest, lastWeekRange } from '../../src/modules/ops/digest';
import { mfaRequiredFor, parseMfaRequiredRoles, unknownMfaRoles } from '../../src/auth/mfa-roles';
import { scrubEvent, scrubText } from '../../src/observability/scrub';

// ─── refunds ────────────────────────────────────────────────────────────────

describe('refund status math', () => {
  const paid = { paymentStatus: 'paid', totalKes: 4060, refundedKes: 0 };

  it('a partial refund leaves the order partially_refunded', () => {
    expect(applyRefund({ ...paid, amountKes: 1000 })).toEqual({
      ok: true,
      refundedKes: 1000,
      remainingKes: 3060,
      paymentStatus: 'partially_refunded',
    });
  });

  it('refunding the balance makes it refunded', () => {
    const r = applyRefund({
      paymentStatus: 'partially_refunded',
      totalKes: 4060,
      refundedKes: 1000,
      amountKes: 3060,
    });
    expect(r).toMatchObject({
      ok: true,
      refundedKes: 4060,
      remainingKes: 0,
      paymentStatus: 'refunded',
    });
  });

  it('a single full refund goes straight to refunded', () => {
    expect(applyRefund({ ...paid, amountKes: 4060 })).toMatchObject({ paymentStatus: 'refunded' });
  });

  it('refuses more than the unrefunded balance, to the cent', () => {
    const r = applyRefund({
      paymentStatus: 'partially_refunded',
      totalKes: 100.5,
      refundedKes: 50.25,
      amountKes: 50.26,
    });
    expect(r).toMatchObject({ ok: false, code: 'REFUND_EXCEEDS_BALANCE' });
    expect(
      applyRefund({
        paymentStatus: 'partially_refunded',
        totalKes: 100.5,
        refundedKes: 50.25,
        amountKes: 50.25,
      }),
    ).toMatchObject({ ok: true, paymentStatus: 'refunded' });
  });

  it('handles float sums without drifting (0.1 + 0.2)', () => {
    const r = applyRefund({
      paymentStatus: 'partially_refunded',
      totalKes: 0.3,
      refundedKes: 0.1,
      amountKes: 0.2,
    });
    expect(r).toMatchObject({ ok: true, refundedKes: 0.3, paymentStatus: 'refunded' });
  });

  it.each(['pending', 'failed', 'refunded'])('refuses an order whose payment is %s', (status) => {
    expect(applyRefund({ ...paid, paymentStatus: status, amountKes: 10 })).toMatchObject({
      ok: false,
      code: 'ORDER_NOT_REFUNDABLE',
    });
  });

  it.each([0, -5, Number.NaN])('refuses a non-positive amount (%p)', (amount) => {
    expect(applyRefund({ ...paid, amountKes: amount })).toMatchObject({
      ok: false,
      code: 'INVALID_REFUND_AMOUNT',
    });
  });

  it('balance never goes negative', () => {
    expect(refundableBalance(100, 120)).toBe(0);
    expect(refundableBalance(100, 40)).toBe(60);
  });

  it('maps the database errors to stable codes', () => {
    expect(refundErrorFromDb('refund_exceeds_balance')).toBe('REFUND_EXCEEDS_BALANCE');
    expect(refundErrorFromDb('order_not_refundable')).toBe('ORDER_NOT_REFUNDABLE');
    expect(refundErrorFromDb('order_not_found')).toBe('NOT_FOUND');
    expect(refundErrorFromDb('something else')).toBeNull();
  });
});

// ─── margin ─────────────────────────────────────────────────────────────────

describe('margin with partial cost coverage', () => {
  it('computes margin on costed units only and reports coverage', () => {
    // 10 sold; 4 have a GRN cost of 1,500 each, sold for 3,500 each.
    expect(
      marginFigures({ unitsSold: 10, costedUnits: 4, costedRevenueKes: 14000, cogsKes: 6000 }),
    ).toEqual({
      costedUnits: 4,
      costCoveragePct: 40,
      cogsKes: 6000,
      grossMarginKes: 8000,
      grossMarginPct: 57.1,
    });
  });

  it('never fabricates a cost: no costed unit means unknown margin, not 100%', () => {
    expect(
      marginFigures({ unitsSold: 6, costedUnits: 0, costedRevenueKes: 0, cogsKes: 0 }),
    ).toEqual({
      costedUnits: 0,
      costCoveragePct: 0,
      cogsKes: null,
      grossMarginKes: null,
      grossMarginPct: null,
    });
  });

  it('coverage is null with no sales', () => {
    expect(
      marginFigures({ unitsSold: 0, costedUnits: 0, costedRevenueKes: 0, cogsKes: 0 }),
    ).toMatchObject({ costCoveragePct: null, grossMarginKes: null });
  });

  it('caps costed units at units sold', () => {
    expect(
      marginFigures({ unitsSold: 2, costedUnits: 5, costedRevenueKes: 7000, cogsKes: 3000 }),
    ).toMatchObject({ costedUnits: 2, costCoveragePct: 100 });
  });

  const db = (over: Partial<ProductSalesDbRow>): ProductSalesDbRow => ({
    product_id: 'p',
    sku: 'SKU',
    name: 'Frame',
    brand: 'Ray',
    category_id: 'c1',
    category_name: 'Frames',
    is_active: true,
    price_kes: 3500,
    units_sold: 0,
    revenue_kes: 0,
    order_count: 0,
    cancelled_units: 0,
    refunded_units: 0,
    current_stock: 0,
    last_sold_at: null,
    costed_units: 0,
    costed_revenue_kes: 0,
    cogs_kes: 0,
    ...over,
  });

  const rows = [
    db({
      product_id: 'a',
      name: 'A',
      units_sold: 4,
      revenue_kes: '14000',
      costed_units: 4,
      costed_revenue_kes: '14000',
      cogs_kes: '6000',
    }),
    // Opening stock only: sold but no cost known.
    db({
      product_id: 'b',
      name: 'B',
      units_sold: 6,
      revenue_kes: '21000',
      costed_units: 0,
      costed_revenue_kes: 0,
      cogs_kes: 0,
    }),
  ];

  it('per-product rows keep unknown margins null', () => {
    const [a, b] = buildProductRows(rows, 'product', 30);
    expect(a).toMatchObject({ grossMarginKes: 8000, costCoveragePct: 100 });
    expect(b).toMatchObject({ grossMarginKes: null, grossMarginPct: null, costCoveragePct: 0 });
  });

  it('brand grouping sums costed subsets and shows partial coverage', () => {
    const [brand] = buildProductRows(rows, 'brand', 30);
    expect(brand).toMatchObject({
      unitsSold: 10,
      costedUnits: 4,
      costCoveragePct: 40,
      cogsKes: 6000,
      grossMarginKes: 8000,
      grossMarginPct: 57.1,
    });
  });

  it('summary margin ignores rows with unknown cost', () => {
    const per = buildProductRows(rows, 'product', 30);
    expect(summariseProducts(per, per)).toMatchObject({
      costedUnits: 4,
      costCoveragePct: 40,
      grossMarginKes: 8000,
      grossMarginPct: 57.1,
    });
  });

  it('rows from a pre-0092 database (no cost columns) report no margin', () => {
    const legacy = { ...rows[0] } as Partial<ProductSalesDbRow>;
    delete legacy.costed_units;
    delete legacy.costed_revenue_kes;
    delete legacy.cogs_kes;
    const [row] = buildProductRows([legacy as ProductSalesDbRow], 'product', 30);
    expect(row).toMatchObject({ costedUnits: 0, grossMarginKes: null });
  });
});

// ─── purchase orders ────────────────────────────────────────────────────────

describe('purchase order state machine', () => {
  it('send is only from draft', () => {
    expect(nextStatus('draft', 'send')).toBe('sent');
    for (const s of ['sent', 'partially_received', 'received', 'cancelled'] as const) {
      expect(nextStatus(s, 'send')).toBeNull();
    }
  });

  it('cancel is allowed until fully received', () => {
    expect(nextStatus('draft', 'cancel')).toBe('cancelled');
    expect(nextStatus('sent', 'cancel')).toBe('cancelled');
    expect(nextStatus('partially_received', 'cancel')).toBe('cancelled');
    expect(nextStatus('received', 'cancel')).toBeNull();
    expect(nextStatus('cancelled', 'cancel')).toBeNull();
  });

  it('only drafts are editable; only sent/partial POs can be received against', () => {
    expect(canPerform('draft', 'edit')).toBe(true);
    expect(canPerform('sent', 'edit')).toBe(false);
    expect(canPerform('draft', 'receive')).toBe(false);
    expect(canPerform('sent', 'receive')).toBe(true);
    expect(canPerform('partially_received', 'receive')).toBe(true);
    expect(canPerform('cancelled', 'receive')).toBe(false);
  });

  const lines: PoLineQty[] = [
    { id: 'l1', productId: 'p1', quantityOrdered: 3, quantityReceived: 0 },
    { id: 'l2', productId: 'p2', quantityOrdered: 2, quantityReceived: 0 },
  ];

  it('derives partially_received then received from the lines', () => {
    const afterFirst = allocateReceipt(lines, [{ productId: 'p1', quantity: 2 }]);
    expect(afterFirst.map((l) => l.quantityReceived)).toEqual([2, 0]);
    expect(deriveReceiptStatus('sent', afterFirst)).toBe('partially_received');

    const afterSecond = allocateReceipt(afterFirst, [
      { productId: 'p1', quantity: 1 },
      { productId: 'p2', quantity: 2 },
    ]);
    expect(deriveReceiptStatus('partially_received', afterSecond)).toBe('received');
  });

  it('records over-receipt on the last line of that product and ignores unknown products', () => {
    const twoLines: PoLineQty[] = [
      { id: 'a', productId: 'p1', quantityOrdered: 1, quantityReceived: 0 },
      { id: 'b', productId: 'p1', quantityOrdered: 1, quantityReceived: 0 },
    ];
    const out = allocateReceipt(twoLines, [
      { productId: 'p1', quantity: 4 },
      { productId: 'zz', quantity: 9 },
    ]);
    expect(out.map((l) => l.quantityReceived)).toEqual([1, 3]);
    expect(twoLines[0].quantityReceived).toBe(0); // input untouched
  });

  it('a receipt never moves a draft or cancelled PO', () => {
    const full = lines.map((l) => ({ ...l, quantityReceived: l.quantityOrdered }));
    expect(deriveReceiptStatus('draft', full)).toBe('draft');
    expect(deriveReceiptStatus('cancelled', full)).toBe('cancelled');
  });

  it('expected total at expected unit cost', () => {
    expect(
      poExpectedTotal([
        { quantityOrdered: 3, expectedUnitCostKes: 1200.5 },
        { quantityOrdered: 2, expectedUnitCostKes: 800 },
      ]),
    ).toBe(5201.5);
  });
});

// ─── MFA roles ──────────────────────────────────────────────────────────────

describe('MFA_REQUIRED_ROLES parsing', () => {
  const saved = process.env.MFA_REQUIRED_ROLES;
  afterEach(() => {
    if (saved === undefined) delete process.env.MFA_REQUIRED_ROLES;
    else process.env.MFA_REQUIRED_ROLES = saved;
  });

  it('defaults to super_admin only', () => {
    expect([...parseMfaRequiredRoles(undefined)]).toEqual(['super_admin']);
    expect([...parseMfaRequiredRoles('')]).toEqual(['super_admin']);
  });

  it('adds listed roles, trimming and lower-casing', () => {
    const roles = parseMfaRequiredRoles(' Accountant , branch_manager,,');
    expect([...roles].sort()).toEqual(['accountant', 'branch_manager', 'super_admin']);
  });

  it('can never drop super_admin', () => {
    expect(parseMfaRequiredRoles('accountant').has('super_admin')).toBe(true);
  });

  it('ignores unknown names and reports them', () => {
    expect([...parseMfaRequiredRoles('acountant,doctor')].sort()).toEqual([
      'doctor',
      'super_admin',
    ]);
    expect(unknownMfaRoles('acountant,doctor, ')).toEqual(['acountant']);
  });

  it('mfaRequiredFor reads the env per call', () => {
    delete process.env.MFA_REQUIRED_ROLES;
    expect(mfaRequiredFor('accountant')).toBe(false);
    expect(mfaRequiredFor('super_admin')).toBe(true);
    process.env.MFA_REQUIRED_ROLES = 'super_admin,accountant,branch_manager';
    expect(mfaRequiredFor('accountant')).toBe(true);
    expect(mfaRequiredFor('branch_staff')).toBe(false);
    expect(mfaRequiredFor(undefined)).toBe(false);
  });
});

// ─── digest ─────────────────────────────────────────────────────────────────

describe('weekly digest content', () => {
  it('last week is the previous Monday–Sunday in Nairobi', () => {
    // Monday 2026-12-07 07:00 EAT = 04:00 UTC.
    expect(lastWeekRange(new Date('2026-12-07T04:00:00Z'))).toEqual({
      from: '2026-11-30',
      to: '2026-12-06',
    });
    // Sunday 2026-12-13 23:30 EAT is still the week of the 7th.
    expect(lastWeekRange(new Date('2026-12-13T20:30:00Z'))).toEqual({
      from: '2026-11-30',
      to: '2026-12-06',
    });
  });

  const branch = (
    id: string,
    name: string,
    revenue: number,
    cod: number,
    codOrders: number,
    online: number,
    onlineOrders: number,
  ): BranchRevenueDbRow => ({
    branch_id: id,
    branch_name: name,
    is_active: true,
    revenue_kes: revenue,
    order_count: codOrders + onlineOrders,
    units: codOrders + onlineOrders,
    cod_revenue_kes: cod,
    cod_orders: codOrders,
    online_revenue_kes: online,
    online_orders: onlineOrders,
    appointments: 0,
    appointments_completed: 0,
    converted_appointments: 0,
  });
  const branchDb = [
    branch('b1', 'Nairobi CBD', 20000, 5000, 1, 15000, 3),
    branch('b2', 'Westlands', 30000, 0, 0, 30000, 6),
    branch('b3', 'Mombasa', 7000, 7000, 2, 0, 0),
    branch('b4', 'Kisumu', 1000, 1000, 1, 0, 0),
    branch('b5', 'Nakuru', 500, 500, 1, 0, 0),
    branch('b6', 'Eldoret', 0, 0, 0, 0, 0),
  ];
  const product = (id: string, units: number, revenue: number): ProductSalesDbRow => ({
    product_id: id,
    sku: id.toUpperCase(),
    name: `Frame ${id}`,
    brand: null,
    category_id: null,
    category_name: null,
    is_active: true,
    price_kes: 3500,
    units_sold: units,
    revenue_kes: revenue,
    order_count: units,
    cancelled_units: 0,
    refunded_units: 0,
    current_stock: 1,
    last_sold_at: units ? '2026-12-01T10:00:00Z' : null,
  });
  const products = buildProductRows(
    ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => product(id, 6 - i, (6 - i) * 3500)),
    'product',
    7,
  );

  it('company digest: totals, COD vs online, top 5 products and branches', () => {
    const d = buildDigest({
      period: { from: '2026-11-30', to: '2026-12-06' },
      scope: null,
      branchRows: buildBranchRows(branchDb, []),
      productRows: products,
      lowStockCount: 3,
    });
    expect(d.figures).toMatchObject({
      revenueKes: 58500,
      orders: 14,
      codRevenueKes: 13500,
      codOrders: 5,
      onlineRevenueKes: 45000,
      onlineOrders: 9,
      lowStockCount: 3,
    });
    expect(d.figures.topProducts.map((p) => p.name)).toEqual([
      'Frame a',
      'Frame b',
      'Frame c',
      'Frame d',
      'Frame e',
    ]);
    expect(d.figures.topBranches.map((b) => `${b.rank} ${b.name}`)).toEqual([
      '1 Westlands',
      '2 Nairobi CBD',
      '3 Mombasa',
      '4 Kisumu',
      '5 Nakuru',
    ]);
    expect(d.subject).toContain('14 orders');
    expect(d.text).toContain('Low-stock items right now: 3');
    expect(d.text).toContain('Revenue (net of refunds)');
  });

  it('branch digest shows only that branch, with its true rank', () => {
    const d = buildDigest({
      period: { from: '2026-11-30', to: '2026-12-06' },
      scope: { branchId: 'b3', branchName: 'Mombasa' },
      branchRows: buildBranchRows(branchDb, []),
      productRows: [],
      lowStockCount: 1,
    });
    expect(d.figures.revenueKes).toBe(7000);
    expect(d.figures.topBranches).toEqual([
      { rank: 3, name: 'Mombasa', revenueKes: 7000, orders: 2 },
    ]);
    expect(d.text).not.toContain('Westlands');
    expect(d.text).toContain('No sales this week.');
    expect(d.subject).toContain('Mombasa');
  });
});

// ─── Sentry scrubbing ───────────────────────────────────────────────────────

describe('error-monitoring PII scrubbing', () => {
  it('masks emails, phones and tokens in text', () => {
    const out = scrubText(
      'jane@example.com paid from 254712345678 with Bearer abc.def-ghi and eyJhbGc.eyJzdWIi.sig_1 order OPX-2026-000123',
    );
    expect(out).not.toMatch(/jane@|254712345678|abc\.def|eyJhbGc/);
    expect(out).toContain('OPX-2026-000123');
  });

  it('drops bodies, cookies, unsafe headers and user details', () => {
    const event = scrubEvent({
      message: 'failed for 0712345678',
      user: { id: 'u1', email: 'a@b.co', ip_address: '1.2.3.4' },
      request: {
        url: 'https://api/x?token=secret&page=2',
        data: { phone: '0712345678' },
        cookies: { sb: 'x' },
        headers: { authorization: 'Bearer t', 'user-agent': 'UA', cookie: 'c' },
        query_string: 'email=a@b.co&page=1',
      },
      exception: { values: [{ type: 'Error', value: 'no customer a@b.co' }] },
      extra: { body: { email: 'a@b.co' } },
    });
    expect(event.user).toEqual({ id: 'u1' });
    expect(event.request).toEqual({
      url: 'https://api/x?token=[filtered]&page=2',
      headers: { 'user-agent': 'UA' },
      query_string: 'email=[filtered]&page=1',
    });
    expect(event.message).toBe('failed for [phone]');
    expect(event.exception.values[0].value).toBe('no customer [email]');
    expect((event as { extra?: unknown }).extra).toBeUndefined();
  });
});
