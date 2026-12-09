'use client';
import { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Eye,
  CheckCircle,
  FileText,
  AlertCircle,
  ExternalLink,
  Keyboard,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Skeleton } from '../ui/skeleton';
import { api } from '../../lib/api';
import { errorMessage, Pager } from '@/lib/feedback';

// ── Types ─────────────────────────────────────────────────────────────────────

interface CustomerStub {
  full_name: string | null;
  email: string | null;
  phone: string | null;
}

/** Postgres `numeric` can arrive as a JSON string from PostgREST. */
type Num = number | string | null;

interface PrescriptionRow {
  id: string;
  customer_id: string | null;
  file_url: string | null;
  /** `upload` (a file) or `manual` (typed in the app, migration 0108). */
  source?: string;
  sphere_od: Num;
  sphere_os: Num;
  cyl_od: Num;
  cyl_os: Num;
  axis_od: Num;
  axis_os: Num;
  add_od?: Num;
  add_os?: Num;
  pd: Num;
  pd_od?: Num;
  pd_os?: Num;
  status: 'pending' | 'processed';
  processed_at: string | null;
  created_at: string;
  customer: CustomerStub | null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function toNum(n: Num | undefined): number | null {
  if (n == null || n === '') return null;
  const v = typeof n === 'string' ? Number(n) : n;
  return Number.isFinite(v) ? v : null;
}

function fmtNum(n: Num | undefined, decimals = 2) {
  const v = toNum(n);
  if (v == null) return '—';
  return v.toFixed(decimals);
}

/** Dioptres the way a prescription writes them: always signed, e.g. +1.25. */
function fmtPower(n: Num | undefined) {
  const v = toNum(n);
  if (v == null) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
}

/** True when the customer typed the values in the app rather than sending a file. */
function isTyped(row: PrescriptionRow) {
  return row.source === 'manual' || !row.file_url;
}

/** One eye on one line, e.g. "SPH -1.25 · CYL -0.50 × 90° · ADD +1.50". */
function eyeLine(sph: Num, cyl: Num, axis: Num, add: Num | undefined) {
  const parts = [`SPH ${fmtPower(sph)}`];
  if (toNum(cyl) != null) {
    const ax = toNum(axis) != null ? ` × ${fmtNum(axis, 0)}°` : '';
    parts.push(`CYL ${fmtPower(cyl)}${ax}`);
  }
  if (toNum(add) != null) parts.push(`ADD ${fmtPower(add)}`);
  return parts.join(' · ');
}

function pdLine(row: PrescriptionRow) {
  if (toNum(row.pd) != null) return `PD ${fmtNum(row.pd, 1)} mm`;
  if (toNum(row.pd_od) != null || toNum(row.pd_os) != null) {
    return `PD R ${fmtNum(row.pd_od, 1)} / L ${fmtNum(row.pd_os, 1)} mm`;
  }
  return null;
}

/** "Typed by customer" tag plus the values, shown where a file button would be. */
function TypedValues({ row }: { row: PrescriptionRow }) {
  const pd = pdLine(row);
  return (
    <div className="space-y-1">
      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-[#141776]">
        <Keyboard className="h-3 w-3" />
        Typed by customer
      </span>
      <div className="font-mono text-[11px] leading-4 text-gray-600">
        <p>R: {eyeLine(row.sphere_od, row.cyl_od, row.axis_od, row.add_od)}</p>
        <p>L: {eyeLine(row.sphere_os, row.cyl_os, row.axis_os, row.add_os)}</p>
        {pd && <p>{pd}</p>}
      </div>
    </div>
  );
}

// ── Table skeleton ────────────────────────────────────────────────────────────

function TableSkeleton({ cols, rows = 6 }: { cols: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i} className="border-b">
          {Array.from({ length: cols }).map((_, j) => (
            <td key={j} className="px-3 py-3">
              <Skeleton className="h-4 w-full" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

// ── Lens data grid ────────────────────────────────────────────────────────────

function LensGrid({ row }: { row: PrescriptionRow }) {
  const hasAnyLensData = [
    row.sphere_od,
    row.sphere_os,
    row.cyl_od,
    row.cyl_os,
    row.axis_od,
    row.axis_os,
    row.add_od,
    row.add_os,
    row.pd,
    row.pd_od,
    row.pd_os,
  ].some((v) => toNum(v) != null);
  const hasAdd = toNum(row.add_od) != null || toNum(row.add_os) != null;
  const pd = pdLine(row);

  if (!hasAnyLensData) {
    return <p className="text-sm italic text-gray-400">No lens data recorded</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full overflow-hidden rounded-lg border text-sm">
        <thead className="bg-gray-50">
          <tr>
            <th className="px-3 py-2 text-left text-xs font-medium text-gray-500">Eye</th>
            <th className="px-3 py-2 text-center text-xs font-medium text-gray-500">Sphere</th>
            <th className="px-3 py-2 text-center text-xs font-medium text-gray-500">Cyl</th>
            <th className="px-3 py-2 text-center text-xs font-medium text-gray-500">Axis</th>
            {hasAdd && (
              <th className="px-3 py-2 text-center text-xs font-medium text-gray-500">Add</th>
            )}
          </tr>
        </thead>
        <tbody>
          <tr className="border-t">
            <td className="px-3 py-2 font-medium text-gray-700">OD (Right)</td>
            <td className="px-3 py-2 text-center font-mono">{fmtPower(row.sphere_od)}</td>
            <td className="px-3 py-2 text-center font-mono">{fmtPower(row.cyl_od)}</td>
            <td className="px-3 py-2 text-center font-mono">{fmtNum(row.axis_od, 0)}&deg;</td>
            {hasAdd && <td className="px-3 py-2 text-center font-mono">{fmtPower(row.add_od)}</td>}
          </tr>
          <tr className="border-t bg-gray-50/50">
            <td className="px-3 py-2 font-medium text-gray-700">OS (Left)</td>
            <td className="px-3 py-2 text-center font-mono">{fmtPower(row.sphere_os)}</td>
            <td className="px-3 py-2 text-center font-mono">{fmtPower(row.cyl_os)}</td>
            <td className="px-3 py-2 text-center font-mono">{fmtNum(row.axis_os, 0)}&deg;</td>
            {hasAdd && <td className="px-3 py-2 text-center font-mono">{fmtPower(row.add_os)}</td>}
          </tr>
        </tbody>
      </table>
      {pd && <p className="mt-2 text-sm text-gray-600">{pd}</p>}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

/** Rows per page; search, status filter and paging run server-side (wave 3). */
const PAGE_SIZE = 20;

export function Prescriptions() {
  const [prescriptions, setPrescriptions] = useState<PrescriptionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  /** Per-status totals from the server, for the summary tiles. */
  const [summary, setSummary] = useState<{ pending: number; processed: number } | null>(null);
  const [statusFilter, setStatusFilter] = useState<'All' | 'pending' | 'processed'>('All');
  const [viewItem, setViewItem] = useState<PrescriptionRow | null>(null);
  const [viewLoading, setViewLoading] = useState(false);
  /** Validation message from the API for status / download actions. */
  const [actionError, setActionError] = useState('');

  // ── Fetch ──────────────────────────────────────────────────────────────────

  // Debounced so a keystroke is not a request; a new search goes to page 1.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Wave 3: the endpoint pages, searches and filters server-side and
      // returns per-status totals, so the tiles are real totals rather than
      // counts of whatever happened to be loaded (the old 500-row cap).
      const res = await api.admin.prescriptions.list({
        page,
        pageSize: PAGE_SIZE,
        search: debouncedSearch || undefined,
        status: statusFilter === 'All' ? undefined : statusFilter,
      });
      setPrescriptions(res.data as unknown as PrescriptionRow[]);
      setTotal(res.total);
      setSummary(res.summary);
    } catch (err) {
      setError(errorMessage(err, 'Failed to load prescriptions'));
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, statusFilter]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  // ── Computed summary ───────────────────────────────────────────────────────

  const pendingCount = summary?.pending ?? 0;
  const processedCount = summary?.processed ?? 0;
  // `total` is the filtered count; with a status filter on, the tile still
  // shows every prescription.
  const totalCount = statusFilter === 'All' ? total : pendingCount + processedCount;

  // ── Mark processed ─────────────────────────────────────────────────────────

  function markProcessed(id: string) {
    const now = new Date().toISOString();
    // Optimistic update; rolled back if the API rejects.
    setPrescriptions((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status: 'processed', processed_at: now } : p)),
    );
    void (async () => {
      try {
        // `processed_at` is stamped server-side to match the status, so the
        // two can never disagree. The response carries the authoritative row.
        const updated = await api.admin.prescriptions.updateStatus(id, { status: 'processed' });
        setPrescriptions((prev) =>
          prev.map((p) =>
            p.id === id ? { ...p, status: updated.status, processed_at: updated.processed_at } : p,
          ),
        );
        setSummary((sm) =>
          sm ? { pending: Math.max(0, sm.pending - 1), processed: sm.processed + 1 } : sm,
        );
        setActionError('');
      } catch (err) {
        setPrescriptions((prev) =>
          prev.map((p) => (p.id === id ? { ...p, status: 'pending', processed_at: null } : p)),
        );
        console.error('Failed to mark processed:', err);
        setActionError((err as Error)?.message ?? 'Could not mark the prescription processed.');
      }
    })();
  }

  // ── View file ──────────────────────────────────────────────────────────────

  function viewFile(row: PrescriptionRow) {
    if (!row.file_url) return;
    setViewLoading(true);
    void (async () => {
      try {
        // The API re-checks that the row exists and signs the stored object
        // path itself. Signing from the browser meant the client decided which
        // object path to sign — health data under the DPA 2019 should not be
        // reachable that way.
        const { url } = await api.admin.prescriptions.download(row.id);
        window.open(url, '_blank', 'noopener,noreferrer');
        setActionError('');
      } catch (err) {
        console.error('View file error:', err);
        setActionError((err as Error)?.message ?? 'Could not open the prescription file.');
      } finally {
        setViewLoading(false);
      }
    })();
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Prescriptions</h2>
        <p className="mt-1 text-gray-500">
          Review and process prescriptions customers uploaded or typed in
        </p>
        {actionError && (
          <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{actionError}</p>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
          <Button variant="ghost" size="sm" onClick={fetchAll} className="ml-auto">
            Retry
          </Button>
        </div>
      )}

      {!loading && pendingCount > 0 && (
        <div className="flex items-center gap-3 rounded-lg border border-yellow-200 bg-yellow-50 p-4">
          <FileText className="h-5 w-5 shrink-0 text-yellow-600" />
          <p className="text-sm font-medium text-yellow-800">
            {pendingCount} prescription(s) awaiting processing
          </p>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="h-10 w-3 shrink-0 rounded-full bg-[#141776]" />
              <div>
                <p className="text-sm text-gray-500">Total</p>
                {loading ? (
                  <Skeleton className="mt-1 h-6 w-12" />
                ) : (
                  <p className="text-xl font-bold">{totalCount}</p>
                )}
                <p className="text-xs text-gray-400">All prescriptions</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="h-10 w-3 shrink-0 rounded-full bg-amber-500" />
              <div>
                <p className="text-sm text-gray-500">Pending</p>
                {loading ? (
                  <Skeleton className="mt-1 h-6 w-12" />
                ) : (
                  <p className="text-xl font-bold">{pendingCount}</p>
                )}
                <p className="text-xs text-gray-400">Awaiting review</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="h-10 w-3 shrink-0 rounded-full bg-green-600" />
              <div>
                <p className="text-sm text-gray-500">Processed</p>
                {loading ? (
                  <Skeleton className="mt-1 h-6 w-12" />
                ) : (
                  <p className="text-xl font-bold">{processedCount}</p>
                )}
                <p className="text-xs text-gray-400">Reviewed and done</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <CardTitle>Prescription Queue</CardTitle>
              <CardDescription>{loading ? '…' : `${total} records`}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex gap-1">
                {(['All', 'pending', 'processed'] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => {
                      setStatusFilter(s);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                      statusFilter === s
                        ? 'bg-[#141776] text-white'
                        : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search name or email…"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-52 pl-9"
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
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Date</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">
                    Customer
                  </th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Email</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Status</th>
                  <th className="px-3 py-3 text-left text-sm font-medium text-gray-700">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <TableSkeleton cols={5} />
                ) : prescriptions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-sm text-gray-400">
                      No prescriptions found
                    </td>
                  </tr>
                ) : (
                  prescriptions.map((p) => (
                    <tr key={p.id} className="border-b hover:bg-gray-50">
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-gray-500">
                        {fmtDate(p.created_at)}
                      </td>
                      <td className="px-3 py-3">
                        <p className="text-sm font-medium">{p.customer?.full_name ?? '—'}</p>
                        {p.customer?.phone && (
                          <p className="text-xs text-gray-400">{p.customer.phone}</p>
                        )}
                      </td>
                      <td className="px-3 py-3 text-sm text-gray-600">
                        {p.customer?.email ?? '—'}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${
                            p.status === 'processed'
                              ? 'bg-green-100 text-green-700'
                              : 'bg-yellow-100 text-yellow-700'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        {isTyped(p) && (
                          <div className="mb-2">
                            <TypedValues row={p} />
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setViewItem(p)}
                            className="h-7 px-2 text-xs"
                          >
                            <Eye className="mr-1 h-3.5 w-3.5" />
                            Details
                          </Button>
                          {!isTyped(p) && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => viewFile(p)}
                              disabled={viewLoading}
                              className="h-7 px-2 text-xs"
                            >
                              <ExternalLink className="mr-1 h-3.5 w-3.5" />
                              View File
                            </Button>
                          )}
                          {p.status === 'pending' && (
                            <Button
                              size="sm"
                              onClick={() => markProcessed(p.id)}
                              className="h-7 bg-green-600 px-2 text-xs hover:bg-green-700"
                            >
                              <CheckCircle className="mr-1 h-3.5 w-3.5" />
                              Mark Processed
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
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

      {/* ── Detail / lens dialog ── */}
      <Dialog open={!!viewItem} onOpenChange={(open) => !open && setViewItem(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Prescription — {viewItem?.customer?.full_name ?? 'Unknown Customer'}
            </DialogTitle>
            <DialogDescription>
              {viewItem && isTyped(viewItem) ? 'Typed in' : 'Uploaded'}{' '}
              {viewItem ? fmtDate(viewItem.created_at) : ''} ·{' '}
              <span
                className={`font-medium capitalize ${
                  viewItem?.status === 'processed' ? 'text-green-700' : 'text-amber-700'
                }`}
              >
                {viewItem?.status}
              </span>
            </DialogDescription>
          </DialogHeader>

          {viewItem && (
            <div className="space-y-4">
              {/* Customer info */}
              <div className="space-y-1 rounded-lg bg-gray-50 p-3 text-sm">
                {viewItem.customer?.email && (
                  <p>
                    <span className="font-medium text-gray-500">Email: </span>
                    {viewItem.customer.email}
                  </p>
                )}
                {viewItem.customer?.phone && (
                  <p>
                    <span className="font-medium text-gray-500">Phone: </span>
                    {viewItem.customer.phone}
                  </p>
                )}
                {viewItem.processed_at && (
                  <p>
                    <span className="font-medium text-gray-500">Processed: </span>
                    {fmtDate(viewItem.processed_at)}
                  </p>
                )}
              </div>

              {/* Lens data */}
              <div>
                <p className="mb-2 text-sm font-medium text-gray-700">Lens Prescription Data</p>
                <LensGrid row={viewItem} />
              </div>

              {/* Typed in the app: there is no file to open. */}
              {isTyped(viewItem) && (
                <div className="flex items-start gap-3 rounded-lg bg-indigo-50 p-3">
                  <Keyboard className="mt-0.5 h-5 w-5 shrink-0 text-[#141776]" />
                  <div>
                    <p className="text-sm font-medium text-[#141776]">Typed by customer</p>
                    <p className="mt-0.5 text-xs text-gray-600">
                      The customer entered these values in the app. There is no file to open, so
                      check them with the customer before lenses are made.
                    </p>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-1">
                <Button variant="outline" onClick={() => setViewItem(null)}>
                  Close
                </Button>
                {!isTyped(viewItem) && (
                  <Button
                    variant="outline"
                    onClick={() => viewFile(viewItem)}
                    disabled={viewLoading}
                  >
                    <ExternalLink className="mr-2 h-4 w-4" />
                    Open File
                  </Button>
                )}
                {viewItem.status === 'pending' && (
                  <Button
                    onClick={() => {
                      markProcessed(viewItem.id);
                      setViewItem(null);
                    }}
                    className="bg-green-600 hover:bg-green-700"
                  >
                    <CheckCircle className="mr-2 h-4 w-4" />
                    Mark as Processed
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
