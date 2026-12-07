/**
 * Weekly report digest content (wave 4). Pure: takes already-computed report
 * rows and renders the email. Unit-tested in test/unit/ops.spec.ts.
 */
import type { BranchReportRow, ProductReportRow } from '../reports/dto/report-response.dto';
import { addDays, nairobiToday, round2 } from '../reports/report-math';
import { branchTotals, movers } from '../reports/report-rows';

/** The Monday–Sunday week before the one containing `now` (Nairobi dates). */
export function lastWeekRange(now: Date = new Date()): { from: string; to: string } {
  const today = nairobiToday(now);
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const thisMonday = addDays(today, -((dow + 6) % 7));
  return { from: addDays(thisMonday, -7), to: addDays(thisMonday, -1) };
}

export interface DigestInput {
  period: { from: string; to: string };
  /** null = whole company; otherwise the branch the recipient is pinned to. */
  scope: { branchId: string; branchName: string } | null;
  /** buildBranchRows output for the period, every branch (ranked). */
  branchRows: BranchReportRow[];
  /** buildProductRows output (per product) for the scope. */
  productRows: ProductReportRow[];
  lowStockCount: number;
}

export interface DigestContent {
  subject: string;
  text: string;
  figures: {
    revenueKes: number;
    orders: number;
    codRevenueKes: number;
    codOrders: number;
    onlineRevenueKes: number;
    onlineOrders: number;
    lowStockCount: number;
    topProducts: { name: string; units: number; revenueKes: number }[];
    topBranches: { rank: number | null; name: string; revenueKes: number; orders: number }[];
  };
}

const kes = (n: number) =>
  `KES ${round2(n).toLocaleString('en-KE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

export function buildDigest(input: DigestInput): DigestContent {
  const { scope, period } = input;
  const rows = scope
    ? input.branchRows.filter((r) => r.branchId === scope.branchId)
    : input.branchRows;
  const totals = branchTotals(rows);
  const codOrders = rows.reduce((s, r) => s + r.codOrders, 0);
  const onlineOrders = rows.reduce((s, r) => s + r.onlineOrders, 0);

  const topProducts = movers(input.productRows).topMovers.map((p) => ({
    name: p.label,
    units: p.unitsSold,
    revenueKes: p.revenueKes,
  }));

  // Branch-scoped recipients see only their own row with its true rank.
  const ranked = rows
    .filter((r) => r.rank !== null)
    .sort((a, b) => (a.rank as number) - (b.rank as number))
    .slice(0, 5)
    .map((r) => ({ rank: r.rank, name: r.branchName, revenueKes: r.revenueKes, orders: r.orders }));

  const figures = {
    revenueKes: totals.revenueKes,
    orders: totals.orders,
    codRevenueKes: totals.codRevenueKes,
    codOrders,
    onlineRevenueKes: totals.onlineRevenueKes,
    onlineOrders,
    lowStockCount: input.lowStockCount,
    topProducts,
    topBranches: ranked,
  };

  const where = scope ? ` — ${scope.branchName}` : '';
  const lines: string[] = [
    `Optex weekly report${where}`,
    `Week ${period.from} to ${period.to} (Africa/Nairobi)`,
    '',
    `Revenue (net of refunds): ${kes(figures.revenueKes)}`,
    `Orders: ${figures.orders}`,
    `Cash on delivery: ${kes(figures.codRevenueKes)} from ${codOrders} order${codOrders === 1 ? '' : 's'}`,
    `Online (M-Pesa / Pesapal): ${kes(figures.onlineRevenueKes)} from ${onlineOrders} order${onlineOrders === 1 ? '' : 's'}`,
    '',
    'Top 5 products by units sold:',
    ...(topProducts.length
      ? topProducts.map((p, i) => `  ${i + 1}. ${p.name} — ${p.units} sold, ${kes(p.revenueKes)}`)
      : ['  No sales this week.']),
    '',
    scope ? 'Your branch ranking:' : 'Top 5 branches by revenue:',
    ...(ranked.length
      ? ranked.map((b) => `  #${b.rank} ${b.name} — ${kes(b.revenueKes)} (${b.orders} orders)`)
      : ['  No branch revenue this week.']),
    '',
    `Low-stock items right now: ${input.lowStockCount}`,
    '',
    'Counted sales are paid orders in processing, dispatched or delivered, as on the Reports pages.',
    'Full detail: Reports in the admin panel. Turn this email off under Reports → Weekly digest.',
  ];

  return {
    subject: `Optex weekly report${where}: ${kes(figures.revenueKes)}, ${figures.orders} orders (${period.from} – ${period.to})`,
    text: lines.join('\n'),
    figures,
  };
}
