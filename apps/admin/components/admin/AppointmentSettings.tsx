'use client';

/**
 * Per-branch appointment slot settings (wave 3, admin-ops): slot length,
 * opening hours per weekday, breaks and max bookings per slot. Read with
 * `appointments.read`; saving needs `appointments.settings` (Super Admin,
 * Branch Manager for their own branch — the API only returns that branch).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, Save, Trash2 } from 'lucide-react';
import {
  ApiError,
  SLOT_MINUTE_OPTIONS,
  type AppointmentSettings as Settings,
  type TimeWindow,
  type Weekday,
} from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { api } from '@/lib/api';
import { useCurrentUser } from '@/lib/user-context';
import { LoadError, errorMessage } from '@/lib/feedback';
import { toast } from 'sonner';

const DAYS: { key: Weekday; label: string }[] = [
  { key: 'mon', label: 'Monday' },
  { key: 'tue', label: 'Tuesday' },
  { key: 'wed', label: 'Wednesday' },
  { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' },
  { key: 'sat', label: 'Saturday' },
  { key: 'sun', label: 'Sunday' },
];
const MAX_BREAKS = 4;

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};
const toHhMm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Same rule as the API's `generateSlots` — preview only, the server decides. */
function previewSlots(hours: TimeWindow | null, breaks: TimeWindow[], slot: number): string[] {
  if (!hours || !hours[0] || !hours[1]) return [];
  const start = toMin(hours[0]);
  const end = toMin(hours[1]);
  const out: string[] = [];
  for (let m = start; m + slot <= end; m += slot) {
    if (breaks.some(([s, e]) => s && e && m < toMin(e) && m + slot > toMin(s))) continue;
    out.push(toHhMm(m));
  }
  return out;
}

export function AppointmentSettings() {
  const { hasPermission } = useCurrentUser();
  const canEdit = hasPermission('appointments.settings');

  const [all, setAll] = useState<Settings[]>([]);
  const [branchId, setBranchId] = useState<string>('');
  const [draft, setDraft] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [previewDay, setPreviewDay] = useState<Weekday>('mon');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await api.admin.appointmentSettings.list();
      setAll(rows);
      setBranchId((current) =>
        current && rows.some((r) => r.branchId === current) ? current : (rows[0]?.branchId ?? ''),
      );
    } catch (e) {
      setLoadError(errorMessage(e, 'Could not load slot settings'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const found = all.find((r) => r.branchId === branchId) ?? null;
    setDraft(found ? (JSON.parse(JSON.stringify(found)) as Settings) : null);
    setProblems([]);
  }, [all, branchId]);

  const preview = useMemo(
    () =>
      draft
        ? previewSlots(draft.hours[previewDay], draft.breaks[previewDay], draft.slotMinutes)
        : [],
    [draft, previewDay],
  );

  function patch(fn: (d: Settings) => void) {
    setDraft((d) => {
      if (!d) return d;
      const next = JSON.parse(JSON.stringify(d)) as Settings;
      fn(next);
      return next;
    });
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    setProblems([]);
    try {
      const saved = await api.admin.appointmentSettings.update(draft.branchId, {
        slotMinutes: draft.slotMinutes,
        capacity: draft.capacity,
        hours: draft.hours,
        breaks: draft.breaks,
      });
      setAll((rows) => rows.map((r) => (r.branchId === saved.branchId ? saved : r)));
      toast.success('Slot settings saved');
    } catch (e) {
      const msg = e instanceof ApiError ? e.body?.message : undefined;
      const list = Array.isArray(msg) ? msg : [errorMessage(e, 'Could not save slot settings')];
      setProblems(list);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link
            href="/appointments"
            className="mb-2 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"
          >
            <ArrowLeft className="h-4 w-4" /> Appointments
          </Link>
          <h2 className="text-2xl font-bold text-gray-900">Appointment slot settings</h2>
          <p className="mt-1 text-gray-500">
            Slot length, opening hours, breaks and bookings per slot for each branch. The booking
            page and app use these immediately.
          </p>
          <Link
            href="/appointments/closures"
            className="mt-2 inline-block text-sm font-medium text-[#2E3192] underline"
          >
            Public holidays and closures →
          </Link>
        </div>
        {canEdit && draft && (
          <Button onClick={() => void save()} disabled={saving} className="bg-[#2E3192]">
            <Save className="mr-2 h-4 w-4" />
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
        )}
      </div>

      <LoadError message={loadError} onRetry={() => void load()} />

      {loading ? (
        <Skeleton className="h-64 w-full" />
      ) : all.length === 0 ? (
        !loadError && <p className="text-sm text-gray-500">No branches to configure.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="branch" className="text-sm font-medium text-gray-700">
              Branch
            </label>
            <select
              id="branch"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm"
            >
              {all.map((b) => (
                <option key={b.branchId} value={b.branchId}>
                  {b.branchName}
                  {b.isActive ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
            {!canEdit && (
              <span className="text-sm text-gray-500">
                Read-only — your role cannot edit these.
              </span>
            )}
          </div>

          {problems.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
            >
              <p className="font-medium">Not saved — please fix:</p>
              <ul className="mt-1 list-disc pl-5">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}

          {draft && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>Slots</CardTitle>
                  <CardDescription>
                    How long each appointment is, and how many at once.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-6">
                  <div>
                    <label
                      htmlFor="slotMinutes"
                      className="block text-sm font-medium text-gray-700"
                    >
                      Slot length
                    </label>
                    <select
                      id="slotMinutes"
                      disabled={!canEdit}
                      value={draft.slotMinutes}
                      onChange={(e) => patch((d) => (d.slotMinutes = Number(e.target.value)))}
                      className="mt-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
                    >
                      {SLOT_MINUTE_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {m} minutes
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="capacity" className="block text-sm font-medium text-gray-700">
                      Max bookings per slot
                    </label>
                    <Input
                      id="capacity"
                      type="number"
                      min={1}
                      max={50}
                      disabled={!canEdit}
                      value={draft.capacity}
                      onChange={(e) => patch((d) => (d.capacity = Number(e.target.value)))}
                      className="mt-1 w-28"
                    />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Opening hours and breaks</CardTitle>
                  <CardDescription>
                    A slot that overlaps a break is not offered. Up to {MAX_BREAKS} breaks a day.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {DAYS.map(({ key, label }) => {
                    const hours = draft.hours[key];
                    const breaks = draft.breaks[key] ?? [];
                    return (
                      <div
                        key={key}
                        className="flex flex-wrap items-start gap-4 border-b border-gray-100 pb-4 last:border-0"
                      >
                        <div className="w-28 pt-2 text-sm font-medium text-gray-800">{label}</div>
                        <label className="flex items-center gap-2 pt-2 text-sm">
                          <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={hours !== null}
                            onChange={(e) =>
                              patch((d) => {
                                d.hours[key] = e.target.checked ? ['09:00', '17:00'] : null;
                                if (!e.target.checked) d.breaks[key] = [];
                              })
                            }
                          />
                          Open
                        </label>
                        {hours ? (
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <Input
                                type="time"
                                aria-label={`${label} opening time`}
                                disabled={!canEdit}
                                value={hours[0]}
                                onChange={(e) =>
                                  patch((d) => (d.hours[key] = [e.target.value, hours[1]]))
                                }
                                className="w-32"
                              />
                              <span className="text-gray-400">to</span>
                              <Input
                                type="time"
                                aria-label={`${label} closing time`}
                                disabled={!canEdit}
                                value={hours[1]}
                                onChange={(e) =>
                                  patch((d) => (d.hours[key] = [hours[0], e.target.value]))
                                }
                                className="w-32"
                              />
                            </div>
                            {breaks.map((b, i) => (
                              <div
                                key={i}
                                className="flex items-center gap-2 text-sm text-gray-600"
                              >
                                <span className="w-12">Break</span>
                                <Input
                                  type="time"
                                  aria-label={`${label} break ${i + 1} start`}
                                  disabled={!canEdit}
                                  value={b[0]}
                                  onChange={(e) =>
                                    patch((d) => (d.breaks[key][i] = [e.target.value, b[1]]))
                                  }
                                  className="w-32"
                                />
                                <span className="text-gray-400">to</span>
                                <Input
                                  type="time"
                                  aria-label={`${label} break ${i + 1} end`}
                                  disabled={!canEdit}
                                  value={b[1]}
                                  onChange={(e) =>
                                    patch((d) => (d.breaks[key][i] = [b[0], e.target.value]))
                                  }
                                  className="w-32"
                                />
                                {canEdit && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`Remove ${label} break ${i + 1}`}
                                    onClick={() => patch((d) => d.breaks[key].splice(i, 1))}
                                  >
                                    <Trash2 className="h-4 w-4 text-[#E53935]" />
                                  </Button>
                                )}
                              </div>
                            ))}
                            {canEdit && breaks.length < MAX_BREAKS && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  patch((d) => {
                                    d.breaks[key] = [...(d.breaks[key] ?? []), ['13:00', '14:00']];
                                  })
                                }
                              >
                                <Plus className="mr-1 h-3.5 w-3.5" /> Add break
                              </Button>
                            )}
                          </div>
                        ) : (
                          <span className="pt-2 text-sm text-gray-400">Closed</span>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Preview</CardTitle>
                  <CardDescription>
                    Slots customers would see (before existing bookings), from the unsaved values
                    above.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <select
                    aria-label="Preview day"
                    value={previewDay}
                    onChange={(e) => setPreviewDay(e.target.value as Weekday)}
                    className="rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    {DAYS.map((d) => (
                      <option key={d.key} value={d.key}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                  {preview.length === 0 ? (
                    <p className="text-sm text-gray-500">No slots on this day.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {preview.map((t) => (
                        <span
                          key={t}
                          className="rounded-md border border-gray-200 px-2 py-1 font-mono text-xs"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-gray-500">
                    {preview.length} slot{preview.length === 1 ? '' : 's'} × {draft.capacity}{' '}
                    booking{draft.capacity === 1 ? '' : 's'} each.
                  </p>
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
