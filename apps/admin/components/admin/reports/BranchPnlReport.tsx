'use client';

/**
 * SPEC-12 C: branch P&L, ROI and break-even (permission `finance.costs`).
 * Costs are entered on /reports/branch-costs; the report shows "no cost
 * data" until some are.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { formatKes } from '@optex/ui';
import type { BranchPnlResponse, BranchPnlRow, BreakEven } from '@optex/api-client';
import { api } from '@/lib/api';
import { LoadError, downloadCsv, errorMessage, toastError, todayStamp } from '@/lib/feedback';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Skeleton } from '../../ui/skeleton';
import { TableSkeleton } from '../../ui/table-skeleton';
import {
  DateRangePicker,
  SortHeader,
  fmtNum,
  isoDay,
  periodLabel,
  presetRange,
  type RangePreset,
} from './report-ui';

type SortKey =
  | 'name'
  | 'revenue'
  | 'grossMargin'
  | 'opex'
  | 'operatingProfit'
  | 'capex'
  | 'roi'
  | 'payback';

const SORT_VALUE: Record<Exclude<SortKey, 'name'>, (r: BranchPnlRow) => number | null> = {
  revenue: (r) => r.revenueKes,
  grossMargin: (r) => r.grossMarginKes,
  opex: (r) => r.opexKes,
  operatingProfit: (r) => r.operatingProfitKes,
  capex: (r) => r.capexToDateKes,
  roi: (r) => r.roiPct,
  payback: (r) => r.breakEven.paybackMonths,
};

function monthLabel(month: string | null): string {
  if (!month) return '';
  return new Date(`${month}T00:00:00`).toLocaleDateString('en-KE', {
    month: 'short',
    year: 'numeric',
  });
}

function BreakEvenCell({ b, branch }: { b: BreakEven; branch: boolean }) {
  if (!branch) return <span className="text-gray-400">—</span>;
  switch (b.status) {
    case 'no_capex':
      return <span className="text-gray-400">No capex</span>;
    case 'recovered':
      return <span className="font-medium text-green-700">Recovered</span>;
    case 'insufficient_data':
      return <span className="text-gray-400">Not enough data</span>;
    case 'not_yet_profitable':
      return <span className="font-medium text-red-600">Not yet profitable</span>;
    case 'estimate':
      return (
        <span>
          ~{fmtNum(b.paybackMonths)} months
          <span className="block text-xs text-gray-400">
            {fmtNum(b.monthsRemaining)} to go · {monthLabel(b.estimatedMonth)}
          </span>
        </span>
      );
  }
}

const money = (n: number) => (
  <span className={n < 0 ? 'text-red-600' : undefined}>{formatKes(n)}</span>
);

export function BranchPnlReport() {
  const [preset, setPreset] = useState<RangePreset>('mtd');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    return isoDay(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const [customTo, setCustomTo] = useState(() => isoDay(new Date()));
  const [sort, setSort] = useState<SortKey>('operatingProfit');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');

  const [data, setData] = useState<BranchPnlResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);

  const { from, to } = presetRange(preset, { from: customFrom, to: customTo });
  const rangeInvalid = !from || !to || from > to;

  useEffect(() => {
    if (rangeInvalid) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api.finance
      .branchPnl({ from, to })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(errorMessage(e, 'Could not load the branch P&L'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, rangeInvalid, reloadKey]);

  async function handleExport() {
    setExporting(true);
    try {
      const csv = await api.finance.branchPnlCsv({ from, to });
      downloadCsv(csv, `optex-branch-pnl-${from}-to-${to}-${todayStamp()}.csv`);
    } catch (e) {
      toastError(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  function handleSort(column: SortKey) {
    if (column === sort) setDir(dir === 'asc' ? 'desc' : 'asc');
    else {
      setSort(column);
      setDir(column === 'name' || column === 'payback' ? 'asc' : 'desc');
    }
  }

  const items = [...(data?.items ?? [])].sort((a, b) => {
    const sign = dir === 'asc' ? 1 : -1;
    if (sort === 'name') return sign * a.branchName.localeCompare(b.branchName);
    const va = SORT_VALUE[sort](a);
    const vb = SORT_VALUE[sort](b);
    if (va === null && vb === null) return a.branchName.localeCompare(b.branchName);
    if (va === null) return 1;
    if (vb === null) return -1;
    return sign * (va - vb) || a.branchName.localeCompare(b.branchName);
  });
  const t = data?.totals;
  const lowCoverage = items.some(
    (r) => r.unitsSold > 0 && r.costCoveragePct !== null && r.costCoveragePct < 100,
  );

  const th = (label: string, column: SortKey, title?: string) => (
    <SortHeader
      label={label}
      column={column}
      sort={sort}
      dir={dir}
      onSort={handleSort}
      align={column === 'name' ? 'left' : 'right'}
      title={title}
    />
  );

  const kpis = [
    { label: 'Revenue (excl. VAT)', value: t ? formatKes(t.revenueKes) : '—' },
    { label: 'Gross margin', value: t ? formatKes(t.grossMarginKes) : '—' },
    { label: 'Opex', value: t ? formatKes(t.opexKes) : '—' },
    { label: 'Operating profit', value: t ? formatKes(t.operatingProfitKes) : '—' },
    { label: 'Capex to date', value: t ? formatKes(t.capexToDateKes) : '—' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-bold text-gray-900">Branch P&amp;L</h2>
          <p className="mt-1 truncate text-gray-500">
            Profit, ROI and break-even by fulfilling branch
            {data ? ` · ${periodLabel(data.period)}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-end gap-2">
          <DateRangePicker
            preset={preset}
            onPreset={setPreset}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFrom={setCustomFrom}
            onCustomTo={setCustomTo}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={handleExport}
            disabled={exporting || rangeInvalid}
          >
            <Download className="mr-1 h-4 w-4" />
            {exporting ? 'Exporting…' : 'Export CSV'}
          </Button>
        </div>
      </div>

      {rangeInvalid && (
        <p className="text-sm text-amber-700">Pick a start date on or before the end date.</p>
      )}
      <LoadError message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />
      {data && !data.hasCostData && (
        <p className="rounded-lg border border-amber-100 bg-amber-50 p-3 text-sm text-amber-800">
          No cost data yet. Opex, ROI and break-even stay empty until capex and running costs are
          entered on{' '}
          <Link href="/reports/branch-costs" className="font-medium underline">
            Branch Costs
          </Link>
          .
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="p-5">
              <p className="text-sm text-gray-500">{k.label}</p>
              {loading && !data ? (
                <Skeleton className="mt-2 h-7 w-24" />
              ) : (
                <p className="mt-2 text-lg font-bold">{k.value}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profit and loss by branch</CardTitle>
          <CardDescription>
            Revenue is paid orders (processing, dispatched or delivered) excluding VAT, after
            discounts, including delivery and net of refunds. COGS is the goods-received cost of the
            units sold; units received without a cost add nothing, so check cost coverage. Opex
            includes monthly costs pro-rated by day. ROI is operating profit since the first cost
            entry divided by capex to date. Break-even is capex divided by the average monthly
            operating profit of the last three complete months.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {lowCoverage && (
            <p className="mb-3 text-xs text-amber-700">
              Some branches sold units with no recorded cost, so their COGS is understated and
              margins are overstated.
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  {th('Branch', 'name')}
                  {th('Revenue', 'revenue', 'Excl. VAT, net of refunds')}
                  <th className="px-2 py-2 text-right text-xs font-medium text-gray-500">COGS</th>
                  {th('Gross margin', 'grossMargin')}
                  {th('Opex', 'opex')}
                  {th('Operating profit', 'operatingProfit')}
                  {th('Capex to date', 'capex')}
                  {th('ROI', 'roi', 'Cumulative operating profit ÷ capex')}
                  {th('Break-even', 'payback')}
                </tr>
              </thead>
              {loading ? (
                <TableSkeleton cols={9} rows={Math.max(8, items.length)} />
              ) : (
                <tbody>
                  {items.map((r) => (
                    <tr
                      key={r.branchId ?? 'unattributed'}
                      className="border-b last:border-0 hover:bg-gray-50"
                    >
                      <td className="px-2 py-2.5">
                        <div className="font-medium">
                          {r.branchName}
                          {!r.isActive && (
                            <span className="ml-1 text-xs text-gray-400">(inactive)</span>
                          )}
                        </div>
                        <div className="text-xs text-gray-400">
                          {fmtNum(r.orders)} orders
                          {r.branchId && !r.hasCostData ? ' · no cost data' : ''}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-medium">
                        {formatKes(r.revenueKes)}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {formatKes(r.cogsKes)}
                        {r.unitsSold > 0 && (
                          <div className="text-xs text-gray-400">
                            {fmtNum(r.costCoveragePct, '%')} costed
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {money(r.grossMarginKes)}
                        <div className="text-xs text-gray-400">{fmtNum(r.grossMarginPct, '%')}</div>
                      </td>
                      <td className="px-2 py-2.5 text-right">{formatKes(r.opexKes)}</td>
                      <td className="px-2 py-2.5 text-right font-medium">
                        {money(r.operatingProfitKes)}
                        <div className="text-xs font-normal text-gray-400">
                          {fmtNum(r.operatingMarginPct, '%')}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right">{formatKes(r.capexToDateKes)}</td>
                      <td className="px-2 py-2.5 text-right">
                        {r.roiPct === null ? (
                          <span className="text-gray-400">—</span>
                        ) : (
                          <span className={r.roiPct < 0 ? 'text-red-600' : undefined}>
                            {fmtNum(r.roiPct, '%')}
                          </span>
                        )}
                        {r.investmentStart && (
                          <div className="text-xs text-gray-400">
                            since {monthLabel(r.investmentStart)}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <BreakEvenCell b={r.breakEven} branch={r.branchId !== null} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
          {!loading && !loadError && data && items.length === 0 && (
            <p className="py-6 text-center text-sm text-gray-400">No branches to report.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
