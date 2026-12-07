'use client';

/**
 * Low-stock list (wave 3). Every row is one product at one branch whose stock
 * is at or below its effective reorder point. The point resolves branch
 * override → product default → global default, and the `source` badge says
 * which one applied. With "Show all stock rows" on, every row is listed so
 * thresholds can be set before anything runs low.
 *
 * Writes need `inventory.reorder`. A branch-scoped caller can only set the
 * override for their own branch: product defaults and the global settings
 * are company-wide, so the API answers 403 `BRANCH_SCOPED_SETTING` and this
 * page hides those controls rather than offer them.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Pencil, RotateCcw, Search, X, Check } from 'lucide-react';
import { toast } from 'sonner';
import type {
  InventoryBranch,
  LowStockItem,
  LowStockQuery,
  LowStockSettings,
  PaginatedList,
} from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Skeleton } from '../../ui/skeleton';
import { LoadError, Pager, errorMessage, toastError } from '@/lib/feedback';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/user-context';

const PAGE_SIZE = 25;

type SortKey = NonNullable<LowStockQuery['sort']>;

const SORTS: { value: SortKey; label: string }[] = [
  { value: 'shortfall', label: 'Biggest shortfall' },
  { value: 'stock', label: 'Stock on hand' },
  { value: 'product_name', label: 'Product' },
  { value: 'branch_name', label: 'Branch' },
];

const SOURCE_STYLE: Record<LowStockItem['reorderPointSource'], string> = {
  branch: 'bg-indigo-50 text-[#2E3192] border-indigo-200',
  product: 'bg-sky-50 text-sky-700 border-sky-200',
  default: 'bg-gray-50 text-gray-600 border-gray-200',
};

const SOURCE_LABEL: Record<LowStockItem['reorderPointSource'], string> = {
  branch: 'Branch override',
  product: 'Product default',
  default: 'Global default',
};

/** Which threshold a row's inline editor is changing. */
type EditScope = 'branch' | 'product';

interface EditState {
  key: string;
  scope: EditScope;
  value: string;
}

const rowKey = (r: LowStockItem) => `${r.productId}:${r.branchId}`;

function parsePoint(value: string): number | null | 'invalid' {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : 'invalid';
}

export function LowStock() {
  const { user, ready, hasPermission } = useCurrentUser();
  const unscoped = ready && user?.branchId == null;
  const canReorder = ready && hasPermission('inventory.reorder');

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [sort, setSort] = useState<SortKey>('shortfall');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [includeAll, setIncludeAll] = useState(false);

  const [result, setResult] = useState<PaginatedList<LowStockItem> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [branches, setBranches] = useState<InventoryBranch[]>([]);

  const [edit, setEdit] = useState<EditState | null>(null);
  const [saving, setSaving] = useState(false);

  // Debounce the search box so each keystroke is not a request.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (!unscoped) return;
    api.admin.inventory
      .list()
      .then((inv) => setBranches(inv.branches))
      .catch(() => setBranches([]));
  }, [unscoped]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.admin.lowStock.list({
        page,
        pageSize: PAGE_SIZE,
        search: search || undefined,
        branchId: unscoped && branchId ? branchId : undefined,
        sort,
        sortDir,
        includeAll: includeAll || undefined,
      });
      setResult(data);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [page, search, branchId, sort, sortDir, includeAll, unscoped]);

  useEffect(() => {
    if (!ready) return;
    void load();
  }, [ready, load]);

  const startEdit = (row: LowStockItem, scope: EditScope) => {
    const current =
      scope === 'branch' && row.reorderPointSource === 'branch'
        ? String(row.reorderPoint)
        : scope === 'product' && row.reorderPointSource === 'product'
          ? String(row.reorderPoint)
          : '';
    setEdit({ key: rowKey(row), scope, value: current });
  };

  const save = async (row: LowStockItem, scope: EditScope, value: string | null) => {
    const parsed = value === null ? null : parsePoint(value);
    if (parsed === 'invalid') {
      toast.error('Reorder point must be a whole number from 0 to 100000.');
      return;
    }
    setSaving(true);
    try {
      await api.admin.lowStock.setReorderPoint({
        productId: row.productId,
        branchId: scope === 'branch' ? row.branchId : null,
        reorderPoint: parsed,
      });
      toast.success(
        parsed === null
          ? `${row.productName}: ${scope === 'branch' ? 'branch override' : 'product default'} cleared`
          : `${row.productName}: reorder point set to ${parsed}`,
      );
      setEdit(null);
      await load();
    } catch (e) {
      toastError(e, 'Could not save the reorder point');
    } finally {
      setSaving(false);
    }
  };

  const rows = result?.data ?? [];

  return (
    <div className="space-y-6">
      <LowStockSettingsCard editable={canReorder && unscoped} />

      <Card>
        <CardHeader>
          <CardTitle>{includeAll ? 'All stock rows' : 'Low stock'}</CardTitle>
          <CardDescription>
            {includeAll
              ? 'Every product at every branch, so reorder points can be set ahead of time.'
              : 'Products at or below their reorder point. Restock through Receiving or Transfers.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="relative min-w-[220px] flex-1">
              <span className="sr-only">Search products</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by product or SKU"
                maxLength={100}
                className="h-9 w-full rounded-md border border-gray-200 bg-white pl-9 pr-3 text-sm"
              />
            </label>
            {unscoped && (
              <label className="text-sm">
                <span className="mb-1 block text-xs font-medium text-gray-500">Branch</span>
                <select
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    setPage(1);
                  }}
                  className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm"
                >
                  <option value="">All branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-gray-500">Sort by</span>
              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as SortKey);
                  setPage(1);
                }}
                className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm"
              >
                {SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-gray-500">Order</span>
              <select
                value={sortDir}
                onChange={(e) => {
                  setSortDir(e.target.value as 'asc' | 'desc');
                  setPage(1);
                }}
                className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm"
              >
                <option value="desc">Descending</option>
                <option value="asc">Ascending</option>
              </select>
            </label>
            <label className="flex h-9 items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={includeAll}
                onChange={(e) => {
                  setIncludeAll(e.target.checked);
                  setPage(1);
                }}
              />
              Show all stock rows
            </label>
          </div>

          {error ? (
            <LoadError message={error} onRetry={() => void load()} />
          ) : loading && !result ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500">
              {includeAll
                ? 'No stock rows match these filters.'
                : 'Nothing is below its reorder point. 🎉'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="py-2 pr-3 font-medium">Product</th>
                    <th className="py-2 pr-3 font-medium">Branch</th>
                    <th className="py-2 pr-3 text-right font-medium">Stock</th>
                    <th className="py-2 pr-3 text-right font-medium">Reorder point</th>
                    <th className="py-2 pr-3 font-medium">Source</th>
                    <th className="py-2 pr-3 text-right font-medium">Shortfall</th>
                    {canReorder && <th className="py-2 font-medium">Threshold</th>}
                  </tr>
                </thead>
                <tbody className={loading ? 'opacity-60' : undefined}>
                  {rows.map((row) => {
                    const key = rowKey(row);
                    const editing = edit?.key === key ? edit : null;
                    return (
                      <tr key={key} className="border-b align-top last:border-0">
                        <td className="py-2 pr-3">
                          <div className="font-medium text-gray-900">{row.productName}</div>
                          <div className="text-xs text-gray-500">{row.sku}</div>
                        </td>
                        <td className="py-2 pr-3 text-gray-700">{row.branchName}</td>
                        <td
                          className={`py-2 pr-3 text-right font-medium ${
                            row.stock === 0
                              ? 'text-[#E53935]'
                              : row.isLow
                                ? 'text-amber-600'
                                : 'text-gray-900'
                          }`}
                        >
                          {row.stock}
                        </td>
                        <td className="py-2 pr-3 text-right">{row.reorderPoint}</td>
                        <td className="py-2 pr-3">
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${SOURCE_STYLE[row.reorderPointSource]}`}
                          >
                            {SOURCE_LABEL[row.reorderPointSource]}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-right">
                          {row.shortfall > 0 ? (
                            <span className="font-medium text-[#E53935]">{row.shortfall}</span>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        {canReorder && (
                          <td className="py-2">
                            {editing ? (
                              <form
                                className="flex items-center gap-1.5"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void save(row, editing.scope, editing.value);
                                }}
                              >
                                <span className="text-xs text-gray-500">
                                  {editing.scope === 'branch' ? 'This branch' : 'All branches'}
                                </span>
                                <input
                                  type="number"
                                  min={0}
                                  max={100000}
                                  step={1}
                                  aria-label={`Reorder point for ${row.productName}`}
                                  value={editing.value}
                                  onChange={(e) => setEdit({ ...editing, value: e.target.value })}
                                  className="h-8 w-20 rounded-md border border-gray-200 px-2 text-sm"
                                />
                                <Button
                                  type="submit"
                                  size="sm"
                                  disabled={saving}
                                  aria-label="Save reorder point"
                                  className="h-8 bg-[#2E3192] px-2 hover:bg-[#2E3192]/90"
                                >
                                  <Check className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={saving}
                                  aria-label="Cancel"
                                  className="h-8 px-2"
                                  onClick={() => setEdit(null)}
                                >
                                  <X className="h-4 w-4" />
                                </Button>
                              </form>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-xs"
                                  onClick={() => startEdit(row, 'branch')}
                                  disabled={saving}
                                >
                                  <Pencil className="h-3 w-3" />
                                  Branch
                                </Button>
                                {unscoped && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 px-2 text-xs"
                                    onClick={() => startEdit(row, 'product')}
                                    disabled={saving}
                                  >
                                    <Pencil className="h-3 w-3" />
                                    Product
                                  </Button>
                                )}
                                {row.reorderPointSource === 'branch' && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs"
                                    title="Remove the branch override and inherit the product or global default"
                                    onClick={() => void save(row, 'branch', null)}
                                    disabled={saving}
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    Inherit
                                  </Button>
                                )}
                                {unscoped && row.reorderPointSource === 'product' && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs"
                                    title="Remove the product default and inherit the global default"
                                    onClick={() => void save(row, 'product', null)}
                                    disabled={saving}
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    Inherit
                                  </Button>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {result && result.total > 0 && (
            <Pager
              page={result.page}
              pageSize={result.pageSize}
              total={result.total}
              onPage={setPage}
              disabled={loading}
            />
          )}
          <p className="text-xs text-gray-500">
            Leave a threshold empty and save to clear it. Restock from{' '}
            <Link href="/inventory/receiving" className="text-[#2E3192] hover:underline">
              Receiving
            </Link>{' '}
            or{' '}
            <Link href="/inventory/transfers" className="text-[#2E3192] hover:underline">
              Transfers
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

/** Global default reorder point + the daily low-stock email. */
function LowStockSettingsCard({ editable }: { editable: boolean }) {
  const [settings, setSettings] = useState<LowStockSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draftPoint, setDraftPoint] = useState('');
  const [draftAlert, setDraftAlert] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const s = await api.admin.lowStock.getSettings();
      setSettings(s);
      setDraftPoint(String(s.defaultReorderPoint));
      setDraftAlert(s.dailyAlert);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty =
    settings !== null &&
    (draftPoint.trim() !== String(settings.defaultReorderPoint) ||
      draftAlert !== settings.dailyAlert);

  const save = async () => {
    const parsed = parsePoint(draftPoint);
    if (parsed === null || parsed === 'invalid') {
      toast.error('Default reorder point must be a whole number from 0 to 100000.');
      return;
    }
    setSaving(true);
    try {
      const s = await api.admin.lowStock.updateSettings({
        defaultReorderPoint: parsed,
        dailyAlert: draftAlert,
      });
      setSettings(s);
      setDraftPoint(String(s.defaultReorderPoint));
      setDraftAlert(s.dailyAlert);
      toast.success('Low-stock settings saved');
    } catch (e) {
      toastError(e, 'Could not save low-stock settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Low-stock settings</CardTitle>
        <CardDescription>
          The global default applies to any product without its own or a branch threshold.
          {!editable && ' Only an unscoped user with reorder permission can change these.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <LoadError message={error} onRetry={() => void load()} />
        ) : !settings ? (
          <Skeleton className="h-10 w-80" />
        ) : (
          <div className="flex flex-wrap items-end gap-4">
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-gray-500">
                Default reorder point
              </span>
              <input
                type="number"
                min={0}
                max={100000}
                step={1}
                value={draftPoint}
                disabled={!editable || saving}
                onChange={(e) => setDraftPoint(e.target.value)}
                className="h-9 w-28 rounded-md border border-gray-200 px-2 text-sm disabled:bg-gray-50"
              />
            </label>
            <label className="flex h-9 items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={draftAlert}
                disabled={!editable || saving}
                onChange={(e) => setDraftAlert(e.target.checked)}
              />
              Daily low-stock email
            </label>
            {editable && (
              <Button
                onClick={() => void save()}
                disabled={!dirty || saving}
                className="bg-[#2E3192] hover:bg-[#2E3192]/90"
              >
                {saving ? 'Saving…' : 'Save settings'}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
