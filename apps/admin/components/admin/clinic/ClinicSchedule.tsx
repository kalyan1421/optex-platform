'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Stethoscope, CalendarDays, ListOrdered, Settings2 } from 'lucide-react';
import type { ClinicAppointment } from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Skeleton } from '../../ui/skeleton';
import { api } from '@/lib/api';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { useCurrentUser } from '@/lib/user-context';

type Scope = 'today' | 'upcoming' | 'date';

const TYPE_LABEL: Record<string, string> = {
  eye_test: 'Eye test',
  consultation: 'Consultation',
  frame_fitting: 'Frame fitting',
};

function fmtTime(iso: string, withDate: boolean) {
  return new Date(iso).toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    ...(withDate ? { weekday: 'short', day: 'numeric', month: 'short' } : {}),
    hour: '2-digit',
    minute: '2-digit',
  });
}

function ConsultationBadge({ c }: { c: ClinicAppointment['consultation'] }) {
  if (!c) return <span className="text-xs text-gray-400">Not started</span>;
  const draft = c.status === 'draft';
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
        draft ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'
      }`}
    >
      {draft ? (c.version > 1 ? `Amendment v${c.version}` : 'Draft') : `Finalised v${c.version}`}
    </span>
  );
}

/**
 * The optometrist's day (CR-01 R5): their branch's appointments for today,
 * the next two weeks, or a chosen date, with each visit's consultation state.
 * "Start" opens (or creates) the consultation for that visit.
 */
export function ClinicSchedule() {
  const router = useRouter();
  const { hasPermission } = useCurrentUser();
  const canWrite = hasPermission('consultations.write');
  const [scope, setScope] = useState<Scope>('today');
  const [date, setDate] = useState('');
  const [rows, setRows] = useState<ClinicAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (scope === 'date' && !date) return;
    setLoading(true);
    setError(null);
    try {
      setRows(await api.clinic.schedule({ scope, date: scope === 'date' ? date : undefined }));
    } catch (e) {
      setError(errorMessage(e, 'Failed to load the clinic schedule'));
    } finally {
      setLoading(false);
    }
  }, [scope, date]);

  useEffect(() => {
    void load();
  }, [load]);

  async function open(row: ClinicAppointment) {
    if (row.consultation) {
      router.push(`/clinic/consultations/${row.consultation.id}`);
      return;
    }
    setStarting(row.id);
    try {
      const c = await api.clinic.start(row.id);
      router.push(`/clinic/consultations/${c.id}`);
    } catch (e) {
      toastError(e, 'Could not start the consultation');
    } finally {
      setStarting(null);
    }
  }

  const tabs: { id: Scope; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: 'upcoming', label: 'Next 14 days' },
    { id: 'date', label: 'Pick a date' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="text-brand-dark flex items-center gap-2 text-2xl font-bold">
            <Stethoscope className="text-brand-blue h-6 w-6" aria-hidden /> Clinic
          </h1>
          <p className="text-sm text-gray-500">
            Your branch&apos;s appointments. Open a visit to record the consultation and issue a
            prescription.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link href="/clinic/queue">
              <ListOrdered className="mr-1 h-4 w-4" aria-hidden /> Today&apos;s queue
            </Link>
          </Button>
          {hasPermission('clinic.manage') && (
            <Button asChild size="sm" variant="outline">
              <Link href="/clinic/settings">
                <Settings2 className="mr-1 h-4 w-4" aria-hidden /> Clinic settings
              </Link>
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <CardTitle>Schedule</CardTitle>
            <CardDescription>Times are Nairobi time.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {tabs.map((t) => (
              <Button
                key={t.id}
                size="sm"
                variant={scope === t.id ? 'default' : 'outline'}
                onClick={() => setScope(t.id)}
              >
                {t.label}
              </Button>
            ))}
            {scope === 'date' && (
              <Input
                type="date"
                aria-label="Schedule date"
                className="w-40"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            )}
          </div>
        </CardHeader>
        <CardContent>
          <LoadError message={error} onRetry={load} className="mb-4" />
          {scope === 'date' && !date ? (
            <p className="flex items-center gap-2 py-8 text-sm text-gray-500">
              <CalendarDays className="h-4 w-4" aria-hidden /> Choose a date to see its
              appointments.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-gray-500">
                    <th className="px-3 py-2">Time</th>
                    <th className="px-3 py-2">Patient</th>
                    <th className="px-3 py-2">Visit</th>
                    <th className="px-3 py-2">Appointment</th>
                    <th className="px-3 py-2">Consultation</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <tr key={i} className="border-b">
                        {Array.from({ length: 6 }).map((__, j) => (
                          <td key={j} className="px-3 py-3">
                            <Skeleton className="h-4 w-full" />
                          </td>
                        ))}
                      </tr>
                    ))
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-10 text-center text-gray-500">
                        No appointments in this period.
                      </td>
                    </tr>
                  ) : (
                    rows.map((row) => {
                      const name = row.customer?.full_name ?? row.contact_name ?? 'Guest';
                      return (
                        <tr key={row.id} className="border-b hover:bg-gray-50">
                          <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                            {fmtTime(row.scheduled_at, scope !== 'today')}
                          </td>
                          <td className="px-3 py-3">
                            {row.customer_id ? (
                              <Link
                                href={`/clinic/patients/${row.customer_id}`}
                                className="text-brand-blue font-medium hover:underline"
                              >
                                {name}
                              </Link>
                            ) : (
                              <span className="font-medium">{name}</span>
                            )}
                            <div className="text-xs text-gray-500">
                              {row.customer?.phone ?? row.contact_phone ?? ''}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            {row.consultation_type?.name ?? TYPE_LABEL[row.type] ?? row.type}
                          </td>
                          <td className="px-3 py-3 capitalize">{row.status.replace(/_/g, ' ')}</td>
                          <td className="px-3 py-3">
                            <ConsultationBadge c={row.consultation} />
                          </td>
                          <td className="px-3 py-3 text-right">
                            {row.consultation ? (
                              <Button size="sm" variant="outline" onClick={() => open(row)}>
                                Open
                              </Button>
                            ) : canWrite && row.customer_id ? (
                              <Button
                                size="sm"
                                onClick={() => open(row)}
                                disabled={starting === row.id}
                              >
                                {starting === row.id ? 'Starting…' : 'Start'}
                              </Button>
                            ) : (
                              <span className="text-xs text-gray-400">
                                {row.customer_id ? '—' : 'Guest booking'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
