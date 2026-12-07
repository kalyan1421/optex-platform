'use client';

/**
 * Refunds ledger on the Payments page (wave 4): every manual refund staff
 * recorded against an order, with method/date filters and CSV export.
 * Recording happens on the order detail; this view is read-only.
 */

import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { formatKes } from '@optex/ui';
import type { OrderRefund, RefundMethod, RefundsQuery } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { api } from '@/lib/api';
import {
  LoadError,
  Pager,
  downloadCsv,
  errorMessage,
  toastError,
  todayStamp,
} from '@/lib/feedback';

const PAGE_SIZE = 25;
const METHOD_LABELS: Record<RefundMethod, string> = {
  mpesa: 'M-Pesa',
  bank: 'Bank',
  cash: 'Cash',
};

export function RefundsLedger() {
  const [rows, setRows] = useState<OrderRefund[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [method, setMethod] = useState<RefundMethod | 'all'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);

  const query = useCallback(
    (p: number): RefundsQuery => ({
      page: p,
      pageSize: PAGE_SIZE,
      method: method === 'all' ? undefined : method,
      from: from || undefined,
      to: to || undefined,
      search: search.trim() || undefined,
    }),
    [method, from, to, search],
  );

  const load = useCallback(
    async (p: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.ops.refunds.list(query(p));
        setRows(res.data);
        setTotal(res.total);
        setPage(p);
      } catch (e) {
        setError(errorMessage(e, 'Could not load refunds.'));
      } finally {
        setLoading(false);
      }
    },
    [query],
  );

  useEffect(() => {
    void load(1);
  }, [load]);

  async function exportCsv() {
    setExporting(true);
    try {
      const csv = await api.ops.refunds.exportCsv({
        ...query(1),
        page: undefined,
        pageSize: undefined,
      });
      downloadCsv(csv, `refunds-${todayStamp()}.csv`);
    } catch (e) {
      toastError(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  const pageTotal = rows.reduce((sum, r) => sum + Number(r.amountKes || 0), 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Refunds</CardTitle>
        <CardDescription>
          Manual refunds recorded against orders. Optex does not refund automatically; staff pay the
          customer back and record it on the order.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <span className="text-xs text-gray-500">Search</span>
            <Input
              className="w-52"
              placeholder="Order no. or reference"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <span className="text-xs text-gray-500">Method</span>
            <Select value={method} onValueChange={(v) => setMethod(v as RefundMethod | 'all')}>
              <SelectTrigger className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All methods</SelectItem>
                {(Object.keys(METHOD_LABELS) as RefundMethod[]).map((m) => (
                  <SelectItem key={m} value={m}>
                    {METHOD_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <span className="text-xs text-gray-500">From</span>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1">
            <span className="text-xs text-gray-500">To</span>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Button variant="outline" className="ml-auto" onClick={exportCsv} disabled={exporting}>
            {exporting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-2 h-4 w-4" />
            )}
            Export CSV
          </Button>
        </div>

        <LoadError message={error} onRetry={() => load(page)} />

        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
              <tr>
                <th className="px-3 py-2">Refunded</th>
                <th className="px-3 py-2">Order</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2">Method</th>
                <th className="px-3 py-2">Reference</th>
                <th className="px-3 py-2">Note</th>
                <th className="px-3 py-2">Recorded by</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-gray-400">
                    Loading…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-gray-400">
                    No refunds recorded.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap px-3 py-2">
                      {new Date(r.refundedAt).toLocaleDateString('en-KE', { dateStyle: 'medium' })}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{r.orderNumber ?? '—'}</td>
                    <td className="px-3 py-2 text-right font-medium">{formatKes(r.amountKes)}</td>
                    <td className="px-3 py-2">{METHOD_LABELS[r.method] ?? r.method}</td>
                    <td className="px-3 py-2 font-mono text-xs">{r.reference ?? '—'}</td>
                    <td className="max-w-xs truncate px-3 py-2 text-gray-500" title={r.note ?? ''}>
                      {r.note ?? '—'}
                    </td>
                    <td className="px-3 py-2 text-gray-500">
                      {r.recordedByRole?.replace(/_/g, ' ') ?? '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {rows.length > 0 && (
          <p className="text-xs text-gray-500">This page: {formatKes(pageTotal)} refunded.</p>
        )}
        <Pager
          page={page}
          pageSize={PAGE_SIZE}
          total={total}
          disabled={loading}
          onPage={(p) => load(p)}
        />
      </CardContent>
    </Card>
  );
}
