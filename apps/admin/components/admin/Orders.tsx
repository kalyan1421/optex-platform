'use client';

import Link from 'next/link';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Search,
  Eye,
  Download,
  CheckCircle,
  Loader2,
  XCircle,
  AlertTriangle,
  Printer,
  Clock,
  Banknote,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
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
import { CANCELLATION_REASONS } from '@optex/api-client';
import type {
  CancellationReasonCode,
  AdminListOrdersQuery,
  AdminOrderDetail,
  AdminOrderStatusHistoryEntry,
  AdminOrderSummary,
  OrderDelivery,
  AuditLogEntry,
  OrderStatus,
} from '@optex/api-client';
import { formatKes } from '@optex/ui';
import { Skeleton } from '../ui/skeleton';
import { TableSkeleton } from '../ui/table-skeleton';
import { describeLensParts, lensLines, lensPrescriptionNote } from './orders/lens';
import { printOrder } from './orders/invoice';
import { RefundsPanel } from './orders/RefundsPanel';

const STATUS_TABS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending_payment', label: 'Pending' },
  { key: 'received', label: 'Received' },
  { key: 'processing', label: 'Processing' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'cancelled', label: 'Cancelled' },
];

/**
 * Mirror of `STATUS_TRANSITIONS` in apps/api/src/modules/orders/orders.service.ts
 * — the only forward moves the API accepts. Offering anything else in the
 * dropdown just produced a 400 after the click. `cancelled` is deliberately
 * absent everywhere: cancelling goes through the dedicated "Cancel order"
 * action (paid-order acknowledgement + customer notification, SPEC-06 R3/R5).
 * Keep in sync with the backend map.
 */
const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['received', 'processing'],
  received: ['processing'],
  processing: ['dispatched'],
  dispatched: ['delivered'],
  delivered: [],
  cancelled: [],
};

const STATUS_TIMELINE: OrderStatus[] = [
  'pending_payment',
  'received',
  'processing',
  'dispatched',
  'delivered',
];

const STATUS_LABELS: Record<string, string> = {
  pending_payment: 'Pending',
  received: 'Received',
  processing: 'Processing',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const statusColors: Record<string, string> = {
  pending_payment: 'bg-yellow-100 text-yellow-700',
  received: 'bg-indigo-100 text-indigo-700',
  processing: 'bg-blue-100 text-blue-700',
  dispatched: 'bg-purple-100 text-purple-700',
  delivered: 'bg-green-100 text-green-700',
  cancelled: 'bg-red-100 text-red-700',
};

const paymentLabels: Record<string, string> = {
  mpesa: 'M-Pesa',
  pesapal: 'Pesapal',
  cod: 'COD',
};

const paymentColors: Record<string, string> = {
  mpesa: 'bg-green-100 text-green-700',
  pesapal: 'bg-blue-100 text-blue-700',
  cod: 'bg-amber-100 text-amber-700',
};

const TH = 'px-3 py-3 text-left text-sm font-medium text-gray-700';

/**
 * SPEC-12 F: one line for the order's delivery choice. `delivery` is optional
 * here so a detail from an API without it still renders.
 */
function deliveryMethodLabel(delivery: OrderDelivery | null | undefined): string {
  if (!delivery) return 'Home delivery';
  if (delivery.option === 'pickup') return 'Branch pickup';
  const s = delivery.pickupStation;
  if (s) return `Pickup station: ${s.name}, ${s.address} (${s.provider})`;
  const zone = delivery.zone ? ` · ${delivery.zone.name} zone` : '';
  return delivery.sameDay ? `Same-day delivery${zone}` : `Home delivery${zone}`;
}

/** Shipping jsonb persisted at checkout ({ name, phone, address, city, ... }). */
type ShippingJSON = {
  name?: string;
  phone?: string;
  address?: string;
  city?: string;
  county?: string;
  postal?: string;
};

/**
 * A prescription linked to the order, if the API includes one. The current
 * `AdminOrderDetail` type does not declare it; this reads it defensively so
 * the section lights up as soon as the API starts returning it.
 */
type LinkedPrescription = {
  id?: string;
  status?: string;
  createdAt?: string;
  created_at?: string;
  fileName?: string;
  file_name?: string;
  notes?: string | null;
};

function customerName(order: AdminOrderSummary) {
  return order.customer?.fullName?.trim() || '—';
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('en-KE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** SPEC-12 A: who moved the order, for the status history list. */
function historyActorLabel(entry: AdminOrderStatusHistoryEntry): string {
  if (entry.actorType === 'staff') return entry.actorName ? `Staff: ${entry.actorName}` : 'Staff';
  if (entry.actorType === 'customer') return 'Customer';
  return 'System';
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

/** Live "expires in 23m 10s" for a pending_payment order (C5). */
function ExpiryCountdown({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = new Date(expiresAt).getTime() - now;
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
        <Clock className="h-3.5 w-3.5" />
        Payment window expired — will be cancelled automatically
      </span>
    );
  }
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const text = h > 0 ? `${h}h ${m}m` : `${m}m ${String(s).padStart(2, '0')}s`;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
      <Clock className="h-3.5 w-3.5" />
      Unpaid — auto-cancels in {text}
    </span>
  );
}

export function Orders() {
  const { hasPermission } = useCurrentUser();
  const canWrite = hasPermission('orders.write');
  const canCancel = hasPermission('orders.cancel');

  const [searchTerm, setSearchTerm] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [orders, setOrders] = useState<AdminOrderSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [selected, setSelected] = useState<AdminOrderSummary | null>(null);
  const [detail, setDetail] = useState<AdminOrderDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  // `null` = not yet loaded (or the caller lacks `audit_log.read` — Branch
  // Manager/Staff, who never see this section at all rather than an error).
  const [timeline, setTimeline] = useState<AuditLogEntry[] | null>(null);
  const [newStatus, setNewStatus] = useState<OrderStatus | ''>('');
  const [statusNote, setStatusNote] = useState('');
  const [unpaidAck, setUnpaidAck] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [statusError, setStatusError] = useState('');

  // C8 cash on delivery: "Cash collected?" — marks payment_status paid.
  const [codNote, setCodNote] = useState('');
  const [codBusy, setCodBusy] = useState(false);
  const [codOpen, setCodOpen] = useState(false);
  /** When moving a COD order to delivered: also record the cash as collected. */
  const [alsoCollect, setAlsoCollect] = useState(true);

  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelReasonCode, setCancelReasonCode] = useState<CancellationReasonCode | ''>('');
  const [cancelError, setCancelError] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);

  // Tab counts use the SAME search/date filters as the list, so "Processing
  // (12)" always matches what clicking that tab shows (frontend audit F-04:
  // counts come from the server's exact `total`, never a client-side filter).
  const [statusCounts, setStatusCounts] = useState<Record<string, number> | null>(null);

  const debouncedSearch = useDebounced(searchTerm.trim(), 350);

  // `/orders?search=…` — e.g. "View orders" from the Customers page.
  const readParams = useRef(false);
  useEffect(() => {
    if (readParams.current) return;
    readParams.current = true;
    const q = new URLSearchParams(window.location.search).get('search');
    if (q) setSearchTerm(q);
  }, []);

  const filters: Omit<AdminListOrdersQuery, 'page' | 'pageSize' | 'status'> = {
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
    ...(fromDate ? { from: fromDate } : {}),
    ...(toDate ? { to: toDate } : {}),
  };
  const filterKey = JSON.stringify(filters);

  // Any filter change returns to page 1.
  useEffect(() => {
    setPage(1);
  }, [filterKey, activeTab, pageSize]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setListError(null);
    const f = JSON.parse(filterKey) as typeof filters;
    api.admin.orders
      .list({
        ...f,
        ...(activeTab === 'all' ? {} : { status: activeTab as OrderStatus }),
        page,
        pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        setOrders(res.data);
        setTotal(res.total);
      })
      .catch((e) => {
        if (!cancelled) setListError(errorMessage(e, 'Could not load orders'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filterKey, activeTab, page, pageSize, reloadKey]);

  useEffect(() => {
    let cancelled = false;
    const f = JSON.parse(filterKey) as typeof filters;
    void (async () => {
      const results = await Promise.allSettled(
        STATUS_TABS.map(async (tab) => {
          const res = await api.admin.orders.list({
            ...f,
            pageSize: 1,
            ...(tab.key === 'all' ? {} : { status: tab.key as OrderStatus }),
          });
          return [tab.key, res.total] as const;
        }),
      );
      if (cancelled) return;
      const entries = results
        .filter(
          (r): r is PromiseFulfilledResult<readonly [string, number]> => r.status === 'fulfilled',
        )
        .map((r) => r.value);
      setStatusCounts(entries.length ? Object.fromEntries(entries) : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [filterKey, reloadKey]);

  const refreshTimeline = useCallback((orderId: string, withStatusHistory = true) => {
    // Best-effort: only Super Admin holds `audit_log.read`. Others get a 403
    // here, which just leaves `timeline` null — the section doesn't render.
    void api.admin.auditLog
      .list({ resourceType: 'orders', resourceId: orderId })
      .then((res) => setTimeline(res.data))
      .catch(() => {});
    // SPEC-12 A: after a mutation, re-read the status history (the mutation
    // responses carry the plain detail, without it). Best-effort too.
    if (withStatusHistory) {
      void api.admin.orders
        .get(orderId)
        .then((fresh) =>
          setDetail((prev) =>
            prev && prev.id === orderId ? { ...prev, statusHistory: fresh.statusHistory } : prev,
          ),
        )
        .catch(() => {});
    }
  }, []);

  function openOrder(order: AdminOrderSummary) {
    setSelected(order);
    setNewStatus('');
    setStatusNote('');
    setUnpaidAck(false);
    setStatusError('');
    setCodNote('');
    setCodOpen(false);
    setAlsoCollect(true);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    setCancelling(false);
    setCancelReason('');
    setCancelReasonCode('');
    setCancelError('');
    setTimeline(null);
    void (async () => {
      try {
        setDetail(await api.admin.orders.get(order.id));
      } catch (e) {
        setDetailError(errorMessage(e, 'Could not load order details'));
      } finally {
        setDetailLoading(false);
      }
    })();
    refreshTimeline(order.id, false);
  }

  const isUnpaid = (o: AdminOrderSummary) =>
    o.paymentStatus !== 'paid' && o.paymentStatus !== 'partially_refunded';
  const isCod = (o: AdminOrderSummary) => o.paymentMethod === 'cod';
  // Moving an unpaid, non-COD order forward ships goods nobody has paid for.
  // COD is expected to be unpaid until delivery, so it gets a note, not a gate.
  const needsUnpaidAck = !!selected && !!newStatus && isUnpaid(selected) && !isCod(selected);

  async function handleStatusUpdate() {
    if (!selected || !newStatus) return;
    if (needsUnpaidAck && !unpaidAck) return;
    setUpdating(true);
    setStatusError('');
    try {
      const target = newStatus;
      const updated = await api.admin.orders.updateStatus(selected.id, {
        status: target,
        ...(statusNote.trim() ? { note: statusNote.trim() } : {}),
      });
      // `updateStatus` returns the plain (non-admin-enriched) detail — merge
      // rather than replace so the branch/payment fields fetched by `get()`
      // survive a status change instead of disappearing from the dialog.
      setDetail((prev) => (prev ? { ...prev, ...updated } : null));
      setOrders((prev) => prev.map((o) => (o.id === selected.id ? { ...o, status: target } : o)));
      setSelected((prev) => (prev ? { ...prev, status: target } : null));
      setNewStatus('');
      setStatusNote('');
      setUnpaidAck(false);
      toast.success(`Order ${selected.orderNumber} → ${STATUS_LABELS[target] ?? target}`);
      // Delivered COD order: record the cash in the same step if asked to.
      // A failure here leaves the order delivered-but-unpaid, which the
      // "Mark cash collected" button below can still fix.
      if (target === 'delivered' && isCodUnpaid(selected) && alsoCollect) {
        await markCollected(selected, statusNote.trim() || undefined);
      }
      refreshTimeline(selected.id);
    } catch (e) {
      const msg = errorMessage(e, 'Could not update the status');
      setStatusError(msg);
      toast.error(msg);
    } finally {
      setUpdating(false);
    }
  }

  function isCodUnpaid(o: AdminOrderSummary) {
    return (
      isCod(o) &&
      o.paymentStatus !== 'paid' &&
      o.paymentStatus !== 'refunded' &&
      o.paymentStatus !== 'partially_refunded'
    );
  }

  async function markCollected(order: AdminOrderSummary, note?: string) {
    setCodBusy(true);
    try {
      await api.admin.orders.markCodCollected(order.id, note ? { note } : {});
      const patch = { paymentStatus: 'paid' };
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, ...patch } : o)));
      setSelected((prev) => (prev && prev.id === order.id ? { ...prev, ...patch } : prev));
      setDetail((prev) => (prev && prev.id === order.id ? { ...prev, ...patch } : prev));
      setCodOpen(false);
      setCodNote('');
      toast.success(`Cash collected for ${order.orderNumber}`);
      refreshTimeline(order.id);
      return true;
    } catch (e) {
      toastError(e, 'Could not mark the cash as collected');
      return false;
    } finally {
      setCodBusy(false);
    }
  }

  async function handleCancelOrder(acknowledgePaid: boolean) {
    if (!selected) return;
    if (!cancelReasonCode) {
      setCancelError('Choose a reason for the cancellation.');
      return;
    }
    setCancelBusy(true);
    setCancelError('');
    try {
      await api.admin.orders.cancel(selected.id, {
        reason: cancelReason.trim() || undefined,
        reasonCode: cancelReasonCode,
        acknowledgePaid,
      });
      setOrders((prev) =>
        prev.map((o) => (o.id === selected.id ? { ...o, status: 'cancelled' } : o)),
      );
      setSelected((prev) => (prev ? { ...prev, status: 'cancelled' } : null));
      setDetail((prev) => (prev ? { ...prev, status: 'cancelled' } : null));
      setCancelling(false);
      setCancelReason('');
      setCancelReasonCode('');
      toast.success(`Order ${selected.orderNumber} cancelled`);
      refreshTimeline(selected.id);
    } catch (e) {
      // The API returns a specific, readable reason — paid without
      // acknowledgement, a pending request already covering this order, or
      // an order already decided. Show that, not a generic failure.
      setCancelError(errorMessage(e, 'Could not cancel that order.'));
    } finally {
      setCancelBusy(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      const csv = await api.admin.orders.exportCsv({
        ...filters,
        ...(activeTab === 'all' ? {} : { status: activeTab as OrderStatus }),
      });
      downloadCsv(csv, `optex-orders-${todayStamp()}.csv`);
    } catch (e) {
      toastError(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  function handlePrint(kind: 'invoice' | 'packing-slip') {
    if (!detail || !selected) return;
    const ok = printOrder(detail, kind, {
      name: customerName(selected),
      phone: selected.customer?.phone ?? null,
      email: selected.customer?.email ?? null,
    });
    if (!ok) toast.error('Allow pop-ups for this site to print.');
  }

  const count = (key: string) => statusCounts?.[key];
  const statusIndex = (s: string) => STATUS_TIMELINE.indexOf(s as OrderStatus);
  // SPEC-12 A: when the order first entered each status.
  const reachedAt: Record<string, string> = {};
  for (const entry of detail?.statusHistory ?? []) {
    if (!(entry.status in reachedAt)) reachedAt[entry.status] = entry.at;
  }
  const nextOptions = selected ? (NEXT_STATUSES[selected.status as OrderStatus] ?? []) : [];

  const detailShipping = (detail?.shipping as ShippingJSON | null) ?? null;
  const linkedPrescription = ((
    detail as unknown as { prescription?: LinkedPrescription | null } | null
  )?.prescription ?? null) as LinkedPrescription | null;
  const hasFilters = !!(debouncedSearch || fromDate || toDate);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">Orders</h2>
          <p className="mt-1 text-gray-500">Track and manage all customer orders</p>
        </div>
        <Button variant="outline" onClick={handleExport} disabled={exporting}>
          {exporting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Download className="mr-2 h-4 w-4" />
          )}
          Export CSV
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <CardTitle>Order List</CardTitle>
              <CardDescription>
                {loading ? 'Loading…' : `${total} order${total === 1 ? '' : 's'}`}
                {hasFilters ? ' matching filters' : ''}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <label htmlFor="orders-from" className="block text-xs text-gray-500">
                  From
                </label>
                <Input
                  id="orders-from"
                  type="date"
                  value={fromDate}
                  max={toDate || undefined}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-40"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="orders-to" className="block text-xs text-gray-500">
                  To
                </label>
                <Input
                  id="orders-to"
                  type="date"
                  value={toDate}
                  min={fromDate || undefined}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-40"
                />
              </div>
              <div className="relative w-72">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search orders..."
                  aria-label="Search by order number, customer name, phone or email"
                  title="Order number, customer name, phone or email"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10"
                />
              </div>
              {hasFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchTerm('');
                    setFromDate('');
                    setToDate('');
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="h-auto flex-wrap gap-1">
              {STATUS_TABS.map((t) => (
                <TabsTrigger key={t.key} value={t.key}>
                  {t.label}
                  {count(t.key) !== undefined ? ` (${count(t.key)})` : ''}
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent value={activeTab} className="mt-6">
              <LoadError
                message={listError}
                onRetry={() => setReloadKey((k) => k + 1)}
                className="mb-4"
              />
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b">
                      <th className={TH}>Order ID</th>
                      <th className={TH}>Customer</th>
                      <th className={TH}>Date</th>
                      <th className={TH}>Amount (KES)</th>
                      <th className={TH}>Payment</th>
                      <th className={TH}>Status</th>
                      <th className={TH}>Action</th>
                    </tr>
                  </thead>
                  {loading ? (
                    <TableSkeleton cols={7} />
                  ) : orders.length === 0 ? (
                    <tbody>
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-sm text-gray-400">
                          {listError ? 'Orders could not be loaded.' : 'No orders found.'}
                        </td>
                      </tr>
                    </tbody>
                  ) : (
                    <tbody>
                      {orders.map((order) => (
                        <tr key={order.id} className="border-b hover:bg-gray-50">
                          <td className="px-3 py-3 text-sm font-medium text-[#141776]">
                            {order.orderNumber}
                          </td>
                          <td className="px-3 py-3">
                            <div className="text-sm font-medium">{customerName(order)}</div>
                            <div className="text-xs text-gray-500">
                              {order.customer?.phone ?? '—'}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-sm text-gray-600">
                            {formatDate(order.createdAt)}
                          </td>
                          <td className="px-3 py-3 text-sm font-medium">
                            {Number(order.totalKes).toLocaleString()}
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-medium ${paymentColors[order.paymentMethod ?? ''] ?? 'bg-gray-100 text-gray-600'}`}
                            >
                              {paymentLabels[order.paymentMethod ?? ''] ??
                                order.paymentMethod ??
                                '—'}
                            </span>
                            {isCod(order) && order.status !== 'cancelled' && (
                              <div
                                className={`mt-1 text-xs ${order.paymentStatus === 'paid' ? 'text-green-700' : 'text-amber-700'}`}
                              >
                                {order.paymentStatus === 'paid' ? 'Cash collected' : 'Cash due'}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColors[order.status] ?? 'bg-gray-100 text-gray-600'}`}
                            >
                              {STATUS_LABELS[order.status] ?? order.status}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              aria-label={`View order ${order.orderNumber}`}
                              onClick={() => openOrder(order)}
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  )}
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 pt-4 text-sm text-gray-500">
                  <span>Rows per page</span>
                  <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                    <SelectTrigger className="h-8 w-20" aria-label="Rows per page">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="25">25</SelectItem>
                      <SelectItem value="50">50</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Pager
                  page={page}
                  pageSize={pageSize}
                  total={total}
                  disabled={loading}
                  onPage={setPage}
                />
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* Order Detail Dialog */}
      <Dialog open={!!selected} onOpenChange={() => setSelected(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Order {selected?.orderNumber}</DialogTitle>
            <DialogDescription>Full order details and status management</DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-5">
              {selected.status === 'pending_payment' && selected.expiresAt && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
                  <ExpiryCountdown expiresAt={selected.expiresAt} />
                </div>
              )}

              <LoadError message={detailError} onRetry={() => openOrder(selected)} />

              {/* Print */}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!detail}
                  onClick={() => handlePrint('invoice')}
                >
                  <Printer className="mr-2 h-4 w-4" />
                  Print invoice
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!detail}
                  onClick={() => handlePrint('packing-slip')}
                >
                  <Printer className="mr-2 h-4 w-4" />
                  Packing slip
                </Button>
              </div>

              {/* Customer info */}
              <div className="grid grid-cols-2 gap-4 rounded-lg bg-gray-50 p-4">
                <div>
                  <p className="text-xs text-gray-500">Customer</p>
                  <p className="font-medium">{customerName(selected)}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">Contact</p>
                  <p className="font-medium">
                    {selected.customer?.phone ?? detailShipping?.phone ?? '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">Date</p>
                  <p className="font-medium">{formatDate(selected.createdAt)}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">Branch</p>
                  <p className="font-medium">{detail?.branch?.name ?? 'Not yet assigned'}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-gray-500">Delivery Address</p>
                  <p className="font-medium">
                    {[
                      detailShipping?.address,
                      detailShipping?.city,
                      detailShipping?.county,
                      detailShipping?.postal,
                    ]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </p>
                </div>
                {/* SPEC-12 F: how the order is fulfilled. */}
                <div className="col-span-2">
                  <p className="text-xs text-gray-500">Delivery Method</p>
                  <p className="font-medium" data-testid="order-delivery-method">
                    {deliveryMethodLabel(detail?.delivery)}
                  </p>
                </div>
              </div>

              {/* Payment */}
              <div>
                <p className="mb-2 font-medium">Payment</p>
                <div className="space-y-2 rounded-lg border p-4">
                  <div className="flex items-center justify-between">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${paymentColors[selected.paymentMethod ?? ''] ?? 'bg-gray-100 text-gray-600'}`}
                    >
                      {paymentLabels[selected.paymentMethod ?? ''] ?? selected.paymentMethod ?? '—'}
                    </span>
                    <span className="text-xs text-gray-500">{selected.paymentStatus}</span>
                  </div>
                  {isCod(selected) && (
                    <div className="space-y-2">
                      <p className="text-sm text-gray-600">
                        Cash on delivery —{' '}
                        {selected.paymentStatus === 'paid' ? (
                          <span className="font-medium text-green-700">cash collected.</span>
                        ) : (
                          <span className="font-medium text-amber-700">
                            {formatKes(Number(selected.totalKes))} to collect on delivery.
                          </span>
                        )}
                      </p>
                      {canWrite && isCodUnpaid(selected) && selected.status !== 'cancelled' && (
                        <>
                          {!codOpen ? (
                            <Button size="sm" variant="outline" onClick={() => setCodOpen(true)}>
                              <Banknote className="mr-2 h-4 w-4" />
                              Mark cash collected
                            </Button>
                          ) : (
                            <div className="space-y-2 rounded-md border bg-gray-50 p-3">
                              <Textarea
                                rows={2}
                                value={codNote}
                                onChange={(e) => setCodNote(e.target.value)}
                                placeholder="Note (optional) — e.g. collected by rider, receipt no."
                                maxLength={500}
                              />
                              <div className="flex justify-end gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setCodOpen(false)}
                                  disabled={codBusy}
                                >
                                  Never mind
                                </Button>
                                <Button
                                  size="sm"
                                  className="bg-[#141776] hover:bg-[#0f1258]"
                                  disabled={codBusy}
                                  onClick={() =>
                                    markCollected(selected, codNote.trim() || undefined)
                                  }
                                >
                                  {codBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                  Confirm cash collected
                                </Button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                  {(() => {
                    const txn = detail?.mpesaTransaction ?? detail?.pesapalTransaction ?? null;
                    if (isCod(selected) && !txn) return null;
                    if (!txn) {
                      return <p className="text-sm text-gray-400">Awaiting confirmation.</p>;
                    }
                    return (
                      <div className="space-y-1 text-sm text-gray-600">
                        <p>
                          Reference: <span className="font-mono">{txn.reference}</span>
                        </p>
                        <p>Amount confirmed: {formatKes(txn.amountKes)}</p>
                        {txn.phone && <p>Payer phone: {txn.phone}</p>}
                        <p>Received: {formatDateTime(txn.receivedAt)}</p>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Refunds (wave 4) */}
              <RefundsPanel
                orderId={selected.id}
                totalKes={Number(selected.totalKes)}
                refundedKes={Number(detail?.refundedKes ?? selected.refundedKes ?? 0)}
                paymentStatus={selected.paymentStatus}
                refunds={detail?.refunds}
                onRecorded={({ refundedKes, paymentStatus, refund }) => {
                  setSelected((prev) => (prev ? { ...prev, refundedKes, paymentStatus } : prev));
                  setDetail((prev) =>
                    prev
                      ? {
                          ...prev,
                          refundedKes,
                          paymentStatus,
                          refunds: [...(prev.refunds ?? []), refund],
                        }
                      : prev,
                  );
                  setReloadKey((k) => k + 1);
                  refreshTimeline(selected.id);
                }}
              />

              {/* Order items */}
              <div>
                <p className="mb-2 font-medium">Order Items</p>
                {detailLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-16 w-full" />
                    <Skeleton className="h-16 w-full" />
                  </div>
                ) : !detail ? null : detail.items.length === 0 ? (
                  <p className="rounded-lg border p-4 text-sm text-gray-400">No items found.</p>
                ) : (
                  <div className="divide-y rounded-lg border">
                    {detail.items.map((item) => {
                      const lens = describeLensParts(item.lensOption);
                      return (
                        <div key={item.id} className="flex items-start justify-between gap-4 p-4">
                          <div>
                            <p className="font-medium">{item.product?.name ?? 'Unknown product'}</p>
                            <p className="mt-0.5 text-sm text-gray-500">
                              {item.product?.brand ? `${item.product.brand} · ` : ''}Qty:{' '}
                              {item.quantity} × {formatKes(item.unitPriceKes)}
                            </p>
                            {lensLines(item.lens).length > 0 && (
                              <div className="mt-1.5 rounded border border-[#2E3192]/20 bg-[#2E3192]/5 px-2 py-1.5 text-xs">
                                <div className="flex justify-between gap-4 text-gray-600">
                                  <span>Frame</span>
                                  <span>
                                    {formatKes(
                                      Number(item.unitPriceKes) - Number(item.lensPriceKes ?? 0),
                                    )}
                                  </span>
                                </div>
                                {lensLines(item.lens).map((l) => (
                                  <div
                                    key={l.label}
                                    className="flex justify-between gap-4 text-gray-800"
                                  >
                                    <span>{l.label}</span>
                                    <span>{formatKes(l.priceKes)}</span>
                                  </div>
                                ))}
                                {lensPrescriptionNote(item.lens) && (
                                  <p
                                    className={`mt-1 font-medium ${
                                      item.lens?.prescriptionId
                                        ? 'text-green-700'
                                        : 'text-amber-700'
                                    }`}
                                  >
                                    {lensPrescriptionNote(item.lens)}
                                    {item.lens?.prescriptionId && (
                                      <>
                                        {' · '}
                                        <Link href="/prescriptions" className="underline">
                                          open Prescriptions
                                        </Link>
                                      </>
                                    )}
                                  </p>
                                )}
                              </div>
                            )}
                            {lens.length > 0 && (
                              <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded bg-gray-50 px-2 py-1.5 text-xs">
                                {lens.map(([k, v]) => (
                                  <div key={k} className="contents">
                                    <dt className="text-gray-500">{k}</dt>
                                    <dd className="text-gray-800">{v}</dd>
                                  </div>
                                ))}
                              </dl>
                            )}
                          </div>
                          <p className="font-semibold">{formatKes(item.lineTotalKes)}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
                {detail && (
                  <div className="mt-3 flex justify-end border-t pt-3">
                    <div className="space-y-1 text-right">
                      <p className="text-sm text-gray-500">
                        Subtotal: {formatKes(Number(detail.subtotalKes))}
                      </p>
                      {detail.discountKes > 0 && (
                        <p className="text-sm text-gray-500">
                          Discount: −{formatKes(Number(detail.discountKes))}
                        </p>
                      )}
                      <p className="text-sm text-gray-500">
                        VAT: {formatKes(Number(detail.vatKes))}
                      </p>
                      <p className="text-sm text-gray-500">
                        Shipping: {formatKes(Number(detail.shippingKes))}
                      </p>
                      <p className="text-lg font-bold">
                        Total: {formatKes(Number(detail.totalKes))}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Linked prescription (rendered only when the API returns one) */}
              {linkedPrescription && (
                <div>
                  <p className="mb-2 font-medium">Prescription</p>
                  <div className="space-y-1 rounded-lg border p-4 text-sm text-gray-600">
                    {(linkedPrescription.fileName ?? linkedPrescription.file_name) && (
                      <p>File: {linkedPrescription.fileName ?? linkedPrescription.file_name}</p>
                    )}
                    {linkedPrescription.status && (
                      <p className="capitalize">Status: {linkedPrescription.status}</p>
                    )}
                    {(linkedPrescription.createdAt ?? linkedPrescription.created_at) && (
                      <p>
                        Uploaded:{' '}
                        {formatDateTime(
                          (linkedPrescription.createdAt ?? linkedPrescription.created_at)!,
                        )}
                      </p>
                    )}
                    {linkedPrescription.notes && <p>Notes: {linkedPrescription.notes}</p>}
                    <p className="text-xs text-gray-400">
                      Review and download it from the{' '}
                      <Link href="/prescriptions" className="text-[#2E3192] underline">
                        Prescriptions page
                      </Link>
                      .
                    </p>
                  </div>
                </div>
              )}

              {/* Status timeline */}
              {selected.status !== 'cancelled' && (
                <div>
                  <p className="mb-3 font-medium">Status Timeline</p>
                  <div className="flex items-center gap-2">
                    {STATUS_TIMELINE.map((s, i) => {
                      const current = statusIndex(selected.status);
                      const done = i <= current;
                      const active = i === current;
                      return (
                        <div key={s} className="flex flex-1 items-center gap-2">
                          <div className="flex flex-col items-center gap-1">
                            <div
                              className={`flex h-7 w-7 items-center justify-center rounded-full ${done ? 'bg-[#141776]' : 'bg-gray-200'}`}
                            >
                              {done && <CheckCircle className="h-4 w-4 text-white" />}
                            </div>
                            <span
                              className={`text-center text-xs ${active ? 'font-semibold text-[#141776]' : done ? 'text-gray-700' : 'text-gray-400'}`}
                            >
                              {STATUS_LABELS[s]}
                            </span>
                            {done && reachedAt[s] && (
                              <span className="text-center text-[10px] text-gray-400">
                                {formatDateTime(reachedAt[s])}
                              </span>
                            )}
                          </div>
                          {i < STATUS_TIMELINE.length - 1 && (
                            <div
                              className={`mb-4 h-0.5 flex-1 ${i < current ? 'bg-[#141776]' : 'bg-gray-200'}`}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* SPEC-12 A — status history: every status the order entered, when, and who. */}
              {detail?.statusHistory && detail.statusHistory.length > 0 && (
                <div className="border-t pt-4" data-testid="order-status-history">
                  <p className="mb-3 font-medium">Status history</p>
                  <ol className="space-y-3">
                    {detail.statusHistory.map((entry) => (
                      <li key={entry.id} className="flex items-start gap-3 text-sm">
                        <div
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${entry.status === 'cancelled' ? 'bg-red-500' : 'bg-[#141776]'}`}
                        />
                        <div>
                          <p className="text-gray-700">
                            <span className="font-medium">
                              {STATUS_LABELS[entry.status] ?? entry.status}
                            </span>
                            {entry.fromStatus && (
                              <span className="text-gray-400">
                                {' '}
                                (from {STATUS_LABELS[entry.fromStatus] ?? entry.fromStatus})
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-gray-500">
                            {formatDateTime(entry.at)} · {historyActorLabel(entry)}
                          </p>
                          {entry.note && <p className="text-xs text-gray-500">“{entry.note}”</p>}
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Timeline — real audit history (Super Admin only). */}
              {timeline && timeline.length > 0 && (
                <div className="border-t pt-4">
                  <p className="mb-3 font-medium">Timeline</p>
                  <div className="space-y-3">
                    {timeline.map((entry) => {
                      const meta = entry.metadata as {
                        from?: string;
                        to?: string;
                        note?: string;
                      } | null;
                      return (
                        <div key={entry.id} className="flex items-start gap-3 text-sm">
                          <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#141776]" />
                          <div>
                            <p className="text-gray-700">
                              <span className="font-medium capitalize">
                                {entry.actor_role.replace(/_/g, ' ')}
                              </span>{' '}
                              {entry.action === 'orders.status_change' && meta?.from && meta?.to
                                ? `changed status ${STATUS_LABELS[meta.from] ?? meta.from} → ${STATUS_LABELS[meta.to] ?? meta.to}`
                                : entry.action === 'orders.cancel'
                                  ? 'cancelled this order'
                                  : entry.action}
                            </p>
                            {meta?.note && <p className="text-xs text-gray-500">“{meta.note}”</p>}
                            <p className="text-xs text-gray-400">
                              {formatDateTime(entry.created_at)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Update status — only legal next states, only for orders.write */}
              {canWrite && nextOptions.length > 0 ? (
                <div className="space-y-3 border-t pt-4">
                  <div className="flex items-center gap-3">
                    <Select
                      value={newStatus}
                      onValueChange={(v) => {
                        setNewStatus(v as OrderStatus);
                        setUnpaidAck(false);
                        setStatusError('');
                      }}
                    >
                      <SelectTrigger className="flex-1">
                        <SelectValue placeholder="Update status..." />
                      </SelectTrigger>
                      <SelectContent>
                        {nextOptions.map((s) => (
                          <SelectItem key={s} value={s}>
                            {STATUS_LABELS[s]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      onClick={handleStatusUpdate}
                      disabled={!newStatus || updating || (needsUnpaidAck && !unpaidAck)}
                      className="bg-[#141776] hover:bg-[#0f1258]"
                    >
                      {updating ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        'Update'
                      )}
                    </Button>
                    <Button variant="outline" onClick={() => setSelected(null)}>
                      Close
                    </Button>
                  </div>
                  {newStatus && (
                    <Textarea
                      value={statusNote}
                      onChange={(e) => setStatusNote(e.target.value)}
                      placeholder="Internal note (optional) — saved on the order"
                      rows={2}
                      maxLength={500}
                    />
                  )}
                  {newStatus && newStatus !== 'delivered' && isCodUnpaid(selected) && (
                    <p className="text-xs text-gray-500">
                      Cash on delivery — payment is collected on delivery.
                    </p>
                  )}
                  {newStatus === 'delivered' && isCodUnpaid(selected) && (
                    <div className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
                      <p className="font-medium">
                        Cash collected? This is a cash-on-delivery order for{' '}
                        {formatKes(Number(selected.totalKes))}.
                      </p>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={alsoCollect}
                          onChange={(e) => setAlsoCollect(e.target.checked)}
                        />
                        Yes — also mark the cash as collected
                      </label>
                      {!alsoCollect && (
                        <p>
                          The order will be delivered but still show cash due; mark it later from
                          this dialog or the Payments page.
                        </p>
                      )}
                    </div>
                  )}
                  {needsUnpaidAck && (
                    <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                          This order is <strong>not paid</strong> (payment status:{' '}
                          {selected.paymentStatus}). Moving it forward means preparing or shipping
                          goods nobody has paid for. Check the Payments page first — the payment may
                          need reconciling.
                        </span>
                      </div>
                      <label className="flex items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={unpaidAck}
                          onChange={(e) => setUnpaidAck(e.target.checked)}
                        />
                        Move forward without payment
                      </label>
                    </div>
                  )}
                  {statusError && (
                    <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
                      {statusError}
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 border-t pt-4">
                  <p className="text-xs text-gray-500">
                    {!canWrite
                      ? 'Your role can view orders but not change their status.'
                      : selected.status === 'cancelled'
                        ? 'This order is cancelled.'
                        : 'This order has reached its final status.'}
                  </p>
                  <Button variant="outline" onClick={() => setSelected(null)}>
                    Close
                  </Button>
                </div>
              )}

              {/* Cancel order — SPEC-06 R3, the phone-call path. Needs orders.cancel. */}
              {canCancel && selected.status !== 'cancelled' && selected.status !== 'delivered' && (
                <div className="border-t pt-4">
                  {!cancelling ? (
                    <Button
                      variant="outline"
                      className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => setCancelling(true)}
                    >
                      <XCircle className="mr-2 h-4 w-4" />
                      Cancel order
                    </Button>
                  ) : (
                    <div className="space-y-3 rounded-lg border border-red-200 bg-red-50/60 p-4">
                      <p className="text-sm font-medium text-red-800">Cancel this order</p>
                      <p className="text-xs text-red-700">
                        For a cancellation asked for by phone or in person, not through the
                        customer&apos;s own request.
                      </p>
                      <label className="block text-xs font-medium text-red-800">
                        Reason <span aria-hidden="true">*</span>
                        <select
                          required
                          value={cancelReasonCode}
                          onChange={(e) =>
                            setCancelReasonCode(e.target.value as CancellationReasonCode | '')
                          }
                          className="mt-1 block h-9 w-full rounded-md border border-red-200 bg-white px-2 text-sm font-normal text-gray-900"
                        >
                          <option value="">Choose a reason…</option>
                          {CANCELLATION_REASONS.filter((r) => r.audience !== 'system').map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Textarea
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        aria-label="Details (optional)"
                        placeholder="Details (optional). Shown to the customer."
                        rows={2}
                      />
                      {cancelError && (
                        <p className="rounded-md bg-red-100 px-3 py-2 text-xs text-red-800">
                          {cancelError}
                        </p>
                      )}
                      {selected.paymentStatus === 'paid' && (
                        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>
                            This order has been paid. Cancelling does <strong>not</strong> refund
                            the customer — Optex policy is no automatic refunds, and nothing here
                            contacts M-Pesa or Pesapal. If money is to go back, arrange it yourself.
                          </span>
                        </div>
                      )}
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setCancelling(false);
                            setCancelError('');
                          }}
                        >
                          Never mind
                        </Button>
                        <Button
                          size="sm"
                          className="bg-red-600 hover:bg-red-700"
                          disabled={cancelBusy || !cancelReasonCode}
                          onClick={() => handleCancelOrder(selected.paymentStatus === 'paid')}
                        >
                          {cancelBusy ? (
                            <>
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                              Cancelling...
                            </>
                          ) : selected.paymentStatus === 'paid' ? (
                            'I understand — cancel the order'
                          ) : (
                            'Cancel order'
                          )}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
