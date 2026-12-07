'use client';

/**
 * Public holidays and one-off closures (wave 4, migration 0087). Read with
 * `appointments.read`; adding/removing needs `appointments.settings`. A
 * Branch Manager sees their branch's closures plus the all-branch ones and can
 * only add closures for their own branch (the API enforces this too).
 *
 * A closure removes every overlapping appointment slot from the storefront and
 * app ("Closed: <reason>"). Existing bookings are NOT cancelled.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import type { BranchClosure, CreateBranchClosureInput } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Skeleton } from '../ui/skeleton';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/user-context';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { toast } from 'sonner';

const ALL = '__all__';

/** Today's date in Nairobi (UTC+3), YYYY-MM-DD. */
function nairobiToday(): string {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-KE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function Closures() {
  const { user, hasPermission } = useCurrentUser();
  const canEdit = hasPermission('appointments.settings');
  const scopedBranch = user?.branchId ?? null;

  const [rows, setRows] = useState<BranchClosure[]>([]);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [branchId, setBranchId] = useState<string>(ALL);
  const [date, setDate] = useState(nairobiToday());
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState('13:00');
  const [endTime, setEndTime] = useState('17:00');
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [closures, settings] = await Promise.all([
        api.admin.closures.list(),
        api.admin.appointmentSettings.list(),
      ]);
      setRows(closures);
      setBranches(settings.map((s) => ({ id: s.branchId, name: s.branchName })));
    } catch (e) {
      setLoadError(errorMessage(e, 'Could not load closures'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A Branch Manager cannot add an all-branch closure: default to their branch.
  useEffect(() => {
    if (scopedBranch) setBranchId(scopedBranch);
  }, [scopedBranch]);

  async function add() {
    setFormError('');
    if (!reason.trim()) {
      setFormError('Give a reason. Customers see it as "Closed: <reason>".');
      return;
    }
    if (!allDay && startTime >= endTime) {
      setFormError('The closure must start before it ends.');
      return;
    }
    const input: CreateBranchClosureInput = {
      branchId: branchId === ALL ? null : branchId,
      date,
      reason: reason.trim(),
      ...(allDay ? {} : { startTime, endTime }),
    };
    setSaving(true);
    try {
      const created = await api.admin.closures.create(input);
      setRows((prev) =>
        [...prev, created].sort((a, b) =>
          a.date === b.date
            ? (a.startTime ?? '').localeCompare(b.startTime ?? '')
            : a.date.localeCompare(b.date),
        ),
      );
      setReason('');
      toast.success('Closure added');
    } catch (e) {
      setFormError(errorMessage(e, 'Could not add the closure'));
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: BranchClosure) {
    if (!window.confirm(`Remove the closure on ${formatDate(row.date)} (${row.reason})?`)) return;
    try {
      await api.admin.closures.remove(row.id);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      toast.success('Closure removed');
    } catch (e) {
      toastError(e, 'Could not remove the closure');
    }
  }

  const canRemove = (row: BranchClosure) => canEdit && !(scopedBranch && row.branchId === null);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/appointments/settings"
          className="mb-2 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"
        >
          <ArrowLeft className="h-4 w-4" /> Appointment settings
        </Link>
        <h2 className="text-2xl font-bold text-gray-900">Public holidays and closures</h2>
        <p className="mt-1 text-gray-500">
          No appointment slot is offered during a closure; customers see &ldquo;Closed:
          &lt;reason&gt;&rdquo;. Existing bookings are kept, so contact those customers yourself.
          Movable holidays (Good Friday, Easter Monday, Eid al-Fitr, Eid al-Adha) must be added each
          year once the dates are announced.
        </p>
      </div>

      <LoadError message={loadError} onRetry={() => void load()} />

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Add a closure</CardTitle>
            <CardDescription>All day, or a time window (e.g. staff training).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="closure-branch">Branch</Label>
                <select
                  id="closure-branch"
                  className="h-9 w-full rounded-md border border-gray-200 bg-white px-2 text-sm"
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                >
                  {!scopedBranch && <option value={ALL}>All branches</option>}
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="closure-date">Date</Label>
                <Input
                  id="closure-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="closure-reason">Reason</Label>
                <Input
                  id="closure-reason"
                  value={reason}
                  maxLength={120}
                  placeholder="e.g. Good Friday"
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={allDay}
                  onChange={(e) => setAllDay(e.target.checked)}
                />
                All day
              </label>
              {!allDay && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="closure-start">From</Label>
                    <Input
                      id="closure-start"
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="closure-end">To</Label>
                    <Input
                      id="closure-end"
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                    />
                  </div>
                </>
              )}
              <Button onClick={() => void add()} disabled={saving} className="bg-[#2E3192]">
                <Plus className="mr-2 h-4 w-4" />
                {saving ? 'Adding…' : 'Add closure'}
              </Button>
            </div>
            {formError && (
              <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Upcoming closures</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">No upcoming closures.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase text-gray-500">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 pr-3">Branch</th>
                  <th className="py-2 pr-3">Reason</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="whitespace-nowrap py-2 pr-3">{formatDate(r.date)}</td>
                    <td className="whitespace-nowrap py-2 pr-3">
                      {r.startTime ? `${r.startTime}–${r.endTime}` : 'All day'}
                    </td>
                    <td className="py-2 pr-3">{r.branchName ?? 'All branches'}</td>
                    <td className="py-2 pr-3">{r.reason}</td>
                    <td className="py-2 text-right">
                      {canRemove(r) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2 text-red-600"
                          aria-label={`Remove closure on ${r.date}`}
                          onClick={() => void remove(r)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
