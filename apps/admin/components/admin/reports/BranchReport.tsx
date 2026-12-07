'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Bar as RBar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatKes } from '@optex/ui';
import type { BranchReportQuery, BranchReportResponse, BranchReportSort } from '@optex/api-client';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/user-context';
import { LoadError, downloadCsv, errorMessage, toastError, todayStamp } from '@/lib/feedback';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Skeleton } from '../../ui/skeleton';
import { TableSkeleton } from '../../ui/table-skeleton';
import {
  Bar,
  ChangeBadge,
  DateRangePicker,
  SortHeader,
  fmtNum,
  isoDay,
  periodLabel,
  presetRange,
  type RangePreset,
} from './report-ui';

const ASC_FIRST: BranchReportSort[] = ['rank', 'name'];

export function BranchReport() {
  const { user } = useCurrentUser();
  const [preset, setPreset] = useState<RangePreset>('30d');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return isoDay(d);
  });
  const [customTo, setCustomTo] = useState(() => isoDay(new Date()));
  const [sort, setSort] = useState<BranchReportSort>('rank');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');

  const [data, setData] = useState<BranchReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);

  const { from, to } = presetRange(preset, { from: customFrom, to: customTo });
  const rangeInvalid = !from || !to || from > to;
  const query: BranchReportQuery = { from, to, sort, dir };
  const queryKey = JSON.stringify(query);

  useEffect(() => {
    if (rangeInvalid) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api.admin.reports
      .branches(JSON.parse(queryKey) as BranchReportQuery)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(errorMessage(e, 'Could not load the branch report'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey, rangeInvalid, reloadKey]);

  function handleSort(column: BranchReportSort) {
    if (column === sort) {
      setDir(dir === 'asc' ? 'desc' : 'asc');
    } else {
      setSort(column);
      setDir(ASC_FIRST.includes(column) ? 'asc' : 'desc');
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      const csv = await api.admin.reports.branchesCsv(query);
      downloadCsv(csv, `optex-branch-report-${from}-to-${to}-${todayStamp()}.csv`);
    } catch (e) {
      toastError(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  // Known before the report loads (from /auth/me), so the scope notice and the
  // chart card are laid out from the first paint instead of appearing later.
  const scoped = data?.scoped ?? Boolean(user?.branchId);
  const t = data?.totals;
  const items = data?.items ?? [];
  const maxRevenue = Math.max(0, ...items.map((r) => r.revenueKes));
  const hasActivity = items.some((r) => r.revenueKes > 0 || r.appointments > 0);
  const chartData = [...items]
    .filter((r) => r.revenueKes > 0 || r.previousRevenueKes > 0)
    .sort((a, b) => b.revenueKes - a.revenueKes)
    .slice(0, 15)
    .map((r) => ({ name: r.branchName, current: r.revenueKes, previous: r.previousRevenueKes }));

  const header = (label: string, column: BranchReportSort, title?: string) => (
    <SortHeader
      label={label}
      column={column}
      sort={sort}
      dir={dir}
      onSort={handleSort}
      align={column === 'name' || column === 'rank' ? 'left' : 'right'}
      title={title}
    />
  );

  const kpis = [
    {
      label: 'Revenue (incl. VAT)',
      value: t ? formatKes(t.revenueKes) : '—',
      extra: t ? <ChangeBadge value={t.changePct} /> : null,
    },
    { label: 'Orders', value: fmtNum(t?.orders), extra: null },
    { label: 'Average order value', value: t ? formatKes(t.aovKes) : '—', extra: null },
    {
      label: 'COD / online',
      value: t ? `${formatKes(t.codRevenueKes)} / ${formatKes(t.onlineRevenueKes)}` : '—',
      extra: null,
    },
    {
      label: 'Appointment conversion',
      value: fmtNum(t?.conversionPct, '%'),
      extra: t ? (
        <span className="text-xs text-gray-400">
          {fmtNum(t.convertedAppointments)} of {fmtNum(t.appointments)}
        </span>
      ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      {/*
        Layout stability: the title block is `flex-1 min-w-0` and its subtitle
        one truncated line, so the period text arriving with the data cannot
        widen it enough to wrap the filters onto a new row (which pushed the
        filters and everything below down by ~44px).
      */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-bold text-gray-900">Branch Ranking</h2>
          <p className="mt-1 truncate text-gray-500">
            Revenue by fulfilling branch
            {data ? ` · ${periodLabel(data.period)} vs ${periodLabel(data.previousPeriod)}` : ''}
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
      {scoped && (
        <p className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800">
          You are seeing your own branch.
          {data ? ` Its rank is out of ${data.rankedBranches} branches.` : ''}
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
              {/* Reserved line: the change badge / sub-count arrives with the data. */}
              <div className="mt-1 h-5">{k.extra}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {!scoped && (
        <Card>
          <CardHeader>
            <CardTitle>Revenue by branch</CardTitle>
            <CardDescription>This period vs the previous period of the same length</CardDescription>
          </CardHeader>
          <CardContent>
            {loading && !data ? (
              <Skeleton className="h-[300px] w-full" />
            ) : chartData.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-400">
                No branch revenue in either period.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
                  <YAxis tickFormatter={(v: number) => `${Math.round(v / 1000)}K`} />
                  <Tooltip formatter={(v: number) => formatKes(v)} />
                  <Legend />
                  <RBar dataKey="current" name="This period" fill="#2E3192" radius={[3, 3, 0, 0]} />
                  <RBar
                    dataKey="previous"
                    name="Previous period"
                    fill="#c7c8e6"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Ranking</CardTitle>
          <CardDescription>
            Revenue is the order total of paid orders (processing, dispatched or delivered): after
            discounts, including 16% VAT and delivery, attributed to the branch that fulfilled them.
            &ldquo;Unattributed&rdquo; holds orders with no fulfilling branch. An appointment
            converts when the same customer places a paid order from the appointment day to{' '}
            {data?.conversionDays ?? 30} days after.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  {header('#', 'rank')}
                  {header('Branch', 'name')}
                  {header('Revenue (incl. VAT)', 'revenue')}
                  {header('Change', 'change', 'vs the previous period')}
                  {header('Orders', 'orders')}
                  {header('AOV', 'aov', 'Average order value')}
                  {header('Units', 'units')}
                  {header('COD share', 'codShare', 'Share of revenue paid cash on delivery')}
                  {header('Conversion', 'conversion', 'Appointments → orders')}
                </tr>
              </thead>
              {loading ? (
                <TableSkeleton cols={9} rows={Math.max(10, items.length)} />
              ) : (
                <tbody>
                  {items.map((r) => (
                    <tr
                      key={r.branchId ?? 'unattributed'}
                      className="border-b last:border-0 hover:bg-gray-50"
                    >
                      <td className="px-2 py-2.5">
                        {r.rank != null ? (
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#141776] text-xs font-medium text-white">
                            {r.rank}
                          </span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="font-medium">
                          {r.branchName}
                          {!r.isActive && (
                            <span className="ml-1 text-xs text-gray-400">(inactive)</span>
                          )}
                        </div>
                        <div className="mt-1 w-40">
                          <Bar value={r.revenueKes} max={maxRevenue} />
                        </div>
                        {r.previousRank != null && r.rank != null && r.previousRank !== r.rank && (
                          <div className="mt-0.5 text-xs text-gray-400">was #{r.previousRank}</div>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right font-medium">
                        {formatKes(r.revenueKes)}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <ChangeBadge value={r.changePct} />
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {fmtNum(r.orders)}
                        <div className="text-xs text-gray-400">
                          {fmtNum(r.codOrders)} COD · {fmtNum(r.onlineOrders)} online
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right">{formatKes(r.aovKes)}</td>
                      <td className="px-2 py-2.5 text-right">{fmtNum(r.units)}</td>
                      <td className="px-2 py-2.5 text-right">{fmtNum(r.codSharePct, '%')}</td>
                      <td className="px-2 py-2.5 text-right">
                        {fmtNum(r.conversionPct, '%')}
                        <div className="text-xs text-gray-400">
                          {fmtNum(r.convertedAppointments)}/{fmtNum(r.appointments)} appts
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
          {!loading && !loadError && data && (items.length === 0 || !hasActivity) && (
            <p className="py-6 text-center text-sm text-gray-400">
              No paid orders or appointments in this range.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
