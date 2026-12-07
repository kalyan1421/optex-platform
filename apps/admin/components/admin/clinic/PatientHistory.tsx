'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ClipboardList, FileText, Stethoscope } from 'lucide-react';
import type { PatientHistory as History } from '@optex/api-client';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card';
import { Skeleton } from '../../ui/skeleton';
import { Button } from '../../ui/button';
import { api } from '@/lib/api';
import { LoadError, errorMessage } from '@/lib/feedback';
import { fmtDiopter } from './prescription-print';
import { openSignedFile } from './clinic-files';

type Entry =
  | { kind: 'consultation'; at: string; item: History['consultations'][number] }
  | { kind: 'prescription'; at: string; item: History['prescriptions'][number] }
  | { kind: 'intake'; at: string; item: History['eye_records'][number] };

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-KE', { dateStyle: 'medium' });
}

function rx(v: {
  sphere_od: number | null;
  cyl_od: number | null;
  axis_od: number | null;
  sphere_os: number | null;
  cyl_os: number | null;
  axis_os: number | null;
}) {
  return `OD ${fmtDiopter(v.sphere_od)} / ${fmtDiopter(v.cyl_od)} × ${v.axis_od ?? '—'}  ·  OS ${fmtDiopter(
    v.sphere_os,
  )} / ${fmtDiopter(v.cyl_os)} × ${v.axis_os ?? '—'}`;
}

/**
 * A patient's clinical timeline (CR-01 R5): consultations from every branch,
 * prescriptions (issued and uploaded) and intake forms, newest first. Opening
 * it is audit-logged server-side.
 */
export function PatientHistory({ customerId }: { customerId: string }) {
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.clinic.patientHistory(customerId));
    } catch (e) {
      setError(errorMessage(e, 'Failed to load the patient history'));
    }
  }, [customerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const entries = useMemo<Entry[]>(() => {
    if (!data) return [];
    // A superseded consultation version is still listed (history is history),
    // but drafts of an amendment are shown only through the visit itself.
    const list: Entry[] = [
      ...data.consultations.map((c) => ({
        kind: 'consultation' as const,
        at: c.finalised_at ?? c.created_at,
        item: c,
      })),
      ...data.prescriptions.map((p) => ({
        kind: 'prescription' as const,
        at: p.signed_at ?? p.created_at,
        item: p,
      })),
      ...data.eye_records.map((r) => ({ kind: 'intake' as const, at: r.created_at, item: r })),
    ];
    return list.sort((a, b) => b.at.localeCompare(a.at));
  }, [data]);

  if (error) return <LoadError message={error} onRetry={load} />;
  if (!data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/clinic"
          className="hover:text-brand-blue mb-2 inline-flex items-center gap-1 text-sm text-gray-500"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Clinic schedule
        </Link>
        <h1 className="text-brand-dark text-2xl font-bold">
          {data.patient.full_name ?? 'Patient'}
        </h1>
        <p className="text-sm text-gray-500">
          {[data.patient.phone, data.patient.email].filter(Boolean).join(' · ')}
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Clinical history</CardTitle>
        </CardHeader>
        <CardContent>
          {entries.length === 0 ? (
            <p className="py-6 text-sm text-gray-500">No clinical records yet.</p>
          ) : (
            <ol className="relative space-y-6 border-l border-gray-200 pl-6">
              {entries.map((e) => (
                <li key={`${e.kind}-${e.item.id}`} className="relative">
                  <span className="ring-brand-blue absolute -left-[33px] flex h-4 w-4 items-center justify-center rounded-full bg-white ring-2" />
                  <div className="text-xs text-gray-500">{fmtDate(e.at)}</div>
                  {e.kind === 'consultation' && (
                    <div>
                      <Link
                        href={`/clinic/consultations/${e.item.id}`}
                        className="text-brand-blue inline-flex items-center gap-1 font-medium hover:underline"
                      >
                        <Stethoscope className="h-4 w-4" aria-hidden /> Consultation v
                        {e.item.version}
                        {e.item.status === 'draft'
                          ? ' (draft)'
                          : e.item.superseded_at
                            ? ' (superseded)'
                            : ''}
                      </Link>
                      <div className="text-sm text-gray-700">
                        {e.item.branch?.name ?? ''} · {e.item.optometrist_name}
                      </div>
                      {e.item.chief_complaint && (
                        <div className="text-sm">Complaint: {e.item.chief_complaint}</div>
                      )}
                      {e.item.diagnosis && (
                        <div className="text-sm">Diagnosis: {e.item.diagnosis}</div>
                      )}
                      <div className="font-mono text-xs text-gray-600">{rx(e.item)}</div>
                      {e.item.follow_up_date && (
                        <div className="text-xs text-gray-500">
                          Follow-up {e.item.follow_up_date}
                        </div>
                      )}
                    </div>
                  )}
                  {e.kind === 'prescription' && (
                    <div>
                      <div className="inline-flex items-center gap-1 font-medium">
                        <FileText className="text-brand-blue h-4 w-4" aria-hidden />
                        {e.item.source === 'consultation'
                          ? `Issued prescription ${e.item.prescription_number ?? ''}`
                          : 'Uploaded prescription'}
                        {e.item.superseded_at ? ' (superseded)' : ''}
                      </div>
                      {e.item.source === 'consultation' && (
                        <div className="text-sm text-gray-700">
                          {e.item.issued_by_name} · valid until {e.item.valid_until}
                        </div>
                      )}
                      <div className="font-mono text-xs text-gray-600">{rx(e.item)}</div>
                      {e.item.source === 'consultation' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-2"
                          onClick={() =>
                            void openSignedFile(
                              () => api.clinic.prescriptionPdf(e.item.id),
                              'Could not open the prescription PDF',
                            )
                          }
                        >
                          Download PDF
                        </Button>
                      ) : e.item.has_file ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-2"
                          onClick={() =>
                            void openSignedFile(
                              () => api.clinic.patientScan(customerId, e.item.id),
                              'Could not open the scan',
                            )
                          }
                        >
                          View scan
                        </Button>
                      ) : null}
                    </div>
                  )}
                  {e.kind === 'intake' && (
                    <div>
                      <div className="inline-flex items-center gap-1 font-medium">
                        <ClipboardList className="text-brand-blue h-4 w-4" aria-hidden /> Intake
                        form (self-reported)
                      </div>
                      {e.item.conditions.length > 0 && (
                        <div className="text-sm">Conditions: {e.item.conditions.join(', ')}</div>
                      )}
                      {e.item.history_notes && (
                        <div className="text-sm text-gray-600">{e.item.history_notes}</div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
