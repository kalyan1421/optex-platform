'use client';

/**
 * Cancellation reasons (SPEC-06 R8): why orders were cancelled in the
 * Analytics page's date range, from `GET /admin/analytics/cancellation-reasons`.
 * Counts cancelled orders by coded reason, alongside how many customer
 * requests named that reason and how many of those were declined.
 */

import { useEffect, useState } from 'react';
import type { CancellationReasonsReport } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Skeleton } from '../../ui/skeleton';
import { LoadError, errorMessage } from '@/lib/feedback';
import { api } from '@/lib/api';

type Bucket = CancellationReasonsReport['bucket'];

const SOURCE_LABEL: Record<keyof CancellationReasonsReport['bySource'], string> = {
  customer_request: 'Customer request',
  admin: 'Staff (direct)',
  system: 'Automatic',
  unknown: 'Unknown',
};

function pct(share: number): string {
  return `${(share * 100).toFixed(share > 0 && share < 0.01 ? 1 : 0)}%`;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-KE', { dateStyle: 'medium' });
}

export function CancellationReasons({
  from,
  to,
  disabled,
}: {
  from: string;
  to: string;
  /** True while the page's own range is invalid — skip the request. */
  disabled?: boolean;
}) {
  const [bucket, setBucket] = useState<Bucket>('week');
  const [report, setReport] = useState<CancellationReasonsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (disabled) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api.admin
      .cancellationReasons({ from, to, bucket })
      .then((r) => {
        if (!cancelled) setReport(r);
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e, 'Could not load cancellation reasons'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, bucket, disabled, reloadKey]);

  // Reasons that appear in any period, in the overall table's order.
  const periodCodes = report
    ? report.reasons.filter((r) => report.periods.some((p) => (p.byReason[r.code] ?? 0) > 0))
    : [];

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Cancellation reasons</CardTitle>
          <CardDescription>
            Why orders were cancelled in this period
            {report
              ? ` — ${report.totalCancelled} cancelled, ${report.totalRequests} customer request${
                  report.totalRequests === 1 ? '' : 's'
                }`
              : ''}
          </CardDescription>
        </div>
        <label className="text-sm">
          <span className="sr-only">Group periods by</span>
          <select
            value={bucket}
            onChange={(e) => setBucket(e.target.value as Bucket)}
            className="h-9 rounded-md border border-gray-200 bg-white px-2 text-sm"
          >
            <option value="day">By day</option>
            <option value="week">By week</option>
            <option value="month">By month</option>
          </select>
        </label>
      </CardHeader>
      <CardContent className="space-y-6">
        {error ? (
          <LoadError message={error} onRetry={() => setReloadKey((k) => k + 1)} />
        ) : loading && !report ? (
          <Skeleton className="h-40 w-full" />
        ) : !report || (report.totalCancelled === 0 && report.totalRequests === 0) ? (
          <p className="text-sm text-gray-400">No cancellations in this period.</p>
        ) : (
          <div className={loading ? 'space-y-6 opacity-60' : 'space-y-6'}>
            {report.truncated && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                This range holds more orders than the report reads at once; the figures cover the
                most recent ones. Narrow the range for exact numbers.
              </p>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="py-2 pr-3 font-medium">Reason</th>
                    <th className="py-2 pr-3 text-right font-medium">Cancelled</th>
                    <th className="py-2 pr-3 font-medium">Share</th>
                    <th className="py-2 pr-3 text-right font-medium">Requested</th>
                    <th className="py-2 text-right font-medium">Declined</th>
                  </tr>
                </thead>
                <tbody>
                  {report.reasons.map((r) => (
                    <tr key={r.code} className="border-b last:border-0">
                      <td className="py-2 pr-3">{r.label}</td>
                      <td className="py-2 pr-3 text-right font-medium">{r.cancelled}</td>
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-24 rounded-full bg-gray-100">
                            <div
                              className="h-1.5 rounded-full bg-[#2E3192]"
                              style={{ width: `${Math.min(r.share * 100, 100)}%` }}
                            />
                          </div>
                          <span className="text-xs text-gray-500">{pct(r.share)}</span>
                        </div>
                      </td>
                      <td className="py-2 pr-3 text-right">{r.requested}</td>
                      <td className="py-2 text-right">{r.declined}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h4 className="mb-2 text-sm font-semibold text-gray-900">Cancelled by</h4>
              <div className="flex flex-wrap gap-3">
                {(Object.keys(SOURCE_LABEL) as (keyof CancellationReasonsReport['bySource'])[]).map(
                  (k) => (
                    <div key={k} className="rounded-md border border-gray-200 px-3 py-2">
                      <div className="text-xs text-gray-500">{SOURCE_LABEL[k]}</div>
                      <div className="text-lg font-semibold text-gray-900">
                        {report.bySource[k]}
                      </div>
                    </div>
                  ),
                )}
              </div>
            </div>

            {report.periods.length > 0 && periodCodes.length > 0 && (
              <div className="overflow-x-auto">
                <h4 className="mb-2 text-sm font-semibold text-gray-900">By period</h4>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase tracking-wide text-gray-500">
                      <th className="py-2 pr-3 font-medium">Period</th>
                      <th className="py-2 pr-3 text-right font-medium">Total</th>
                      {periodCodes.map((r) => (
                        <th key={r.code} className="py-2 pr-3 text-right font-medium">
                          {r.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.periods.map((p) => (
                      <tr key={p.period} className="border-b last:border-0">
                        <td className="whitespace-nowrap py-2 pr-3">{fmtDate(p.period)}</td>
                        <td className="py-2 pr-3 text-right font-medium">{p.total}</td>
                        {periodCodes.map((r) => (
                          <td key={r.code} className="py-2 pr-3 text-right text-gray-600">
                            {p.byReason[r.code] ?? 0}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {report.recentNotes.length > 0 && (
              <div>
                <h4 className="mb-2 text-sm font-semibold text-gray-900">Recent notes</h4>
                <ul className="space-y-2">
                  {report.recentNotes.map((n) => (
                    <li
                      key={`${n.orderId}-${n.cancelledAt}`}
                      className="rounded-md border border-gray-100 bg-gray-50 p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                        <span className="font-medium text-gray-900">{n.orderNumber}</span>
                        <span>{n.label}</span>
                        <span>· {fmtDate(n.cancelledAt)}</span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-gray-700">{n.note}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
