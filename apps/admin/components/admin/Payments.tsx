'use client';
import { useState, useEffect, useCallback } from 'react';
import {
  RefreshCw,
  CheckCircle,
  AlertCircle,
  Download,
  Link2,
  RotateCw,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Skeleton } from '../ui/skeleton';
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
import { RefundsLedger } from './payments/RefundsLedger';
import type { AdminPayment, PaymentProvider, PaymentsNeedingAttention } from '@optex/api-client';

// ── Types ────────────────────────────────────────────────────────────────────

interface CodOrder {
  id: string;
  order_number: string;
  total_kes: number;
  status: string;
  payment_status: string;
  created_at: string;
}

/** One independently-loaded section of the page. */
interface Section<T> {
  items: T[];
  total: number;
  page: number;
  loading: boolean;
  error: string | null;
}

function emptySection<T>(): Section<T> {
  return { items: [], total: 0, page: 1, loading: true, error: null };
}

const PAGE_SIZE = 25;

type ResolveTarget =
  | { kind: 'order'; orderId: string; label: string; amountKes: number | null }
  | { kind: 'transaction'; transactionId: string; label: string; amountKes: number | null };

// ── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function fmtKes(n: number | null) {
  if (n == null) return '—';
  return n.toLocaleString('en-KE');
}

function StatusBadge({ status }: { status: string }) {
  const s = status.toLowerCase();
  const cls =
    s === 'matched' || s === 'paid' || s === 'completed' || s === 'cash collected'
      ? 'bg-green-100 text-green-700'
      : s === 'failed'
        ? 'bg-red-100 text-red-700'
        : s === 'pending'
          ? 'bg-blue-100 text-blue-700'
          : 'bg-amber-100 text-amber-700'; // unmatched / unknown

  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{status}</span>;
}

function TableSkeleton({ cols, rows = 5 }: { cols: number; rows?: number }) {
  return (
    <tbody>
      {Array.from({ length: rows }).map((_, i) => (
        <tr key={i} className="border-b">
          {Array.from({ length: cols }).map((_, j) => (
            <td key={j} className="px-3 py-3">
              <Skeleton className="h-4 w-full" />
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

const TH = 'px-3 py-3 text-left text-sm font-medium text-gray-700';

// ── Main component ────────────────────────────────────────────────────────────

export function Payments() {
  const { hasPermission, ready } = useCurrentUser();
  // The Accountant role holds payments.read + payments.reconcile but not
  // orders.read, so the COD tab (which reads the orders list) is only loaded
  // and shown for roles that can actually read orders. Before this, one 403
  // on the COD request failed the whole Promise.all and blanked the page.
  const canReadOrders = hasPermission('orders.read');
  const canReconcile = hasPermission('payments.reconcile');
  // C8: recording cash on delivery is an order write (orders.write).
  const canCollectCod = hasPermission('orders.write');

  const [mpesa, setMpesa] = useState<Section<AdminPayment>>(emptySection);
  const [pesapal, setPesapal] = useState<Section<AdminPayment>>(emptySection);
  const [cod, setCod] = useState<Section<CodOrder>>(emptySection);
  // SPEC-06 R5 + R7 — money the system deliberately does not act on.
  const [attention, setAttention] = useState<PaymentsNeedingAttention | null>(null);
  const [attentionError, setAttentionError] = useState<string | null>(null);
  const [attentionLoading, setAttentionLoading] = useState(true);
  // Exact per-status counts across all pages (pageSize 1 → only `total` used).
  const [counts, setCounts] = useState<{ pending: number; failed: number } | null>(null);
  const [tab, setTab] = useState<string | null>(null);
  // The tab the page opens on, decided once when the first attention load
  // settles (see `activeTab`).
  const [openingTab, setOpeningTab] = useState<string | null>(null);

  // Reconcile (link) dialog state
  const [reconcileRow, setReconcileRow] = useState<AdminPayment | null>(null);
  const [reconcileOrderNum, setReconcileOrderNum] = useState('');
  const [reconciling, setReconciling] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);

  // Re-query provider
  const [requeryingId, setRequeryingId] = useState<string | null>(null);

  // C8 — "Mark cash collected" on a COD order
  const [codTarget, setCodTarget] = useState<CodOrder | null>(null);
  const [codNote, setCodNote] = useState('');
  const [codBusy, setCodBusy] = useState(false);
  const [codError, setCodError] = useState<string | null>(null);

  // Export
  const [exporting, setExporting] = useState<PaymentProvider | null>(null);

  // Resolve attention item
  const [resolveTarget, setResolveTarget] = useState<ResolveTarget | null>(null);
  const [resolveOutcome, setResolveOutcome] = useState<'refunded_manually' | 'no_action' | ''>('');
  const [resolveNote, setResolveNote] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const loadProvider = useCallback(async (provider: PaymentProvider, page: number) => {
    const set = provider === 'mpesa' ? setMpesa : setPesapal;
    set((s) => ({ ...s, page, loading: true, error: null }));
    try {
      const res = await api.admin.payments.list({ provider, page, pageSize: PAGE_SIZE });
      set({ items: res.items, total: res.total, page, loading: false, error: null });
    } catch (e) {
      set((s) => ({ ...s, loading: false, error: errorMessage(e, 'Failed to load payments') }));
    }
  }, []);

  const loadCod = useCallback(async (page: number) => {
    setCod((s) => ({ ...s, page, loading: true, error: null }));
    try {
      const res = await api.admin.orders.list({ paymentMethod: 'cod', page, pageSize: PAGE_SIZE });
      setCod({
        items: res.data.map((o) => ({
          id: o.id,
          order_number: o.orderNumber,
          total_kes: o.totalKes,
          status: o.status,
          payment_status: o.paymentStatus,
          created_at: o.createdAt,
        })),
        total: res.total,
        page,
        loading: false,
        error: null,
      });
    } catch (e) {
      setCod((s) => ({
        ...s,
        loading: false,
        error: errorMessage(e, 'Failed to load COD orders'),
      }));
    }
  }, []);

  const loadAttention = useCallback(async () => {
    setAttentionLoading(true);
    setAttentionError(null);
    try {
      setAttention(await api.admin.payments.needingAttention());
    } catch (e) {
      setAttentionError(errorMessage(e, 'Failed to load items needing attention'));
    } finally {
      setAttentionLoading(false);
    }
  }, []);

  const loadCounts = useCallback(async () => {
    // allSettled: a failed count must not take the rest of the page with it.
    const results = await Promise.allSettled([
      api.admin.payments.list({ status: 'pending', pageSize: 1 }),
      api.admin.payments.list({ status: 'failed', pageSize: 1 }),
    ]);
    const [pending, failed] = results;
    if (pending.status === 'fulfilled' && failed.status === 'fulfilled') {
      setCounts({ pending: pending.value.total, failed: failed.value.total });
    } else {
      setCounts(null);
    }
  }, []);

  const fetchAll = useCallback(() => {
    // Every section loads and fails on its own — Promise.allSettled semantics,
    // one section's error never blanks the others.
    void Promise.allSettled([
      loadProvider('mpesa', 1),
      loadProvider('pesapal', 1),
      loadAttention(),
      loadCounts(),
      ...(canReadOrders ? [loadCod(1)] : []),
    ]);
  }, [canReadOrders, loadAttention, loadCod, loadCounts, loadProvider]);

  useEffect(() => {
    if (!ready) return;
    fetchAll();
  }, [ready, fetchAll]);

  // ── Computed summary ───────────────────────────────────────────────────────

  const collectedOnPage =
    mpesa.items
      .filter((r) => r.status === 'matched' || r.status === 'paid')
      .reduce((s, r) => s + (r.amountKes ?? 0), 0) +
    pesapal.items
      .filter((r) => r.status === 'matched' || r.status === 'completed' || r.status === 'paid')
      .reduce((s, r) => s + (r.amountKes ?? 0), 0);

  const unmatchedMpesa = mpesa.items.filter((r) => !r.orderId);
  const summaryLoading = mpesa.loading || pesapal.loading;

  // ── Reconcile (link) handler ───────────────────────────────────────────────

  function openReconcile(row: AdminPayment) {
    setReconcileRow(row);
    setReconcileOrderNum('');
    setReconcileError(null);
  }

  function closeReconcile() {
    setReconcileRow(null);
    setReconcileOrderNum('');
    setReconcileError(null);
  }

  function submitReconcile() {
    if (!reconcileRow || !reconcileOrderNum.trim()) return;
    setReconciling(true);
    setReconcileError(null);
    void (async () => {
      try {
        // The API links the orphan M-Pesa transaction to the order AND credits
        // it (sets payment_status=paid, advances status) in one server-side,
        // idempotent operation.
        await api.admin.payments.link(reconcileRow.id, {
          provider: 'mpesa',
          orderNumber: reconcileOrderNum.trim(),
        });
        closeReconcile();
        toast.success('Transaction linked to order');
        await loadProvider('mpesa', mpesa.page);
      } catch (err) {
        setReconcileError(errorMessage(err, 'Reconcile failed'));
      } finally {
        setReconciling(false);
      }
    })();
  }

  // ── Re-query provider ──────────────────────────────────────────────────────

  async function requery(row: AdminPayment) {
    setRequeryingId(row.id);
    try {
      const res = await api.admin.payments.reconcile(row.id, { provider: row.provider });
      if (res.changed) {
        toast.success(`${res.previousStatus} → ${res.status}. ${res.detail}`);
      } else {
        toast.info(`No change (${res.status}). ${res.detail}`);
      }
      await loadProvider(row.provider, row.provider === 'mpesa' ? mpesa.page : pesapal.page);
      void loadCounts();
    } catch (e) {
      toastError(e, 'Could not re-query the provider');
    } finally {
      setRequeryingId(null);
    }
  }

  // ── Export ────────────────────────────────────────────────────────────────

  async function exportCsv(provider: PaymentProvider) {
    setExporting(provider);
    try {
      const csv = await api.admin.payments.exportCsv({ provider });
      downloadCsv(csv, `optex-payments-${provider}-${todayStamp()}.csv`);
    } catch (e) {
      toastError(e, 'Export failed');
    } finally {
      setExporting(null);
    }
  }

  // ── COD cash collected ────────────────────────────────────────────────────

  async function submitCodCollected() {
    if (!codTarget) return;
    setCodBusy(true);
    setCodError(null);
    try {
      await api.admin.orders.markCodCollected(
        codTarget.id,
        codNote.trim() ? { note: codNote.trim() } : {},
      );
      toast.success(`Cash collected for ${codTarget.order_number}`);
      setCodTarget(null);
      setCodNote('');
      await loadCod(cod.page);
    } catch (e) {
      setCodError(errorMessage(e, 'Could not mark the cash as collected'));
    } finally {
      setCodBusy(false);
    }
  }

  // ── Resolve attention item ─────────────────────────────────────────────────

  function openResolve(target: ResolveTarget) {
    setResolveTarget(target);
    setResolveOutcome('');
    setResolveNote('');
    setResolveError(null);
  }

  async function submitResolve() {
    if (!resolveTarget || !resolveOutcome || !resolveNote.trim()) return;
    setResolving(true);
    setResolveError(null);
    try {
      await api.admin.payments.resolveAttention({
        ...(resolveTarget.kind === 'order'
          ? { orderId: resolveTarget.orderId }
          : { transactionId: resolveTarget.transactionId }),
        outcome: resolveOutcome,
        note: resolveNote.trim(),
      });
      setResolveTarget(null);
      toast.success('Marked as resolved');
      await loadAttention();
    } catch (e) {
      setResolveError(errorMessage(e, 'Could not resolve this item'));
    } finally {
      setResolving(false);
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  // All groups are "someone has to look at this", so they share one count and
  // one tab — an admin should not have to know which list a stranded payment
  // landed in.
  const attentionCount =
    (attention?.paidAndCancelled.length ?? 0) +
    (attention?.reversed.length ?? 0) +
    (attention?.latePayments?.length ?? 0);

  // Open on "Needs attention" when something is waiting, else the M-Pesa log,
  // and respect the admin's choice after that. The opening tab is decided
  // once: it used to follow the attention count on every render, so the page
  // switched to "Needs attention" under an admin already reading the M-Pesa
  // log when the list arrived, and again after a Refresh.
  useEffect(() => {
    if (openingTab === null && !attentionLoading) {
      setOpeningTab(attentionCount > 0 ? 'attention' : 'mpesa');
    }
  }, [openingTab, attentionLoading, attentionCount]);
  const activeTab = tab ?? openingTab ?? 'mpesa';
  // Clicking the tab already shown fires no change, so count any press on
  // the tab bar as a choice: the current tab, unless the press picks another.
  const keepShownTab = () => setTab((current) => current ?? activeTab);

  function resolveButton(target: ResolveTarget) {
    if (!canReconcile) return null;
    return (
      <Button
        size="sm"
        variant="outline"
        className="h-7 bg-white px-2 text-xs"
        onClick={() => openResolve(target)}
      >
        Resolve
      </Button>
    );
  }

  function providerTable(provider: PaymentProvider, section: Section<AdminPayment>) {
    const isMpesa = provider === 'mpesa';
    const cols = 7;
    return (
      <>
        <LoadError
          message={section.error}
          onRetry={() => loadProvider(provider, section.page)}
          className="mb-4"
        />
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b">
                <th className={TH}>Date</th>
                <th className={TH}>{isMpesa ? 'M-Pesa Ref' : 'Pesapal Ref'}</th>
                <th className={TH}>{isMpesa ? 'Phone' : 'Method'}</th>
                <th className={TH}>Amount (KES)</th>
                <th className={TH}>Order #</th>
                <th className={TH}>Status</th>
                <th className={TH}>Action</th>
              </tr>
            </thead>
            {section.loading ? (
              <TableSkeleton cols={cols} />
            ) : (
              <tbody>
                {section.items.length === 0 ? (
                  <tr>
                    <td colSpan={cols} className="py-8 text-center text-sm text-gray-400">
                      {section.error
                        ? 'Could not load transactions'
                        : isMpesa
                          ? 'No M-Pesa transactions found'
                          : 'No Pesapal transactions found'}
                    </td>
                  </tr>
                ) : (
                  section.items.map((t) => (
                    <tr
                      key={t.id}
                      className={`border-b ${isMpesa && !t.orderId ? 'bg-amber-50' : 'hover:bg-gray-50'}`}
                    >
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-gray-500">
                        {fmtDate(t.receivedAt)}
                      </td>
                      <td className="px-3 py-3 font-mono text-sm font-medium">{t.reference}</td>
                      <td className="px-3 py-3 text-sm">
                        {isMpesa ? (
                          (t.customerPhone ?? '—')
                        ) : t.method ? (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
                            {t.method}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-3 text-sm font-medium">{fmtKes(t.amountKes)}</td>
                      <td className="px-3 py-3 text-sm font-medium text-[#141776]">
                        {t.orderNumber ?? '—'}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          {isMpesa &&
                            (t.orderId ? (
                              <CheckCircle className="h-4 w-4 text-green-600" />
                            ) : (
                              <AlertCircle className="h-4 w-4 text-amber-500" />
                            ))}
                          <StatusBadge status={t.status} />
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        {canReconcile && (
                          <div className="flex flex-wrap gap-1.5">
                            {isMpesa && !t.orderId && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openReconcile(t)}
                                className="h-7 px-2 text-xs"
                              >
                                <Link2 className="mr-1 h-3.5 w-3.5" />
                                Reconcile
                              </Button>
                            )}
                            {(t.status === 'pending' || t.status === 'failed') && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => requery(t)}
                                disabled={requeryingId === t.id}
                                className="h-7 px-2 text-xs"
                                title="Ask the provider for this transaction's current status"
                              >
                                {requeryingId === t.id ? (
                                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RotateCw className="mr-1 h-3.5 w-3.5" />
                                )}
                                Re-query provider
                              </Button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            )}
          </table>
        </div>
        <Pager
          page={section.page}
          pageSize={PAGE_SIZE}
          total={section.total}
          disabled={section.loading}
          onPage={(p) => loadProvider(provider, p)}
        />
      </>
    );
  }

  function exportButton(provider: PaymentProvider) {
    return (
      <Button variant="outline" onClick={() => exportCsv(provider)} disabled={!!exporting}>
        {exporting === provider ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Download className="mr-2 h-4 w-4" />
        )}
        Export CSV
      </Button>
    );
  }

  const anyLoading = mpesa.loading || pesapal.loading || attentionLoading;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Payments & Reconciliation</h2>
          <p className="mt-1 text-gray-500">
            M-Pesa, Pesapal{canReadOrders ? ', and Cash on Delivery' : ''} tracking
          </p>
        </div>
        <Button variant="outline" onClick={fetchAll} disabled={anyLoading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${anyLoading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="h-10 w-3 shrink-0 rounded-full bg-green-600" />
              <div>
                <p className="text-sm text-gray-500">Collected (shown pages)</p>
                {summaryLoading ? (
                  <Skeleton className="mt-1 h-6 w-32" />
                ) : (
                  <p className="text-xl font-bold">KES {fmtKes(collectedOnPage)}</p>
                )}
                <p className="text-xs text-gray-400">Matched M-Pesa + Pesapal on screen</p>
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
                {counts == null ? (
                  <Skeleton className="mt-1 h-6 w-16" />
                ) : (
                  <p className="text-xl font-bold">{counts.pending}</p>
                )}
                <p className="text-xs text-gray-400">All transactions awaiting an outcome</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-3">
              <div className="h-10 w-3 shrink-0 rounded-full bg-red-500" />
              <div>
                <p className="text-sm text-gray-500">Failed</p>
                {counts == null ? (
                  <Skeleton className="mt-1 h-6 w-16" />
                ) : (
                  <p className="text-xl font-bold">{counts.failed}</p>
                )}
                <p className="text-xs text-gray-400">Failed transactions</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs value={activeTab} onValueChange={setTab}>
        <TabsList onPointerDownCapture={keepShownTab} onKeyDownCapture={keepShownTab}>
          <TabsTrigger value="attention">
            Needs attention
            {attentionCount > 0 && (
              <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700">
                {attentionCount}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="mpesa">
            M-Pesa Log
            {unmatchedMpesa.length > 0 && (
              <span className="ml-2 rounded-full bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-600">
                {unmatchedMpesa.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="pesapal">Pesapal</TabsTrigger>
          {canReadOrders && <TabsTrigger value="cod">COD Tracking</TabsTrigger>}
          <TabsTrigger value="refunds">Refunds</TabsTrigger>
        </TabsList>

        {/* ── Needs attention (SPEC-06 R5 + R7, C5 late payments) ── */}
        <TabsContent value="attention" className="mt-6 space-y-6">
          <LoadError message={attentionError} onRetry={loadAttention} />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Paid, then cancelled</CardTitle>
              <CardDescription>
                The customer paid and the order was cancelled. Optex policy is no automatic refunds,
                so nothing has been returned and nothing will be — decide what happens to this
                money, then mark it resolved.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {attentionLoading ? (
                <Skeleton className="h-10 w-full" />
              ) : !attention || attention.paidAndCancelled.length === 0 ? (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  No paid orders have been cancelled.
                </p>
              ) : (
                <div className="space-y-2">
                  {attention.paidAndCancelled.map((o) => (
                    <div
                      key={o.orderId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm"
                    >
                      <span className="font-medium">{o.orderNumber}</span>
                      <span className="text-muted-foreground capitalize">
                        {o.paymentMethod ?? '—'}
                      </span>
                      <span className="font-semibold">{fmtKes(Number(o.totalKes))}</span>
                      {resolveButton({
                        kind: 'order',
                        orderId: o.orderId,
                        label: o.orderNumber,
                        amountKes: Number(o.totalKes),
                      })}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {attention?.latePayments && attention.latePayments.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Paid after expiry or cancellation</CardTitle>
                <CardDescription>
                  A payment arrived for an order that was no longer awaiting payment. It was
                  recorded but did not revive the order.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {attention.latePayments.map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm"
                    >
                      <span className="font-mono text-xs">{t.reference ?? t.id.slice(0, 8)}</span>
                      <span className="uppercase">{t.provider}</span>
                      <span>
                        {t.orderNumber ?? 'unlinked'}
                        {t.orderStatus ? ` (${t.orderStatus.replace(/_/g, ' ')})` : ''}
                      </span>
                      <span className="font-semibold">{fmtKes(t.amountKes)}</span>
                      {resolveButton({
                        kind: 'transaction',
                        transactionId: t.id,
                        label: t.reference ?? t.id.slice(0, 8),
                        amountKes: t.amountKes,
                      })}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Reversed by the provider</CardTitle>
              <CardDescription>
                The provider reversed these. The system records the reversal and takes no action —
                reconcile them by hand, then mark them resolved.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {attentionLoading ? (
                <Skeleton className="h-10 w-full" />
              ) : !attention || attention.reversed.length === 0 ? (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  No reversed transactions.
                </p>
              ) : (
                <div className="space-y-2">
                  {attention.reversed.map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm"
                    >
                      <span className="font-mono text-xs">{t.reference ?? t.id.slice(0, 8)}</span>
                      <span className="uppercase">{t.provider}</span>
                      <span>{t.orderNumber ?? 'unlinked'}</span>
                      <span className="font-semibold">
                        {t.amountKes != null ? fmtKes(Number(t.amountKes)) : '—'}
                      </span>
                      {resolveButton({
                        kind: 'transaction',
                        transactionId: t.id,
                        label: t.reference ?? t.id.slice(0, 8),
                        amountKes: t.amountKes,
                      })}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── M-Pesa tab ── */}
        <TabsContent value="mpesa" className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {unmatchedMpesa.length > 0 && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-700">
                <AlertCircle className="h-4 w-4" />
                <span>
                  {unmatchedMpesa.length} unmatched M-Pesa transaction(s) on this page require
                  manual review
                </span>
              </div>
            )}
            <div className="ml-auto flex gap-2">{exportButton('mpesa')}</div>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>M-Pesa Transaction Log</CardTitle>
              <CardDescription>Daraja STK Push transactions</CardDescription>
            </CardHeader>
            <CardContent>{providerTable('mpesa', mpesa)}</CardContent>
          </Card>
        </TabsContent>

        {/* ── Pesapal tab ── */}
        <TabsContent value="pesapal" className="mt-6 space-y-4">
          <div className="flex justify-end">{exportButton('pesapal')}</div>
          <Card>
            <CardHeader>
              <CardTitle>Pesapal Transactions</CardTitle>
              <CardDescription>Card, Airtel Money, and bank transfer payments</CardDescription>
            </CardHeader>
            <CardContent>{providerTable('pesapal', pesapal)}</CardContent>
          </Card>
        </TabsContent>

        {/* ── COD tab (only for roles holding orders.read) ── */}
        {canReadOrders && (
          <TabsContent value="cod" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle>Cash on Delivery</CardTitle>
                <CardDescription>
                  Orders paid in cash on delivery. Record the cash once the rider or branch has it.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <LoadError message={cod.error} onRetry={() => loadCod(cod.page)} className="mb-4" />
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b">
                        <th className={TH}>Date</th>
                        <th className={TH}>Order #</th>
                        <th className={TH}>Amount (KES)</th>
                        <th className={TH}>Order Status</th>
                        <th className={TH}>Payment Status</th>
                        <th className={TH}>Action</th>
                      </tr>
                    </thead>
                    {cod.loading ? (
                      <TableSkeleton cols={6} />
                    ) : (
                      <tbody>
                        {cod.items.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-sm text-gray-400">
                              {cod.error ? 'Could not load COD orders' : 'No COD orders found'}
                            </td>
                          </tr>
                        ) : (
                          cod.items.map((c) => (
                            <tr key={c.id} className="border-b hover:bg-gray-50">
                              <td className="whitespace-nowrap px-3 py-3 text-xs text-gray-500">
                                {fmtDate(c.created_at)}
                              </td>
                              <td className="px-3 py-3 text-sm font-medium text-[#141776]">
                                {c.order_number}
                              </td>
                              <td className="px-3 py-3 text-sm font-medium">
                                {fmtKes(c.total_kes)}
                              </td>
                              <td className="px-3 py-3">
                                <StatusBadge status={c.status} />
                              </td>
                              <td className="px-3 py-3">
                                <StatusBadge
                                  status={
                                    c.payment_status === 'paid'
                                      ? 'cash collected'
                                      : c.status === 'cancelled'
                                        ? c.payment_status
                                        : 'cash due'
                                  }
                                />
                              </td>
                              <td className="px-3 py-3">
                                {canCollectCod &&
                                  c.payment_status !== 'paid' &&
                                  c.payment_status !== 'refunded' &&
                                  c.payment_status !== 'partially_refunded' &&
                                  c.status !== 'cancelled' && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 px-2 text-xs"
                                      onClick={() => {
                                        setCodTarget(c);
                                        setCodNote('');
                                        setCodError(null);
                                      }}
                                    >
                                      Mark cash collected
                                    </Button>
                                  )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    )}
                  </table>
                </div>
                <Pager
                  page={cod.page}
                  pageSize={PAGE_SIZE}
                  total={cod.total}
                  disabled={cod.loading}
                  onPage={(p) => loadCod(p)}
                />
              </CardContent>
            </Card>
          </TabsContent>
        )}

        <TabsContent value="refunds" className="mt-6">
          {activeTab === 'refunds' && <RefundsLedger />}
        </TabsContent>
      </Tabs>

      {/* ── Reconcile (link) dialog ── */}
      <Dialog open={!!reconcileRow} onOpenChange={(open) => !open && closeReconcile()}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Reconcile M-Pesa Transaction</DialogTitle>
            <DialogDescription>
              Link <span className="font-mono font-semibold">{reconcileRow?.reference}</span> (KES{' '}
              {fmtKes(reconcileRow?.amountKes ?? null)}) to an order.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label htmlFor="reconcile-order" className="text-sm font-medium text-gray-700">
                Order Number
              </label>
              <Input
                id="reconcile-order"
                placeholder="e.g. ORD-00042"
                value={reconcileOrderNum}
                onChange={(e) => setReconcileOrderNum(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitReconcile()}
              />
            </div>
            {reconcileError && (
              <p className="flex items-center gap-1.5 text-sm text-red-600">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {reconcileError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={closeReconcile} disabled={reconciling}>
                Cancel
              </Button>
              <Button
                onClick={submitReconcile}
                disabled={reconciling || !reconcileOrderNum.trim()}
                className="bg-[#141776] hover:bg-[#1a1f8f]"
              >
                {reconciling ? (
                  <>
                    <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                    Linking…
                  </>
                ) : (
                  <>
                    <Link2 className="mr-2 h-4 w-4" />
                    Link Order
                  </>
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── COD cash collected dialog ── */}
      <Dialog open={!!codTarget} onOpenChange={(open) => !open && setCodTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Cash collected for {codTarget?.order_number}?</DialogTitle>
            <DialogDescription>
              Records KES {fmtKes(codTarget?.total_kes ?? null)} as received in cash and marks the
              order paid. This is audit-logged.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <label htmlFor="cod-note" className="text-sm font-medium text-gray-700">
                Note (optional)
              </label>
              <Textarea
                id="cod-note"
                rows={2}
                value={codNote}
                onChange={(e) => setCodNote(e.target.value)}
                placeholder="e.g. collected by rider, branch receipt no."
              />
            </div>
            {codError && (
              <p className="flex items-center gap-1.5 text-sm text-red-600">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {codError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCodTarget(null)} disabled={codBusy}>
                Cancel
              </Button>
              <Button
                onClick={submitCodCollected}
                disabled={codBusy}
                className="bg-[#141776] hover:bg-[#1a1f8f]"
              >
                {codBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Mark cash collected
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Resolve attention item dialog ── */}
      <Dialog open={!!resolveTarget} onOpenChange={(open) => !open && setResolveTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Resolve {resolveTarget?.label}</DialogTitle>
            <DialogDescription>
              Record what was done about this money (KES {fmtKes(resolveTarget?.amountKes ?? null)}
              ). It leaves the attention list and the decision is audit-logged.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <span className="text-sm font-medium text-gray-700">Outcome</span>
              <Select
                value={resolveOutcome}
                onValueChange={(v) => setResolveOutcome(v as 'refunded_manually' | 'no_action')}
              >
                <SelectTrigger aria-label="Outcome">
                  <SelectValue placeholder="Choose an outcome…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="refunded_manually">Refunded manually</SelectItem>
                  <SelectItem value="no_action">No action needed</SelectItem>
                </SelectContent>
              </Select>
              {resolveOutcome === 'refunded_manually' && (
                <p className="text-xs text-gray-500">
                  Marks the order&apos;s payment as refunded. Nothing is sent to M-Pesa or Pesapal —
                  only record a refund you have already made.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <label htmlFor="resolve-note" className="text-sm font-medium text-gray-700">
                Note (required)
              </label>
              <Textarea
                id="resolve-note"
                rows={3}
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                placeholder="e.g. Refunded via M-Pesa B2C, ref QWE123, on 7 Dec"
              />
            </div>
            {resolveError && (
              <p className="flex items-center gap-1.5 text-sm text-red-600">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {resolveError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setResolveTarget(null)} disabled={resolving}>
                Cancel
              </Button>
              <Button
                onClick={submitResolve}
                disabled={resolving || !resolveOutcome || !resolveNote.trim()}
                className="bg-[#141776] hover:bg-[#1a1f8f]"
              >
                {resolving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Mark resolved
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
