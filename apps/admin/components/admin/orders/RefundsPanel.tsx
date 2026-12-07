'use client';

/**
 * Refunds on the admin order detail (wave 4). Optex does not refund
 * automatically: the money goes back by M-Pesa, bank or cash outside the
 * system, and staff with `payments.refund` record it here. The API keeps the
 * order's refunded total and payment status (`partially_refunded` /
 * `refunded`) in step and writes an audit-log entry.
 */

import { useState } from 'react';
import { Loader2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import type { AdminOrderRefund, RefundMethod } from '@optex/api-client';
import { formatKes } from '@optex/ui';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/user-context';
import { errorMessage } from '@/lib/feedback';

const METHOD_LABELS: Record<RefundMethod, string> = {
  mpesa: 'M-Pesa',
  bank: 'Bank transfer',
  cash: 'Cash',
};

interface Props {
  orderId: string;
  totalKes: number;
  refundedKes: number;
  paymentStatus: string;
  refunds: AdminOrderRefund[] | undefined;
  /** Called with the order's new refunded total and payment status. */
  onRecorded: (update: {
    refundedKes: number;
    paymentStatus: string;
    refund: AdminOrderRefund;
  }) => void;
}

function today(): string {
  // Local date for the <input type="date"> default.
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function RefundsPanel({
  orderId,
  totalKes,
  refundedKes,
  paymentStatus,
  refunds,
  onRecorded,
}: Props) {
  const { hasPermission } = useCurrentUser();
  const canRefund = hasPermission('payments.refund');
  const balance = Math.max(0, Math.round((totalKes - refundedKes) * 100) / 100);
  const refundable = paymentStatus === 'paid' || paymentStatus === 'partially_refunded';

  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<RefundMethod>('mpesa');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!refundable && refundedKes <= 0 && !(refunds && refunds.length)) return null;

  async function submit() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError('Enter an amount above zero.');
      return;
    }
    if (value > balance) {
      setError(`At most ${formatKes(balance)} can still be refunded.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      // A date picked today means "now"; an earlier date is recorded at noon
      // Nairobi time that day, so it never lands on the wrong calendar day.
      const refundedAt = date && date !== today() ? `${date}T12:00:00+03:00` : undefined;
      const res = await api.ops.refunds.record(orderId, {
        amountKes: Math.round(value * 100) / 100,
        method,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
        refundedAt,
      });
      toast.success(`Refund of ${formatKes(res.refund.amountKes)} recorded`);
      onRecorded({
        refundedKes: res.order.refundedKes,
        paymentStatus: res.order.paymentStatus,
        refund: { ...res.refund },
      });
      setOpen(false);
      setAmount('');
      setReference('');
      setNote('');
    } catch (e) {
      setError(errorMessage(e, 'Could not record the refund.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="mb-2 font-medium">Refunds</p>
      <div className="space-y-3 rounded-lg border p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-gray-600">
            Refunded <span className="font-semibold text-gray-900">{formatKes(refundedKes)}</span>{' '}
            of {formatKes(totalKes)}
            {refundable && balance > 0 && (
              <span className="text-gray-400"> · {formatKes(balance)} refundable</span>
            )}
          </p>
          {canRefund && refundable && balance > 0 && !open && (
            <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
              <Undo2 className="mr-2 h-4 w-4" />
              Record refund
            </Button>
          )}
        </div>
        <p className="text-xs text-gray-400">
          Optex does not refund automatically. Pay the customer back by M-Pesa, bank or cash, then
          record it here.
        </p>

        {refunds && refunds.length > 0 && (
          <ul className="divide-y rounded-md border">
            {refunds.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2"
              >
                <span>
                  <span className="font-medium">{formatKes(r.amountKes)}</span>{' '}
                  <span className="text-gray-500">
                    by {METHOD_LABELS[r.method as RefundMethod] ?? r.method}
                  </span>
                  {r.reference && <span className="ml-1 font-mono text-xs">{r.reference}</span>}
                  {r.note && <span className="block text-xs text-gray-500">{r.note}</span>}
                </span>
                <span className="text-xs text-gray-400">
                  {new Date(r.refundedAt).toLocaleDateString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}

        {open && (
          <div className="space-y-3 rounded-md border bg-gray-50 p-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="refund-amount">Amount (KES)</Label>
                <Input
                  id="refund-amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  max={balance}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={balance.toFixed(2)}
                />
              </div>
              <div className="space-y-1">
                <Label>Method</Label>
                <Select value={method} onValueChange={(v) => setMethod(v as RefundMethod)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(METHOD_LABELS) as RefundMethod[]).map((m) => (
                      <SelectItem key={m} value={m}>
                        {METHOD_LABELS[m]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="refund-ref">Reference</Label>
                <Input
                  id="refund-ref"
                  value={reference}
                  maxLength={120}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="M-Pesa code, bank ref, receipt no."
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="refund-date">Refunded on</Label>
                <Input
                  id="refund-date"
                  type="date"
                  max={today()}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="refund-note">Note</Label>
              <Textarea
                id="refund-note"
                rows={2}
                maxLength={1000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Why the refund was given"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button
                size="sm"
                className="bg-[#141776] hover:bg-[#0f1258]"
                onClick={submit}
                disabled={busy}
              >
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Record refund
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
