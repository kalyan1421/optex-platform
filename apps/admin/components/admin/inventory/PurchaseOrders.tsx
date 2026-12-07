'use client';

/**
 * Purchase orders (wave 4). An inventory manager raises a PO to a supplier
 * (lines: product, quantity, expected unit cost) as a draft, can edit it while
 * it is a draft, then marks it sent. Stock still only enters through a GRN:
 * a GRN created against the PO (Receiving tab) and posted updates the PO's
 * received quantities, moving it to partially_received / received. A PO can
 * be cancelled any time before it is fully received.
 *
 * States: draft → sent → partially_received → received, or → cancelled.
 * Permission `inventory.receive` throughout (same as receiving stock).
 */

import { useCallback, useEffect, useState } from 'react';
import { Ban, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { formatKes } from '@optex/ui';
import type { PurchaseOrder, PurchaseOrderStatus, Supplier } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { TableSkeleton } from '../../ui/table-skeleton';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/user-context';
import { ProductPicker } from './ProductPicker';
import {
  ErrorBanner,
  ReadOnlyNotice,
  StatusPill,
  errorMessage,
  formatDateTime,
  useBranches,
} from './shared';

interface DraftLine {
  productId: string;
  label?: string;
  quantity: string;
  cost: string;
}

const BLANK: DraftLine = { productId: '', quantity: '', cost: '' };

const STATUS_FILTERS: (PurchaseOrderStatus | 'all')[] = [
  'all',
  'draft',
  'sent',
  'partially_received',
  'received',
  'cancelled',
];

const statusLabel = (s: string) => s.replace(/_/g, ' ');

export function PurchaseOrders() {
  const { user, hasPermission } = useCurrentUser();
  const canWrite = hasPermission('inventory.receive');
  const { branches } = useBranches(user?.branchId ?? null);

  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [filter, setFilter] = useState<PurchaseOrderStatus | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create / edit dialog
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<PurchaseOrder | null>(null);
  const [supplierId, setSupplierId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [expectedAt, setExpectedAt] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([{ ...BLANK }]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [viewing, setViewing] = useState<PurchaseOrder | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PurchaseOrder | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setPos(await api.ops.purchaseOrders.list(filter === 'all' ? undefined : { status: filter }));
      setError('');
    } catch (e) {
      setError(errorMessage(e, 'Could not load purchase orders.'));
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    // Suppliers need `suppliers.manage`; without it the PO's own supplier
    // name still shows, only the create form's list is empty.
    api.admin.suppliers
      .list(true)
      .then(setSuppliers)
      .catch(() => setSuppliers([]));
  }, []);

  function openCreate() {
    setEditing(null);
    setSupplierId('');
    setBranchId(user?.branchId ?? '');
    setExpectedAt('');
    setNotes('');
    setLines([{ ...BLANK }]);
    setFormError('');
    setFormOpen(true);
  }

  function openEdit(po: PurchaseOrder) {
    setEditing(po);
    setSupplierId(po.supplierId);
    setBranchId(po.branchId ?? '');
    setExpectedAt(po.expectedAt?.slice(0, 10) ?? '');
    setNotes(po.notes ?? '');
    setLines(
      po.lines.map((l) => ({
        productId: l.productId,
        label: [l.productName, l.productSku].filter(Boolean).join(' · ') || undefined,
        quantity: String(l.quantityOrdered),
        cost: String(l.expectedUnitCostKes),
      })),
    );
    setFormError('');
    setFormOpen(true);
  }

  async function save() {
    const parsed = lines
      .filter((l) => l.productId)
      .map((l) => ({
        productId: l.productId,
        quantity: Number(l.quantity),
        expectedUnitCostKes: Number(l.cost || 0),
      }));
    if (!supplierId || parsed.length === 0) {
      setFormError('Pick a supplier and at least one product line.');
      return;
    }
    if (parsed.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1)) {
      setFormError('Every line needs a whole quantity of at least 1.');
      return;
    }
    if (parsed.some((l) => !Number.isFinite(l.expectedUnitCostKes) || l.expectedUnitCostKes < 0)) {
      setFormError('Unit costs cannot be negative.');
      return;
    }
    if (new Set(parsed.map((l) => l.productId)).size !== parsed.length) {
      setFormError('Each product can appear on one line only.');
      return;
    }
    const body = {
      supplierId,
      branchId: branchId || undefined,
      expectedAt: expectedAt || undefined,
      notes: notes.trim() || undefined,
      lines: parsed,
    };
    setSaving(true);
    setFormError('');
    try {
      if (editing) {
        await api.ops.purchaseOrders.update(editing.id, body);
        toast.success(`${editing.poNumber} updated`);
      } else {
        const po = await api.ops.purchaseOrders.create(body);
        toast.success(`${po.poNumber} created as a draft`);
      }
      setFormOpen(false);
      await reload();
    } catch (e) {
      setFormError(errorMessage(e, 'Could not save the purchase order.'));
    } finally {
      setSaving(false);
    }
  }

  async function send(po: PurchaseOrder) {
    setBusyId(po.id);
    try {
      await api.ops.purchaseOrders.send(po.id);
      toast.success(`${po.poNumber} marked as sent`);
      await reload();
    } catch (e) {
      setError(errorMessage(e, 'Could not mark the purchase order as sent.'));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmCancel() {
    if (!cancelTarget) return;
    setBusyId(cancelTarget.id);
    try {
      await api.ops.purchaseOrders.cancel(cancelTarget.id, cancelReason.trim() || undefined);
      toast.success(`${cancelTarget.poNumber} cancelled`);
      setCancelTarget(null);
      await reload();
    } catch (e) {
      setError(errorMessage(e, 'Could not cancel the purchase order.'));
      setCancelTarget(null);
    } finally {
      setBusyId(null);
    }
  }

  const lineTotal = lines.reduce(
    (sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.cost) || 0),
    0,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-gray-900">Purchase orders</h3>
          <p className="mt-0.5 text-sm text-gray-500">
            Order stock from suppliers. Receive it on the Receiving tab against the PO.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={filter} onValueChange={(v) => setFilter(v as PurchaseOrderStatus | 'all')}>
            <SelectTrigger className="h-9 w-44" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((s) => (
                <SelectItem key={s} value={s}>
                  {s === 'all' ? 'All statuses' : statusLabel(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {canWrite && (
            <Button onClick={openCreate} className="bg-[#141776] hover:bg-[#0f1258]">
              <Plus className="mr-1 h-4 w-4" />
              New PO
            </Button>
          )}
        </div>
      </div>

      {!canWrite && <ReadOnlyNotice action="raise purchase orders" />}
      <ErrorBanner message={error} />

      <Card>
        <CardHeader>
          <CardTitle>Purchase orders</CardTitle>
          <CardDescription>{loading ? 'Loading…' : `${pos.length} orders`}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  {[
                    'PO #',
                    'Supplier',
                    'Branch',
                    'Received / ordered',
                    'Expected value',
                    'Status',
                    'Created',
                    '',
                  ].map((h) => (
                    <th key={h} className="px-3 py-3 text-left text-sm font-medium text-gray-700">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              {loading ? (
                <TableSkeleton rows={4} cols={8} />
              ) : (
                <tbody>
                  {pos.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-3 py-10 text-center text-sm text-gray-500">
                        No purchase orders yet.
                      </td>
                    </tr>
                  ) : (
                    pos.map((po) => {
                      const ordered = po.lines.reduce((n, l) => n + l.quantityOrdered, 0);
                      const received = po.lines.reduce((n, l) => n + l.quantityReceived, 0);
                      const open = ['draft', 'sent', 'partially_received'].includes(po.status);
                      return (
                        <tr key={po.id} className="border-b hover:bg-gray-50">
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              className="font-mono text-sm font-medium text-[#141776] hover:underline"
                              onClick={() => setViewing(po)}
                            >
                              {po.poNumber}
                            </button>
                          </td>
                          <td className="px-3 py-3 text-sm">{po.supplierName ?? '—'}</td>
                          <td className="px-3 py-3 text-sm">{po.branchName ?? '—'}</td>
                          <td className="px-3 py-3 text-sm">
                            {received} / {ordered}
                          </td>
                          <td className="px-3 py-3 text-sm">{formatKes(po.expectedTotalKes)}</td>
                          <td className="px-3 py-3">
                            <StatusPill status={statusLabel(po.status)} />
                          </td>
                          <td className="px-3 py-3 text-sm text-gray-500">
                            {formatDateTime(po.createdAt)}
                          </td>
                          <td className="px-3 py-3">
                            {canWrite && (
                              <div className="flex gap-1">
                                {po.status === 'draft' && (
                                  <>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 px-2 text-xs"
                                      onClick={() => openEdit(po)}
                                    >
                                      <Pencil className="mr-1 h-3 w-3" />
                                      Edit
                                    </Button>
                                    <Button
                                      size="sm"
                                      className="h-7 bg-[#141776] px-2 text-xs hover:bg-[#0f1258]"
                                      disabled={busyId === po.id}
                                      onClick={() => void send(po)}
                                    >
                                      <Send className="mr-1 h-3 w-3" />
                                      Mark sent
                                    </Button>
                                  </>
                                )}
                                {open && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 px-2 text-xs text-red-600"
                                    disabled={busyId === po.id}
                                    onClick={() => {
                                      setCancelTarget(po);
                                      setCancelReason('');
                                    }}
                                  >
                                    <Ban className="mr-1 h-3 w-3" />
                                    Cancel
                                  </Button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              )}
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Create / edit */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.poNumber}` : 'New purchase order'}</DialogTitle>
            <DialogDescription>
              Saved as a draft. Mark it sent once it has gone to the supplier.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-1">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Supplier</Label>
                <Select value={supplierId} onValueChange={setSupplierId}>
                  <SelectTrigger>
                    <SelectValue
                      placeholder={suppliers.length ? 'Select supplier' : 'No suppliers available'}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {suppliers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Deliver to branch (optional)</Label>
                <Select
                  value={branchId || 'none'}
                  onValueChange={(v) => setBranchId(v === 'none' ? '' : v)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Any branch</SelectItem>
                    {branches.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="po-expected">Expected by</Label>
                <Input
                  id="po-expected"
                  type="date"
                  value={expectedAt}
                  onChange={(e) => setExpectedAt(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Lines</Label>
              {lines.map((line, i) => (
                <div key={i} className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <ProductPicker
                      value={line.productId}
                      valueLabel={line.label}
                      onChange={(v) =>
                        setLines((prev) =>
                          prev.map((l, j) =>
                            j === i ? { ...l, productId: v, label: undefined } : l,
                          ),
                        )
                      }
                    />
                  </div>
                  <Input
                    className="w-20"
                    type="number"
                    min="1"
                    placeholder="Qty"
                    aria-label="Quantity"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, j) => (j === i ? { ...l, quantity: e.target.value } : l)),
                      )
                    }
                  />
                  <Input
                    className="w-28"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Unit cost"
                    aria-label="Expected unit cost (KES)"
                    value={line.cost}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, j) => (j === i ? { ...l, cost: e.target.value } : l)),
                      )
                    }
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-red-500"
                    title="Remove line"
                    disabled={lines.length === 1}
                    onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setLines((prev) => [...prev, { ...BLANK }])}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add line
                </Button>
                <span className="text-sm text-gray-500">Expected total {formatKes(lineTotal)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="po-notes">Notes</Label>
              <Textarea
                id="po-notes"
                rows={2}
                maxLength={1000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            {formError && (
              <p role="alert" className="text-sm text-red-700">
                {formError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button
                onClick={() => void save()}
                disabled={saving}
                className="bg-[#141776] hover:bg-[#0f1258]"
              >
                {saving ? 'Saving…' : editing ? 'Save changes' : 'Create draft'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Detail */}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {viewing && (
            <>
              <DialogHeader>
                <DialogTitle>{viewing.poNumber}</DialogTitle>
                <DialogDescription>
                  {viewing.supplierName ?? 'Supplier'} · {statusLabel(viewing.status)}
                  {viewing.expectedAt ? ` · expected ${viewing.expectedAt.slice(0, 10)}` : ''}
                </DialogDescription>
              </DialogHeader>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-gray-500">
                    <th className="py-2">Product</th>
                    <th className="py-2 text-right">Ordered</th>
                    <th className="py-2 text-right">Received</th>
                    <th className="py-2 text-right">Unit cost</th>
                  </tr>
                </thead>
                <tbody>
                  {viewing.lines.map((l) => (
                    <tr key={l.id} className="border-b last:border-0">
                      <td className="py-2">
                        {l.productName ?? l.productId}
                        {l.productSku && (
                          <span className="ml-1 text-xs text-gray-400">{l.productSku}</span>
                        )}
                      </td>
                      <td className="py-2 text-right">{l.quantityOrdered}</td>
                      <td className="py-2 text-right">{l.quantityReceived}</td>
                      <td className="py-2 text-right">{formatKes(l.expectedUnitCostKes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-sm text-gray-600">
                Expected value {formatKes(viewing.expectedTotalKes)}
              </p>
              {viewing.grns.length > 0 && (
                <div className="text-sm">
                  <p className="font-medium">Goods-received notes</p>
                  <ul className="mt-1 space-y-1">
                    {viewing.grns.map((g) => (
                      <li key={g.id} className="flex justify-between">
                        <span className="font-mono">{g.grnNumber}</span>
                        <span className="text-gray-500">
                          {g.status}
                          {g.postedAt ? ` · ${formatDateTime(g.postedAt)}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {viewing.notes && <p className="text-sm text-gray-500">{viewing.notes}</p>}
              {viewing.cancelReason && (
                <p className="text-sm text-red-700">Cancelled: {viewing.cancelReason}</p>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Cancel */}
      <Dialog open={!!cancelTarget} onOpenChange={(o) => !o && setCancelTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel {cancelTarget?.poNumber}?</DialogTitle>
            <DialogDescription>
              Stock already received stays in stock. Nothing more can be received against this PO.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={2}
            maxLength={500}
            placeholder="Reason (optional)"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCancelTarget(null)}>
              Keep it
            </Button>
            <Button
              className="bg-[#E53935] hover:bg-red-700"
              disabled={busyId === cancelTarget?.id}
              onClick={() => void confirmCancel()}
            >
              Cancel PO
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
