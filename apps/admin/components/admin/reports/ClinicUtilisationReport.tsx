'use client';

/**
 * SPEC-12 C: clinic utilisation per branch and optometrist (permission
 * `reports.read`; branch-scoped staff see their own branch).
 */

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import type { ClinicUtilisationQuery, ClinicUtilisationResponse } from '@optex/api-client';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/user-context';
import { LoadError, downloadCsv, errorMessage, toastError, todayStamp } from '@/lib/feedback';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Skeleton } from '../../ui/skeleton';
import { TableSkeleton } from '../../ui/table-skeleton';
import {
  Bar,
  DateRangePicker,
  fmtNum,
  isoDay,
  periodLabel,
  presetRange,
  type RangePreset,
} from './report-ui';

const ALL = '__all__';

export function ClinicUtilisationReport() {
  const { user } = useCurrentUser();
  const [preset, setPreset] = useState<RangePreset>('30d');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return isoDay(d);
  });
  const [customTo, setCustomTo] = useState(() => isoDay(new Date()));
  const [branchId, setBranchId] = useState<string>(ALL);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);

  const [data, setData] = useState<ClinicUtilisationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [exporting, setExporting] = useState(false);

  const scoped = data?.scoped ?? Boolean(user?.branchId);
  const { from, to } = presetRange(preset, { from: customFrom, to: customTo });
  const rangeInvalid = !from || !to || from > to;
  const query: ClinicUtilisationQuery = {
    from,
    to,
    branchId: branchId === ALL ? undefined : branchId,
  };
  const queryKey = JSON.stringify(query);

  useEffect(() => {
    if (scoped) return;
    api.branches
      .list()
      .then((list) => setBranches(list.map((b) => ({ id: b.id, name: b.name }))))
      .catch(() => {});
  }, [scoped]);

  useEffect(() => {
    if (rangeInvalid) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api.finance
      .clinicUtilisation(JSON.parse(queryKey) as ClinicUtilisationQuery)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(errorMessage(e, 'Could not load clinic utilisation'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey, rangeInvalid, reloadKey]);

  async function handleExport() {
    setExporting(true);
    try {
      const csv = await api.finance.clinicUtilisationCsv(query);
      downloadCsv(csv, `optex-clinic-utilisation-${from}-to-${to}-${todayStamp()}.csv`);
    } catch (e) {
      toastError(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  const items = data?.items ?? [];
  const branchRows = items.filter((r) => r.kind === 'branch');
  const sum = (k: 'availableSlots' | 'bookedSlots' | 'completed' | 'noShow' | 'booked') =>
    branchRows.reduce((s, r) => s + (r[k] ?? 0), 0);
  const available = sum('availableSlots');
  const bookedSlots = sum('bookedSlots');
  const completed = sum('completed');
  const noShow = sum('noShow');
  const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

  const kpis = [
    { label: 'Available slots', value: fmtNum(available) },
    { label: 'Booked', value: fmtNum(sum('booked')) },
    { label: 'Utilisation', value: fmtNum(pct(bookedSlots, available), '%') },
    { label: 'No-show rate', value: fmtNum(pct(noShow, completed + noShow), '%') },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-bold text-gray-900">Clinic Utilisation</h2>
          <p className="mt-1 truncate text-gray-500">
            Booked vs bookable slots by branch and optometrist
            {data ? ` · ${periodLabel(data.period)}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-end gap-2">
          {!scoped && (
            <select
              aria-label="Branch"
              className="h-8 rounded-md border border-gray-200 bg-white px-2 text-sm"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
              <option value={ALL}>All active branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
          <DateRangePicker
            preset={preset}
            onPreset={setPreset}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFrom={setCustomFrom}
            onCustomTo={setCustomTo}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={handleExport}
            disabled={exporting || rangeInvalid}
          >
            <Download className="mr-1 h-4 w-4" />
            {exporting ? 'Exporting…' : 'Export CSV'}
          </Button>
        </div>
      </div>

      {rangeInvalid && (
        <p className="text-sm text-amber-700">Pick a start date on or before the end date.</p>
      )}
      <LoadError message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />
      {scoped && (
        <p className="rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800">
          You are seeing your own branch.
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {kpis.map((k) => (
          <Card key={k.label}>
            <CardContent className="p-5">
              <p className="text-sm text-gray-500">{k.label}</p>
              {loading && !data ? (
                <Skeleton className="mt-2 h-7 w-24" />
              ) : (
                <p className="mt-2 text-lg font-bold">{k.value}</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>By branch and optometrist</CardTitle>
          <CardDescription>
            Available slots follow the booking rules: opening hours and breaks, closures and public
            holidays, and, where a branch has optometrist schedules, the hours each optometrist
            works minus leave. A branch&apos;s slots count once per booking it can take at a time.
            Booked counts every appointment that was not cancelled; a longer consultation takes
            several slots. No-show rate is no-shows out of completed plus no-show visits.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs font-medium text-gray-500">
                  <th className="px-2 py-2 text-left">Branch / optometrist</th>
                  <th className="px-2 py-2 text-right">Available slots</th>
                  <th className="px-2 py-2 text-right">Booked</th>
                  <th className="px-2 py-2 text-right">Completed</th>
                  <th className="px-2 py-2 text-right">No-shows</th>
                  <th className="px-2 py-2 text-right">Utilisation</th>
                  <th className="px-2 py-2 text-right">No-show rate</th>
                </tr>
              </thead>
              {loading ? (
                <TableSkeleton cols={7} rows={Math.max(8, items.length)} />
              ) : (
                <tbody>
                  {items.map((r) => {
                    const isBranch = r.kind === 'branch';
                    return (
                      <tr
                        key={`${r.branchId}-${r.kind}-${r.optometristId ?? ''}`}
                        className={`border-b last:border-0 hover:bg-gray-50 ${
                          isBranch ? 'bg-gray-50/60' : ''
                        }`}
                      >
                        <td className={`px-2 py-2.5 ${isBranch ? 'font-medium' : 'pl-6'}`}>
                          {isBranch
                            ? r.branchName
                            : r.kind === 'unassigned'
                              ? 'No optometrist assigned'
                              : (r.optometristName ?? 'Unknown optometrist')}
                        </td>
                        <td className="px-2 py-2.5 text-right">{fmtNum(r.availableSlots)}</td>
                        <td className="px-2 py-2.5 text-right">
                          {fmtNum(r.booked)}
                          {r.bookedSlots !== r.booked && (
                            <div className="text-xs text-gray-400">
                              {fmtNum(r.bookedSlots)} slots
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right">{fmtNum(r.completed)}</td>
                        <td className="px-2 py-2.5 text-right">{fmtNum(r.noShow)}</td>
                        <td className="px-2 py-2.5 text-right">
                          {fmtNum(r.utilisationPct, '%')}
                          {r.utilisationPct !== null && (
                            <div className="ml-auto mt-1 w-24">
                              <Bar value={Math.min(r.utilisationPct, 100)} max={100} />
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-right">{fmtNum(r.noShowPct, '%')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              )}
            </table>
          </div>
          {!loading && !loadError && data && items.length === 0 && (
            <p className="py-6 text-center text-sm text-gray-400">No branches to report.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
