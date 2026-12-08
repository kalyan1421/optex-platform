'use client';

/**
 * Newsletter subscribers (SPEC-12 D, migration 0103). Read-only list with
 * search, status filter and CSV export; permission `newsletter.read`.
 * Nothing sends newsletters yet: this is the list to export to whichever
 * provider the owner picks.
 */

import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import type {
  AdminNewsletterQuery,
  NewsletterStatusFilter,
  NewsletterSubscriber,
} from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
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

const STATUS_LABELS: Record<NewsletterStatusFilter, string> = {
  active: 'Subscribed',
  unsubscribed: 'Unsubscribed',
  all: 'All',
};

const SOURCE_LABELS: Record<string, string> = {
  web_footer: 'Website',
  mobile_app: 'App',
  other: 'Other',
};

function formatDate(iso: string | null) {
  return iso ? new Date(iso).toLocaleString('en-KE', { dateStyle: 'medium' }) : '—';
}

export function Newsletter() {
  const [rows, setRows] = useState<NewsletterSubscriber[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<NewsletterStatusFilter>('active');
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);

  const query = useCallback(
    (p: number): AdminNewsletterQuery => ({
      page: p,
      pageSize: PAGE_SIZE,
      status,
      search: search.trim() || undefined,
    }),
    [status, search],
  );

  const load = useCallback(
    async (p: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.admin.newsletter.list(query(p));
        setRows(res.data);
        setTotal(res.total);
        setPage(p);
      } catch (e) {
        setError(errorMessage(e, 'Could not load subscribers.'));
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
      const csv = await api.admin.newsletter.exportCsv({
        status,
        search: search.trim() || undefined,
      });
      downloadCsv(csv, `newsletter-subscribers-${todayStamp()}.csv`);
    } catch (e) {
      toastError(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Newsletter</h2>
        <p className="mt-1 text-gray-500">
          People who signed up in the storefront footer or the app. Sending newsletters is not set
          up yet; export the list for the email provider. Never email anyone marked unsubscribed.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Subscribers</CardTitle>
          <CardDescription>{total} matching</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <span className="text-xs text-gray-500">Search</span>
              <Input
                className="w-64"
                placeholder="Email"
                aria-label="Search by email"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <span className="text-xs text-gray-500">Status</span>
              <Select value={status} onValueChange={(v) => setStatus(v as NewsletterStatusFilter)}>
                <SelectTrigger className="w-40" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(STATUS_LABELS) as NewsletterStatusFilter[]).map((s) => (
                    <SelectItem key={s} value={s}>
                      {STATUS_LABELS[s]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
                  <th className="px-3 py-2">Email</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2">Consent</th>
                  <th className="px-3 py-2">Unsubscribed</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {loading && rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-gray-400">
                      Loading…
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-gray-400">
                      No subscribers yet.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-medium text-gray-900">{r.email}</td>
                      <td className="px-3 py-2">
                        {r.unsubscribedAt ? (
                          <Badge variant="secondary">Unsubscribed</Badge>
                        ) : (
                          <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
                            Subscribed
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-2 text-gray-600">
                        {SOURCE_LABELS[r.source] ?? r.source}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-gray-600">
                        {formatDate(r.consentAt)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-gray-600">
                        {formatDate(r.unsubscribedAt)}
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
            disabled={loading}
            onPage={(p) => load(p)}
          />
        </CardContent>
      </Card>
    </div>
  );
}
