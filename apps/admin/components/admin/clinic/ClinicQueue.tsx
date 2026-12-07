'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ListOrdered, RefreshCw } from 'lucide-react';
import type { ClinicAppointment, ClinicQueueState } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Skeleton } from '../../ui/skeleton';
import { api } from '@/lib/api';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { useCurrentUser } from '@/lib/user-context';

const STATES: { id: ClinicQueueState; label: string; tone: string }[] = [
  { id: 'checked_in', label: 'Checked in', tone: 'bg-blue-100 text-blue-800' },
  { id: 'in_consultation', label: 'In consultation', tone: 'bg-amber-100 text-amber-800' },
  { id: 'done', label: 'Done', tone: 'bg-green-100 text-green-800' },
  { id: 'booked', label: 'Not arrived', tone: 'bg-gray-100 text-gray-700' },
];

function fmtTime(iso: string | null | undefined) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-KE', {
    timeZone: 'Africa/Nairobi',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Today's clinic queue (R5 follow-ups): the branch's patients for today by
 * where they are — checked in, in consultation, done, not arrived yet. The
 * state is derived server-side from check-in and the consultation.
 */
export function ClinicQueue() {
  const router = useRouter();
  const { hasPermission } = useCurrentUser();
  const canWrite = hasPermission('consultations.write');
  const canCheckIn = hasPermission('appointments.write');
  const [rows, setRows] = useState<ClinicAppointment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ClinicQueueState | 'all'>('all');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows(await api.clinic.queue());
    } catch (e) {
      setError(errorMessage(e, 'Failed to load the queue'));
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rows ?? [])
      c[r.queue_state ?? 'booked'] = (c[r.queue_state ?? 'booked'] ?? 0) + 1;
    return c;
  }, [rows]);

  async function open(row: ClinicAppointment) {
    if (row.consultation) {
      router.push(`/clinic/consultations/${row.consultation.id}`);
      return;
    }
    setBusy(row.id);
    try {
      const c = await api.clinic.start(row.id);
      router.push(`/clinic/consultations/${c.id}`);
    } catch (e) {
      toastError(e, 'Could not start the consultation');
    } finally {
      setBusy(null);
    }
  }

  async function checkIn(row: ClinicAppointment) {
    setBusy(row.id);
    try {
      await api.clinic.checkIn(row.id);
      await load();
    } catch (e) {
      toastError(e, 'Could not check the patient in');
    } finally {
      setBusy(null);
    }
  }

  const visibleStates = filter === 'all' ? STATES : STATES.filter((s) => s.id === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/clinic"
            className="hover:text-brand-blue mb-2 inline-flex items-center gap-1 text-sm text-gray-500"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> Clinic schedule
          </Link>
          <h1 className="text-brand-dark flex items-center gap-2 text-2xl font-bold">
            <ListOrdered className="text-brand-blue h-6 w-6" aria-hidden /> Today&apos;s queue
          </h1>
          <p className="text-sm text-gray-500">Refreshes every minute. Times are Nairobi time.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-4 w-4" aria-hidden /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={filter === 'all' ? 'default' : 'outline'}
          onClick={() => setFilter('all')}
        >
          All ({rows?.length ?? 0})
        </Button>
        {STATES.map((s) => (
          <Button
            key={s.id}
            size="sm"
            variant={filter === s.id ? 'default' : 'outline'}
            onClick={() => setFilter(s.id)}
          >
            {s.label} ({counts[s.id] ?? 0})
          </Button>
        ))}
      </div>

      <LoadError message={error} onRetry={load} />
      {!rows && !error ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        visibleStates.map((state) => {
          const list = (rows ?? []).filter((r) => (r.queue_state ?? 'booked') === state.id);
          return (
            <Card key={state.id}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${state.tone}`}>
                    {state.label}
                  </span>
                  <span className="text-sm font-normal text-gray-500">{list.length}</span>
                </CardTitle>
                {state.id === 'booked' && (
                  <CardDescription>Booked for today, not checked in yet.</CardDescription>
                )}
              </CardHeader>
              <CardContent>
                {list.length === 0 ? (
                  <p className="text-sm text-gray-500">Nobody here.</p>
                ) : (
                  <ul className="divide-y">
                    {list.map((row) => {
                      const name = row.customer?.full_name ?? row.contact_name ?? 'Guest';
                      return (
                        <li
                          key={row.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <div>
                            <div className="font-medium">
                              <span className="mr-2 tabular-nums text-gray-500">
                                {fmtTime(row.scheduled_at)}
                              </span>
                              {name}
                            </div>
                            <div className="text-xs text-gray-500">
                              {row.consultation_type?.name ?? row.type.replace(/_/g, ' ')}
                              {row.checked_in_at
                                ? ` · checked in ${fmtTime(row.checked_in_at)}`
                                : ''}
                              {row.consultation ? ` · ${row.consultation.optometrist_name}` : ''}
                            </div>
                          </div>
                          <div className="flex gap-2">
                            {state.id === 'booked' && canCheckIn && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy === row.id}
                                onClick={() => void checkIn(row)}
                              >
                                Check in
                              </Button>
                            )}
                            {row.consultation ? (
                              <Button size="sm" variant="outline" onClick={() => void open(row)}>
                                Open
                              </Button>
                            ) : canWrite && row.customer_id ? (
                              <Button
                                size="sm"
                                disabled={busy === row.id}
                                onClick={() => void open(row)}
                              >
                                {busy === row.id ? 'Starting…' : 'Start'}
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
