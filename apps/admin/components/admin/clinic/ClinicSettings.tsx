'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { ArrowLeft, Plus, Settings2, Trash2 } from 'lucide-react';
import type {
  Branch,
  ClinicOptometrist,
  ConsultationType,
  OptometristLeave,
  ScheduleWindow,
  Weekday,
} from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Skeleton } from '../../ui/skeleton';
import { api } from '@/lib/api';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { useCurrentUser } from '@/lib/user-context';

const WEEKDAYS: { id: Weekday; label: string }[] = [
  { id: 'mon', label: 'Monday' },
  { id: 'tue', label: 'Tuesday' },
  { id: 'wed', label: 'Wednesday' },
  { id: 'thu', label: 'Thursday' },
  { id: 'fri', label: 'Friday' },
  { id: 'sat', label: 'Saturday' },
  { id: 'sun', label: 'Sunday' },
];

const SELECT =
  'h-9 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * Clinic settings (R5 follow-ups): consultation types, optometrists' weekly
 * working patterns per branch, and leave. Writes need `clinic.manage`.
 */
export function ClinicSettings() {
  const { hasPermission } = useCurrentUser();
  const canManage = hasPermission('clinic.manage');

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/clinic"
          className="hover:text-brand-blue mb-2 inline-flex items-center gap-1 text-sm text-gray-500"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Clinic schedule
        </Link>
        <h1 className="text-brand-dark flex items-center gap-2 text-2xl font-bold">
          <Settings2 className="text-brand-blue h-6 w-6" aria-hidden /> Clinic settings
        </h1>
        <p className="text-sm text-gray-500">
          Consultation types customers can book, and when each optometrist works. Once a branch has
          any optometrist schedule, booking only offers times when an optometrist is working.
        </p>
      </div>
      {!canManage ? (
        <Card>
          <CardContent className="py-8 text-sm text-gray-500">
            You need the <code>clinic.manage</code> permission to change clinic settings.
          </CardContent>
        </Card>
      ) : (
        <>
          <ConsultationTypesCard />
          <SchedulesCard />
        </>
      )}
    </div>
  );
}

// ─── Consultation types ──────────────────────────────────────────────────────

interface TypeDraft {
  name: string;
  duration: string;
  fee: string;
  active: boolean;
}

function toDraft(t?: ConsultationType): TypeDraft {
  return {
    name: t?.name ?? '',
    duration: String(t?.duration_minutes ?? 30),
    fee: String(t?.fee_kes ?? 0),
    active: t?.active ?? true,
  };
}

function ConsultationTypesCard() {
  const [types, setTypes] = useState<ConsultationType[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [draft, setDraft] = useState<TypeDraft>(toDraft());
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setTypes(await api.clinicSettings.consultationTypes());
    } catch (e) {
      setError(errorMessage(e, 'Failed to load consultation types'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function edit(t?: ConsultationType) {
    setEditing(t ? t.id : 'new');
    setDraft(toDraft(t));
  }

  async function save() {
    const input = {
      name: draft.name.trim(),
      durationMinutes: Number(draft.duration),
      feeKes: Number(draft.fee),
      active: draft.active,
    };
    if (!input.name || !Number.isFinite(input.durationMinutes) || !Number.isFinite(input.feeKes)) {
      toast.error('Enter a name, a duration and a fee.');
      return;
    }
    setSaving(true);
    try {
      if (editing === 'new') await api.clinicSettings.createConsultationType(input);
      else if (editing) await api.clinicSettings.updateConsultationType(editing, input);
      toast.success('Consultation type saved');
      setEditing(null);
      await load();
    } catch (e) {
      toastError(e, 'Could not save the consultation type');
    } finally {
      setSaving(false);
    }
  }

  const editRow = (key: string) => (
    <tr key={key} className="border-b bg-gray-50">
      <td className="px-3 py-2">
        <Input
          aria-label="Name"
          value={draft.name}
          onChange={(e) => setDraft({ ...draft, name: e.target.value })}
        />
      </td>
      <td className="px-3 py-2">
        <Input
          aria-label="Duration in minutes"
          type="number"
          min={5}
          max={240}
          className="w-24"
          value={draft.duration}
          onChange={(e) => setDraft({ ...draft, duration: e.target.value })}
        />
      </td>
      <td className="px-3 py-2">
        <Input
          aria-label="Fee in KES"
          type="number"
          min={0}
          step="1"
          className="w-28"
          value={draft.fee}
          onChange={(e) => setDraft({ ...draft, fee: e.target.value })}
        />
      </td>
      <td className="px-3 py-2">
        <label className="inline-flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.active}
            onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
          />
          Active
        </label>
      </td>
      <td className="px-3 py-2 text-right">
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </td>
    </tr>
  );

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>Consultation types</CardTitle>
          <CardDescription>
            Customers choose one when booking (if more than one is active). Saving a row confirms
            it.
          </CardDescription>
        </div>
        <Button size="sm" onClick={() => edit()} disabled={editing !== null}>
          <Plus className="mr-1 h-4 w-4" aria-hidden /> Add type
        </Button>
      </CardHeader>
      <CardContent>
        <LoadError message={error} onRetry={load} className="mb-4" />
        {!types ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs uppercase text-gray-500">
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Duration</th>
                  <th className="px-3 py-2">Fee (KES)</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {editing === 'new' && editRow('new')}
                {types.map((t) =>
                  editing === t.id ? (
                    editRow(t.id)
                  ) : (
                    <tr key={t.id} className="border-b">
                      <td className="px-3 py-2 font-medium">
                        {t.name}
                        {t.owner_to_confirm && (
                          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                            Owner to confirm
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">{t.duration_minutes} min</td>
                      <td className="px-3 py-2 tabular-nums">
                        {Number(t.fee_kes).toLocaleString('en-KE')}
                      </td>
                      <td className="px-3 py-2">
                        {t.active ? (
                          <span className="text-green-700">Active</span>
                        ) : (
                          <span className="text-gray-400">Inactive</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => edit(t)}
                          disabled={editing !== null}
                        >
                          Edit
                        </Button>
                      </td>
                    </tr>
                  ),
                )}
                {types.length === 0 && editing !== 'new' && (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-gray-500">
                      No consultation types yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Working patterns & leave ────────────────────────────────────────────────

function SchedulesCard() {
  const [doctors, setDoctors] = useState<ClinicOptometrist[] | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [leave, setLeave] = useState<OptometristLeave[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [doctorId, setDoctorId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [windows, setWindows] = useState<ScheduleWindow[]>([]);
  const [saving, setSaving] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ start: '', end: '', reason: '' });

  const load = useCallback(async () => {
    setError(null);
    try {
      const [d, b, l] = await Promise.all([
        api.clinicSettings.optometrists(),
        api.branches.list(),
        api.clinicSettings.leave(),
      ]);
      setDoctors(d);
      setBranches(b);
      setLeave(l);
    } catch (e) {
      setError(errorMessage(e, 'Failed to load optometrists'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const doctor = useMemo(
    () => doctors?.find((d) => d.id === doctorId) ?? null,
    [doctors, doctorId],
  );

  // Picking a doctor (or a branch) loads that doctor's saved pattern there.
  useEffect(() => {
    if (!doctor) {
      setWindows([]);
      return;
    }
    const b = branchId || doctor.branch_id || '';
    if (!branchId && b) setBranchId(b);
    setWindows(
      doctor.schedule
        .filter((s) => s.branch_id === b)
        .map((s) => ({ weekday: s.weekday, start: s.start.slice(0, 5), end: s.end.slice(0, 5) })),
    );
  }, [doctor, branchId]);

  const name = (id: string) => doctors?.find((d) => d.id === id)?.name ?? 'Optometrist';
  const branchName = (id: string | null) => branches.find((b) => b.id === id)?.name ?? '—';

  async function saveSchedule() {
    if (!doctorId || !branchId) return;
    setSaving(true);
    try {
      await api.clinicSettings.replaceSchedule(doctorId, { branchId, windows });
      toast.success('Working pattern saved');
      await load();
    } catch (e) {
      toastError(e, 'Could not save the working pattern');
    } finally {
      setSaving(false);
    }
  }

  async function addLeave() {
    if (!doctorId || !leaveForm.start) return;
    try {
      await api.clinicSettings.addLeave({
        optometristId: doctorId,
        startDate: leaveForm.start,
        endDate: leaveForm.end || leaveForm.start,
        reason: leaveForm.reason || undefined,
      });
      setLeaveForm({ start: '', end: '', reason: '' });
      toast.success('Leave added');
      setLeave(await api.clinicSettings.leave());
    } catch (e) {
      toastError(e, 'Could not add leave');
    }
  }

  async function removeLeave(id: string) {
    try {
      await api.clinicSettings.deleteLeave(id);
      setLeave((l) => l.filter((x) => x.id !== id));
    } catch (e) {
      toastError(e, 'Could not remove leave');
    }
  }

  const sortedWindows = windows
    .map((w, i) => ({ w, i }))
    .sort(
      (a, b) =>
        WEEKDAYS.findIndex((d) => d.id === a.w.weekday) -
          WEEKDAYS.findIndex((d) => d.id === b.w.weekday) || a.w.start.localeCompare(b.w.start),
    );

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Optometrist working patterns</CardTitle>
          <CardDescription>
            Weekly hours per branch. A branch with no patterns keeps using its opening hours.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <LoadError message={error} onRetry={load} />
          {!doctors ? (
            <Skeleton className="h-24 w-full" />
          ) : doctors.length === 0 ? (
            <p className="text-sm text-gray-500">
              No optometrists yet. Add a staff member with the Doctor role first.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase text-gray-500">
                      <th className="px-3 py-2">Optometrist</th>
                      <th className="px-3 py-2">Branch</th>
                      <th className="px-3 py-2">Reg. No.</th>
                      <th className="px-3 py-2">Pattern</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doctors.map((d) => (
                      <tr key={d.id} className="border-b">
                        <td className="px-3 py-2 font-medium">
                          <button
                            type="button"
                            className="text-brand-blue hover:underline"
                            onClick={() => {
                              setDoctorId(d.id);
                              setBranchId(d.branch_id ?? '');
                            }}
                          >
                            {d.name}
                          </button>
                          {!d.active && (
                            <span className="ml-2 text-xs text-gray-400">inactive</span>
                          )}
                        </td>
                        <td className="px-3 py-2">{d.branch_name ?? '—'}</td>
                        <td className="px-3 py-2">{d.registration_number ?? '—'}</td>
                        <td className="px-3 py-2 text-xs text-gray-600">
                          {d.schedule.length === 0
                            ? 'No pattern'
                            : `${d.schedule.length} window${d.schedule.length === 1 ? '' : 's'}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3 rounded-md border p-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="sched-doctor">Optometrist</Label>
                    <select
                      id="sched-doctor"
                      className={SELECT}
                      value={doctorId}
                      onChange={(e) => {
                        setDoctorId(e.target.value);
                        setBranchId(doctors.find((d) => d.id === e.target.value)?.branch_id ?? '');
                      }}
                    >
                      <option value="">Choose…</option>
                      {doctors.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="sched-branch">Branch</Label>
                    <select
                      id="sched-branch"
                      className={SELECT}
                      value={branchId}
                      onChange={(e) => setBranchId(e.target.value)}
                      disabled={!doctorId}
                    >
                      <option value="">Choose…</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {doctorId && branchId && (
                  <>
                    {sortedWindows.length === 0 ? (
                      <p className="text-sm text-gray-500">
                        No working hours at {branchName(branchId)} yet.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {sortedWindows.map(({ w, i }) => (
                          <li key={i} className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label="Weekday"
                              className={SELECT}
                              value={w.weekday}
                              onChange={(e) =>
                                setWindows((ws) =>
                                  ws.map((x, j) =>
                                    j === i ? { ...x, weekday: e.target.value as Weekday } : x,
                                  ),
                                )
                              }
                            >
                              {WEEKDAYS.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.label}
                                </option>
                              ))}
                            </select>
                            <Input
                              type="time"
                              aria-label="Start"
                              className="w-32"
                              value={w.start}
                              onChange={(e) =>
                                setWindows((ws) =>
                                  ws.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)),
                                )
                              }
                            />
                            <span className="text-gray-400">to</span>
                            <Input
                              type="time"
                              aria-label="End"
                              className="w-32"
                              value={w.end}
                              onChange={(e) =>
                                setWindows((ws) =>
                                  ws.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)),
                                )
                              }
                            />
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label="Remove window"
                              onClick={() => setWindows((ws) => ws.filter((_, j) => j !== i))}
                            >
                              <Trash2 className="h-4 w-4" aria-hidden />
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setWindows((ws) => [
                            ...ws,
                            { weekday: 'mon', start: '09:00', end: '17:00' },
                          ])
                        }
                      >
                        <Plus className="mr-1 h-4 w-4" aria-hidden /> Add hours
                      </Button>
                      <Button size="sm" onClick={() => void saveSchedule()} disabled={saving}>
                        {saving ? 'Saving…' : 'Save pattern'}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Leave and days off</CardTitle>
          <CardDescription>
            An optometrist on leave is not offered for booking on those dates (inclusive).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="leave-doctor">Optometrist</Label>
              <select
                id="leave-doctor"
                className={SELECT}
                value={doctorId}
                onChange={(e) => setDoctorId(e.target.value)}
              >
                <option value="">Choose…</option>
                {(doctors ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="leave-start">From</Label>
              <Input
                id="leave-start"
                type="date"
                value={leaveForm.start}
                onChange={(e) => setLeaveForm({ ...leaveForm, start: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="leave-end">To</Label>
              <Input
                id="leave-end"
                type="date"
                value={leaveForm.end}
                onChange={(e) => setLeaveForm({ ...leaveForm, end: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="leave-reason">Reason (optional)</Label>
              <Input
                id="leave-reason"
                maxLength={200}
                value={leaveForm.reason}
                onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
              />
            </div>
            <Button
              size="sm"
              onClick={() => void addLeave()}
              disabled={!doctorId || !leaveForm.start}
            >
              <Plus className="mr-1 h-4 w-4" aria-hidden /> Add leave
            </Button>
          </div>
          {leave.length === 0 ? (
            <p className="text-sm text-gray-500">No upcoming leave.</p>
          ) : (
            <ul className="divide-y text-sm">
              {leave.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium">{name(l.optometrist_id)}</span> ·{' '}
                    {l.start_date === l.end_date ? l.start_date : `${l.start_date} → ${l.end_date}`}
                    {l.reason ? <span className="text-gray-500"> · {l.reason}</span> : null}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Remove leave"
                    onClick={() => void removeLeave(l.id)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
