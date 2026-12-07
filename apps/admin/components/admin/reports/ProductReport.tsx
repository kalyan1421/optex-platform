'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { formatKes } from '@optex/ui';
import type {
  Branch,
  ProductReportGroup,
  ProductReportOnly,
  ProductReportQuery,
  ProductReportResponse,
  ProductReportRow,
  ProductReportSort,
} from '@optex/api-client';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/user-context';
import {
  LoadError,
  Pager,
  downloadCsv,
  errorMessage,
  toastError,
  todayStamp,
} from '@/lib/feedback';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Skeleton } from '../../ui/skeleton';
import { TableSkeleton } from '../../ui/table-skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import {
  Bar,
  DateRangePicker,
  SortHeader,
  fmtDate,
  fmtNum,
  isoDay,
  periodLabel,
  presetRange,
  type RangePreset,
} from './report-ui';

const PAGE_SIZE = 50;

const GROUP_LABELS: Record<ProductReportGroup, string> = {
  product: 'Product',
  brand: 'Brand',
  category: 'Category',
};

const ONLY_LABELS: Record<ProductReportOnly, string> = {
  all: 'All',
  sold: 'Sold in range',
  unsold: 'Not sold in range',
  never_sold: 'Never sold',
};

/** Columns that read best smallest-first when first clicked (the rest start largest-first). */
const ASC_FIRST: ProductReportSort[] = ['name', 'daysOfCover'];

export function ProductReport() {
  const { user } = useCurrentUser();
  const scopedBranch = user?.branchId ?? null;

  const [preset, setPreset] = useState<RangePreset>('30d');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return isoDay(d);
  });
  const [customTo, setCustomTo] = useState(() => isoDay(new Date()));
  const [branchId, setBranchId] = useState<string>('all');
  const [groupBy, setGroupBy] = useState<ProductReportGroup>('product');
  const [only, setOnly] = useState<ProductReportOnly>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ProductReportSort>('revenue');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [branches, setBranches] = useState<Branch[]>([]);
  const [data, setData] = useState<ProductReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);

  const { from, to } = presetRange(preset, { from: customFrom, to: customTo });
  const rangeInvalid = !from || !to || from > to;

  // Branch list for the filter (public, active branches). Not needed when
  // the caller is pinned to their own branch.
  useEffect(() => {
    if (scopedBranch) return;
    api.branches
      .list()
      .then(setBranches)
      .catch(() => setBranches([]));
  }, [scopedBranch]);

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Any filter change goes back to page 1.
  useEffect(() => {
    setPage(1);
  }, [from, to, branchId, groupBy, only, search, sort, dir]);

  const query: ProductReportQuery = {
    from,
    to,
    groupBy,
    only,
    sort,
    dir,
    ...(search ? { search } : {}),
    ...(!scopedBranch && branchId !== 'all' ? { branchId } : {}),
  };
  const queryKey = JSON.stringify(query);

  useEffect(() => {
    if (rangeInvalid) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api.admin.reports
      .products({ ...(JSON.parse(queryKey) as ProductReportQuery), page, pageSize: PAGE_SIZE })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(errorMessage(e, 'Could not load the product report'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey, page, rangeInvalid, reloadKey]);

  function handleSort(column: ProductReportSort) {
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
      const csv = await api.admin.reports.productsCsv(query);
      downloadCsv(csv, `optex-product-report-${groupBy}-${from}-to-${to}-${todayStamp()}.csv`);
    } catch (e) {
      toastError(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  const s = data?.summary;
  const header = (label: string, column: ProductReportSort, title?: string) => (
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
    {
      label: 'Revenue (excl. VAT)',
      value: s ? formatKes(s.revenueKes) : '—',
      sub: 'Line revenue, paid orders, before discounts, net of refunds',
    },
    {
      label: 'Gross margin',
      value: s && s.grossMarginKes != null ? formatKes(s.grossMarginKes) : '—',
      sub:
        s && s.grossMarginPct != null
          ? `${s.grossMarginPct}% on costed units · ${fmtNum(s.costCoveragePct, '%')} cost coverage`
          : 'No sold unit has a GRN cost yet',
    },
    {
      label: 'Units sold',
      value: fmtNum(s?.unitsSold),
      sub: `${fmtNum(s?.rowsSold)} ${GROUP_LABELS[groupBy].toLowerCase()}s sold`,
    },
    {
      label: 'Cancelled / refunded',
      value: s ? `${fmtNum(s.cancelledUnits)} / ${fmtNum(s.refundedUnits)}` : '—',
      sub: 'Units on orders in range',
    },
    {
      label: 'Never sold',
      value: fmtNum(s?.productsNeverSold),
      sub: s ? `${fmtNum(s.neverSoldStockUnits)} units on hand` : '',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Product Analysis</h2>
          <p className="mt-1 text-gray-500">
            Sales, returns, stock and sell-through
            {data ? ` · ${periodLabel(data.period)}` : ''}
            {scopedBranch ? ' · your branch' : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="p-5">
              <p className="text-sm text-gray-500">{k.label}</p>
              {loading && !data ? (
                <Skeleton className="mt-2 h-7 w-24" />
              ) : (
                <p className="mt-2 text-xl font-bold">{k.value}</p>
              )}
              <p className="mt-1 text-xs text-gray-400">{k.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <MoversCard
          title="Top movers"
          description="Most units sold in the range"
          rows={data?.topMovers ?? []}
          loading={loading && !data}
          barClass="bg-[#141776]"
        />
        <MoversCard
          title="Bottom movers"
          description="Fewest units sold (among items that sold)"
          rows={data?.bottomMovers ?? []}
          loading={loading && !data}
          barClass="bg-[#E53935]"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
          <CardDescription>
            Revenue = units × line price (frame + lens), excluding VAT, before promo discounts and
            net of recorded refunds, so it is lower than the order totals on the Branches report.
            Sell-through = sold ÷ (sold + stock on hand). Days of cover = stock ÷ average daily
            sales in the range. Stock is today&apos;s, not as of the range end. Margin uses the GRN
            cost of the serials sold; opening stock has no cost, so margin covers only the costed
            units (see Coverage) and is never estimated. The CSV export includes the margin columns.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Select value={groupBy} onValueChange={(v) => setGroupBy(v as ProductReportGroup)}>
              <SelectTrigger className="h-8 w-36" aria-label="Group by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(GROUP_LABELS) as ProductReportGroup[]).map((g) => (
                  <SelectItem key={g} value={g}>
                    By {GROUP_LABELS[g].toLowerCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={only} onValueChange={(v) => setOnly(v as ProductReportOnly)}>
              <SelectTrigger className="h-8 w-44" aria-label="Show">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(ONLY_LABELS) as ProductReportOnly[]).map((o) => (
                  <SelectItem key={o} value={o}>
                    {ONLY_LABELS[o]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!scopedBranch && (
              <Select value={branchId} onValueChange={setBranchId}>
                <SelectTrigger className="h-8 w-48" aria-label="Branch">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All branches</SelectItem>
                  {branches.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Input
              type="search"
              placeholder="Search name, SKU, brand…"
              aria-label="Search products"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-8 w-60"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  {header(GROUP_LABELS[groupBy], 'name')}
                  {header('Units', 'units')}
                  {header('Revenue (excl. VAT)', 'revenue')}
                  {header('Orders', 'orders')}
                  {header('Returns', 'returns', 'Cancelled + refunded units')}
                  {header('Avg price', 'asp', 'Average selling price')}
                  {header('Stock', 'stock')}
                  {header('Sell-through', 'sellThrough')}
                  {header('Cover (days)', 'daysOfCover')}
                  {header('Last sold', 'lastSold')}
                  <th className="px-2 py-2 text-right text-xs font-medium text-gray-500">COGS</th>
                  {header('Margin', 'margin', 'Gross margin on costed units, KES')}
                  {header('Margin %', 'marginPct', 'Gross margin ÷ revenue of costed units')}
                  <th
                    className="px-2 py-2 text-right text-xs font-medium text-gray-500"
                    title="Share of units sold that have a GRN cost"
                  >
                    Coverage
                  </th>
                </tr>
              </thead>
              {loading ? (
                <TableSkeleton cols={14} />
              ) : (
                <tbody>
                  {(data?.items ?? []).map((r) => (
                    <tr key={r.key} className="border-b last:border-0 hover:bg-gray-50">
                      <td className="px-2 py-2.5">
                        <div className="font-medium">{r.label}</div>
                        <div className="text-xs text-gray-400">
                          {groupBy === 'product'
                            ? [r.sku, r.brand, r.categoryName].filter(Boolean).join(' · ')
                            : `${r.productCount} product${r.productCount === 1 ? '' : 's'}`}
                          {!r.isActive && ' · inactive'}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right">{fmtNum(r.unitsSold)}</td>
                      <td className="px-2 py-2.5 text-right font-medium">
                        {formatKes(r.revenueKes)}
                      </td>
                      <td className="px-2 py-2.5 text-right">{fmtNum(r.orders)}</td>
                      <td className="px-2 py-2.5 text-right">
                        {fmtNum(r.cancelledUnits + r.refundedUnits)}
                        {r.returnRatePct != null && r.returnRatePct > 0 && (
                          <span className="ml-1 text-xs text-gray-400">({r.returnRatePct}%)</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {r.avgSellingPriceKes != null ? formatKes(r.avgSellingPriceKes) : '—'}
                      </td>
                      <td className="px-2 py-2.5 text-right">{fmtNum(r.currentStock)}</td>
                      <td className="px-2 py-2.5 text-right">{fmtNum(r.sellThroughPct, '%')}</td>
                      <td className="px-2 py-2.5 text-right">{fmtNum(r.daysOfCover)}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-right">
                        {r.neverSold ? (
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700">
                            Never sold
                          </span>
                        ) : (
                          fmtDate(r.lastSoldAt)
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {r.cogsKes != null ? formatKes(r.cogsKes) : '—'}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {r.grossMarginKes != null ? formatKes(r.grossMarginKes) : '—'}
                      </td>
                      <td className="px-2 py-2.5 text-right">{fmtNum(r.grossMarginPct, '%')}</td>
                      <td className="px-2 py-2.5 text-right text-gray-500">
                        {fmtNum(r.costCoveragePct, '%')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
          {!loading && !loadError && data && data.items.length === 0 && (
            <p className="py-8 text-center text-sm text-gray-400">
              {search || only !== 'all'
                ? 'Nothing matches these filters.'
                : 'No products to report for this range.'}
            </p>
          )}
          {data && (
            <Pager
              page={page}
              pageSize={PAGE_SIZE}
              total={data.total}
              onPage={setPage}
              disabled={loading}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function MoversCard({
  title,
  description,
  rows,
  loading,
  barClass,
}: {
  title: string;
  description: string;
  rows: ProductReportRow[];
  loading: boolean;
  barClass: string;
}) {
  const max = Math.max(0, ...rows.map((r) => r.unitsSold));
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <Skeleton className="h-32 w-full" />
        ) : rows.length === 0 ? (
          <p className="py-4 text-center text-sm text-gray-400">No sales in this range yet.</p>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.key}>
                <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                  <span className="truncate font-medium">{r.label}</span>
                  <span className="shrink-0 text-gray-500">
                    {fmtNum(r.unitsSold)} units · {formatKes(r.revenueKes)}
                  </span>
                </div>
                <Bar value={r.unitsSold} max={max} className={barClass} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
