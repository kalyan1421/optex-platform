'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Download, AlertTriangle, Search } from 'lucide-react';
import type { AdminInventoryQuery, Category, InventoryResponse } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { LoadError, Pager, errorMessage, toastError, todayStamp } from '@/lib/feedback';
import { api } from '@/lib/api';
import { InventoryNav } from './inventory/InventoryNav';

interface BranchMeta {
  id: string;
  name: string;
}

interface PivotedItem {
  productId: string;
  name: string;
  sku: string;
  category: string;
  stocks: Record<string, number>;
}

/** Products per page. The API pages the grid by product (max 200). */
const PAGE_SIZE = 50;
/** Page size used when exporting every page to CSV. */
const EXPORT_PAGE_SIZE = 200;
/** Skeleton rows while a page loads, so the card does not jump when it arrives. */
const SKELETON_ROWS = 12;
/** Branch columns drawn while the first page loads (the real count is unknown). */
const SKELETON_BRANCH_COLS = 3;

// Grid colouring only. Whether a row is actually "low" is decided by the
// server against each row's reorder point — see the Low stock tab.
const LOW = 4;

function stockColor(n: number): string {
  if (n === 0) return 'bg-red-500';
  if (n <= LOW) return 'bg-amber-400';
  return 'bg-green-500';
}

/**
 * R2 (CR-01) retired direct stock edits: `PATCH /admin/inventory` is gone —
 * stock is derived from the ledger (GRN, transfers, adjustments, counts) and
 * never set directly, so a number here is a readout, not an input. Changing
 * it is done on the sibling tabs, each of which records a reason.
 */
function StockCell({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className={`h-2.5 w-2.5 rounded-full ${stockColor(value)}`} />
      <span className="text-sm">{value}</span>
    </div>
  );
}

/**
 * Pivot one API page into grid rows: one per product (in the server's order,
 * including products with no stock rows yet), one cell per branch, 0 where
 * there is no row.
 */
function pivot(res: InventoryResponse): PivotedItem[] {
  const rows = new Map<string, PivotedItem>();
  // `products` arrived with server paging; an API deployed before it sends
  // only `items`, so fall back to the products those rows carry.
  const products = res.products ?? [
    ...new Map(res.items.map((i) => [i.product_id, i.product])).values(),
  ];
  for (const p of products) {
    rows.set(p.id, {
      productId: p.id,
      name: p.name,
      sku: p.sku,
      category: p.category_name ?? '',
      stocks: Object.fromEntries(res.branches.map((b) => [b.id, 0])),
    });
  }
  for (const row of res.items) {
    const item = rows.get(row.product_id);
    if (item && row.branch_id in item.stocks) item.stocks[row.branch_id] = row.stock;
  }
  return [...rows.values()];
}

const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;

function toCsv(items: PivotedItem[], branches: BranchMeta[]): string {
  const header = ['Name', 'SKU', 'Category', ...branches.map((b) => b.name), 'Total']
    .map(csvCell)
    .join(',');
  const rows = items.map((item) => {
    const branchStocks = branches.map((b) => item.stocks[b.id] ?? 0);
    const total = branchStocks.reduce((a, c) => a + c, 0);
    return [
      csvCell(item.name),
      csvCell(item.sku),
      csvCell(item.category),
      ...branchStocks,
      total,
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

function SkeletonRow({ cols }: { cols: number }) {
  return (
    <tr className="border-b">
      {Array.from({ length: cols }).map((_, i) => (
        <td key={i} className="px-3 py-3">
          {/* h-5 = the 20px line height of a real cell, so rows keep their height */}
          <Skeleton className="h-5 w-16" />
        </td>
      ))}
    </tr>
  );
}

export function Inventory() {
  const [items, setItems] = useState<PivotedItem[]>([]);
  const [branches, setBranches] = useState<BranchMeta[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [lowStockCount, setLowStockCount] = useState<number | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [exporting, setExporting] = useState(false);

  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api.admin.lowStock
      .count()
      .then(({ count }) => {
        if (!cancelled) setLowStockCount(count);
      })
      // The notice is a pointer to the Low stock tab; a failure just hides it.
      .catch(() => {});
    api.catalog
      .listCategories()
      .then((list) => {
        if (!cancelled) setCategories(list);
      })
      // Without categories the filter just offers "All categories".
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Search is server-side and debounced so a keystroke is not a request; any
  // change of query goes back to page 1 (same pattern as Customers).
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const filters: AdminInventoryQuery = {
    search: debouncedSearch || undefined,
    categoryId: categoryId || undefined,
    lowStockOnly: lowStockOnly || undefined,
    includeInactive: includeInactive || undefined,
  };
  const filterKey = JSON.stringify(filters);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await api.admin.inventory.list({
          ...(JSON.parse(filterKey) as AdminInventoryQuery),
          page,
          limit: PAGE_SIZE,
        });
        // A response that arrived after the query changed is stale.
        if (cancelled) return;
        setBranches(res.branches.map((b) => ({ id: b.id, name: b.name })));
        setItems(pivot(res));
        setTotal(res.total);
      } catch (e) {
        if (!cancelled) setLoadError(errorMessage(e, 'Could not load stock levels'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filterKey, page, reloadKey]);

  /** Exports every page matching the current filters, not just this one. */
  async function exportCSV() {
    setExporting(true);
    try {
      const all: PivotedItem[] = [];
      let exportBranches: BranchMeta[] = branches;
      for (let p = 1; ; p++) {
        const res = await api.admin.inventory.list({
          ...filters,
          page: p,
          limit: EXPORT_PAGE_SIZE,
        });
        exportBranches = res.branches;
        all.push(...pivot(res));
        if (!res.products?.length || p * EXPORT_PAGE_SIZE >= (res.total ?? 0)) break;
      }
      const blob = new Blob([toCsv(all, exportBranches)], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `inventory-report-${todayStamp()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toastError(e, 'Could not export stock levels');
    } finally {
      setExporting(false);
    }
  }

  const filtered = Boolean(debouncedSearch || categoryId || lowStockOnly || includeInactive);
  // Before the first page arrives the branch columns are unknown; draw
  // placeholders so the table already has roughly its final shape.
  const firstLoad = loading && branches.length === 0;
  const colCount = 5 + (firstLoad ? SKELETON_BRANCH_COLS : branches.length);
  const th = 'whitespace-nowrap px-3 py-3 text-left text-sm font-medium text-gray-700';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Inventory</h2>
          <p className="mt-1 text-gray-500">
            Stock levels per branch. To change a number, use Receiving, Transfers, Adjustments or
            Stock Counts — each records a reason and is logged.
          </p>
        </div>
        <Button variant="outline" onClick={() => void exportCSV()} disabled={loading || exporting}>
          <Download className="mr-2 h-4 w-4" />
          {exporting ? 'Exporting…' : 'Export CSV'}
        </Button>
      </div>

      <InventoryNav />

      <LoadError message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />

      {/*
        Legend, plus the low-stock pointer, in a box of fixed height. The
        pointer used to be a banner inserted ABOVE the grid once its count
        arrived, which pushed the whole card down (CLS). Below 1280px (the
        sidebar leaves ~700px) the two do not fit on one line, so the box
        reserves a second line there; on one fixed line the labels wrapped
        out of it and the pointer was cut off mid-word.
      */}
      <div className="flex h-12 flex-col items-start justify-center gap-1 text-sm text-gray-600 xl:h-6 xl:flex-row xl:items-center xl:justify-between xl:gap-4">
        <div className="flex items-center gap-4 whitespace-nowrap xl:gap-6">
          <div className="flex items-center gap-2">
            <div className="h-3 w-3 rounded-full bg-green-500" />
            <span>Good (&gt;{LOW})</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-3 w-3 rounded-full bg-amber-400" />
            <span>Low (1–{LOW})</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-3 w-3 rounded-full bg-red-500" />
            <span>Out of Stock (0)</span>
          </div>
        </div>
        {lowStockCount !== null && lowStockCount > 0 && (
          <Link
            href="/inventory/low-stock"
            className="flex min-w-0 max-w-full items-center gap-2 font-medium text-amber-800 hover:underline"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <span className="truncate">
              {lowStockCount} stock row{lowStockCount === 1 ? '' : 's'} at or below the reorder
              point — view low stock
            </span>
          </Link>
        )}
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-4">
            {/* Fixed width, so the count arriving cannot re-wrap the filters. */}
            <div className="w-64 shrink-0">
              <CardTitle>Stock Levels</CardTitle>
              <div className="mt-1.5 h-5">
                {loading ? (
                  <Skeleton className="h-5 w-40" />
                ) : (
                  <CardDescription className="truncate">
                    {`${total} ${filtered ? 'matching ' : ''}product${total === 1 ? '' : 's'} · ${branches.length} branch${branches.length === 1 ? '' : 'es'}`}
                  </CardDescription>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={lowStockOnly}
                  onChange={(e) => {
                    setLowStockOnly(e.target.checked);
                    setPage(1);
                  }}
                />
                Low stock only
              </label>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(e) => {
                    setIncludeInactive(e.target.checked);
                    setPage(1);
                  }}
                />
                Include inactive
              </label>
              <select
                aria-label="Filter by category"
                className="h-9 rounded-md border px-2 text-sm"
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="relative w-64">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  aria-label="Search products"
                  placeholder="Search name or SKU..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className={th}>Product</th>
                  <th className={th}>SKU</th>
                  <th className={th}>Category</th>
                  {firstLoad
                    ? Array.from({ length: SKELETON_BRANCH_COLS }).map((_, i) => (
                        <th key={i} className={th}>
                          <Skeleton className="h-5 w-20" />
                        </th>
                      ))
                    : branches.map((b) => (
                        <th key={b.id} className={th}>
                          {b.name}
                        </th>
                      ))}
                  <th className={th}>Total</th>
                  <th className={th}>Bar</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: Math.max(SKELETON_ROWS, items.length) }).map((_, i) => (
                    <SkeletonRow key={i} cols={colCount} />
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={colCount} className="px-3 py-10 text-center text-sm text-gray-500">
                      {filtered ? 'No products match these filters.' : 'No products yet.'}
                    </td>
                  </tr>
                ) : (
                  items.map((item) => {
                    const branchStocks = branches.map((b) => item.stocks[b.id] ?? 0);
                    const rowTotal = branchStocks.reduce((a, c) => a + c, 0);
                    const minStock = branchStocks.length > 0 ? Math.min(...branchStocks) : 0;
                    const maxTotal = 200;
                    return (
                      <tr key={item.productId} className="border-b hover:bg-gray-50">
                        <td className="whitespace-nowrap px-3 py-3 text-sm font-medium">
                          {item.name}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-sm text-gray-500">
                          {item.sku}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-sm">{item.category}</td>
                        {branches.map((b) => (
                          <td key={b.id} className="px-3 py-3">
                            <StockCell value={item.stocks[b.id] ?? 0} />
                          </td>
                        ))}
                        <td className="px-3 py-3 text-sm font-semibold">{rowTotal}</td>
                        <td className="w-32 px-3 py-3">
                          <div className="h-2 w-full rounded-full bg-gray-100">
                            <div
                              className={`h-2 rounded-full ${stockColor(minStock)}`}
                              style={{ width: `${Math.min((rowTotal / maxTotal) * 100, 100)}%` }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={page}
            pageSize={PAGE_SIZE}
            total={total}
            onPage={setPage}
            disabled={loading}
          />
        </CardContent>
      </Card>
    </div>
  );
}
