'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Download,
  FileSignature,
  FileText,
  History,
  Lock,
  PencilLine,
  Printer,
} from 'lucide-react';
import type {
  ConsultationClinical,
  ConsultationDetail,
  SaveConsultationInput,
} from '@optex/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card';
import { Button } from '../../ui/button';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Textarea } from '../../ui/textarea';
import { Skeleton } from '../../ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog';
import { api } from '@/lib/api';
import { LoadError, errorMessage, toastError } from '@/lib/feedback';
import { useCurrentUser } from '@/lib/user-context';
import { fmtDiopter, printPrescription } from './prescription-print';
import { openSignedFile } from './clinic-files';

type Field = keyof ConsultationClinical;
type FormState = Record<Field, string>;

const TEXT_FIELDS: Field[] = [
  'chief_complaint',
  'history',
  'va_unaided_od',
  'va_unaided_os',
  'va_aided_od',
  'va_aided_os',
  'findings',
  'diagnosis',
  'recommendations',
  'follow_up_date',
];
const NUMBER_FIELDS: Field[] = [
  'iop_od',
  'iop_os',
  'sphere_od',
  'sphere_os',
  'cyl_od',
  'cyl_os',
  'axis_od',
  'axis_os',
  'add_od',
  'add_os',
  'pd_od',
  'pd_os',
];
const ALL_FIELDS = [...TEXT_FIELDS, ...NUMBER_FIELDS];

function toForm(c: ConsultationClinical): FormState {
  const out = {} as FormState;
  for (const f of ALL_FIELDS) {
    const v = c[f];
    out[f] = v === null || v === undefined ? '' : String(v);
  }
  return out;
}

/** Only the fields that changed, typed for the API (`''` → null). */
function diff(form: FormState, original: ConsultationClinical): SaveConsultationInput {
  const patch: Record<string, string | number | null> = {};
  for (const f of ALL_FIELDS) {
    const raw = form[f].trim();
    const value = raw === '' ? null : NUMBER_FIELDS.includes(f) ? Number(raw) : raw;
    const before = original[f] === undefined ? null : original[f];
    const same =
      NUMBER_FIELDS.includes(f) && value !== null && before !== null
        ? Number(before) === value
        : value === before;
    if (!same) patch[f] = value;
  }
  return patch as SaveConsultationInput;
}

const GRID: { label: string; od: Field; os: Field; step: string; min: number; max: number }[] = [
  { label: 'SPH', od: 'sphere_od', os: 'sphere_os', step: '0.25', min: -30, max: 30 },
  { label: 'CYL', od: 'cyl_od', os: 'cyl_os', step: '0.25', min: -15, max: 15 },
  { label: 'AXIS', od: 'axis_od', os: 'axis_os', step: '1', min: 0, max: 180 },
  { label: 'ADD', od: 'add_od', os: 'add_os', step: '0.25', min: 0, max: 5 },
  { label: 'PD (mm)', od: 'pd_od', os: 'pd_os', step: '0.5', min: 15, max: 45 },
];

function fmtDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-KE', { dateStyle: 'medium', timeStyle: 'short' });
}

/**
 * One consultation (CR-01 R5): the structured clinical form while it is a
 * draft, a read-only record once finalised (with Amend / Issue prescription /
 * Print), and the version history of the visit.
 */
export function ConsultationEditor({ id }: { id: string }) {
  const router = useRouter();
  const { hasPermission } = useCurrentUser();
  const canWrite = hasPermission('consultations.write');
  const canIssue = hasPermission('prescriptions.issue');

  const [detail, setDetail] = useState<ConsultationDetail | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmFinalise, setConfirmFinalise] = useState(false);
  const [amendOpen, setAmendOpen] = useState(false);
  const [amendReason, setAmendReason] = useState('');
  const [issueOpen, setIssueOpen] = useState(false);
  const [validUntil, setValidUntil] = useState('');
  const [rxNotes, setRxNotes] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      const d = await api.clinic.get(id);
      setDetail(d);
      setForm(toForm(d));
    } catch (e) {
      setError(errorMessage(e, 'Failed to load the consultation'));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const editable = Boolean(detail && detail.status === 'draft' && canWrite);
  const patch = useMemo(() => (detail && form ? diff(form, detail) : {}), [detail, form]);
  const dirty = Object.keys(patch).length > 0;

  async function save(quiet = false): Promise<boolean> {
    if (!detail || !dirty) return true;
    setBusy('save');
    try {
      await api.clinic.save(detail.id, patch);
      await load();
      if (!quiet) toast.success('Draft saved');
      return true;
    } catch (e) {
      toastError(e, 'Could not save the draft');
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function finalise() {
    if (!detail) return;
    if (!(await save(true))) return;
    setBusy('finalise');
    try {
      await api.clinic.finalise(detail.id);
      setConfirmFinalise(false);
      toast.success('Consultation finalised');
      await load();
    } catch (e) {
      toastError(e, 'Could not finalise');
    } finally {
      setBusy(null);
    }
  }

  async function amend() {
    if (!detail) return;
    setBusy('amend');
    try {
      const next = await api.clinic.amend(detail.id, amendReason.trim());
      setAmendOpen(false);
      setAmendReason('');
      toast.success(`Amendment v${next.version} opened`);
      router.push(`/clinic/consultations/${next.id}`);
    } catch (e) {
      toastError(e, 'Could not open an amendment');
    } finally {
      setBusy(null);
    }
  }

  async function issue() {
    if (!detail) return;
    setBusy('issue');
    try {
      await api.clinic.issuePrescription(detail.id, {
        validUntil: validUntil || undefined,
        recommendations: rxNotes.trim() || undefined,
      });
      setIssueOpen(false);
      toast.success('Prescription issued');
      await load();
    } catch (e) {
      toastError(e, 'Could not issue the prescription');
    } finally {
      setBusy(null);
    }
  }

  if (error) return <LoadError message={error} onRetry={load} />;
  if (!detail || !form) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const set = (f: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((prev) => (prev ? { ...prev, [f]: e.target.value } : prev));

  const text = (f: Field, label: string, rows = 3, required = false) => (
    <div className="space-y-1">
      <Label htmlFor={f}>
        {label}
        {required && editable ? <span className="text-brand-red"> *</span> : null}
      </Label>
      {editable ? (
        <Textarea id={f} rows={rows} value={form[f]} onChange={set(f)} maxLength={4000} />
      ) : (
        <p className="min-h-6 whitespace-pre-wrap text-sm text-gray-800">{form[f] || '—'}</p>
      )}
    </div>
  );

  const cell = (f: Field, step: string, min: number, max: number, label: string) =>
    editable ? (
      <Input
        type="number"
        inputMode="decimal"
        aria-label={label}
        step={step}
        min={min}
        max={max}
        value={form[f]}
        onChange={set(f)}
        className="h-8 text-center tabular-nums"
      />
    ) : (
      <span className="tabular-nums">
        {f.startsWith('axis')
          ? form[f] || '—'
          : f.startsWith('pd')
            ? form[f]
              ? Number(form[f]).toFixed(1)
              : '—'
            : fmtDiopter(form[f])}
      </span>
    );

  const smallText = (f: Field, label: string) =>
    editable ? (
      <Input aria-label={label} value={form[f]} onChange={set(f)} maxLength={20} className="h-8" />
    ) : (
      <span>{form[f] || '—'}</span>
    );

  const isCurrent = detail.status === 'finalised' && !detail.superseded_at;
  const patientName = detail.patient?.full_name ?? 'Patient';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/clinic"
            className="hover:text-brand-blue mb-2 inline-flex items-center gap-1 text-sm text-gray-500"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> Clinic schedule
          </Link>
          <h1 className="text-brand-dark text-2xl font-bold">{patientName}</h1>
          <p className="text-sm text-gray-500">
            {detail.appointment
              ? `${detail.consultation_type?.name ?? detail.appointment.type.replace(/_/g, ' ')} · ${fmtDate(detail.appointment.scheduled_at)} · ${detail.appointment.branch?.name ?? ''}`
              : ''}
          </p>
          <p className="mt-1 text-sm">
            <span
              className={`mr-2 inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                detail.status === 'draft'
                  ? 'bg-amber-100 text-amber-800'
                  : detail.superseded_at
                    ? 'bg-gray-100 text-gray-600'
                    : 'bg-green-100 text-green-800'
              }`}
            >
              {detail.status === 'draft'
                ? 'Draft'
                : detail.superseded_at
                  ? 'Superseded'
                  : 'Finalised'}{' '}
              · v{detail.version}
            </span>
            <span className="text-gray-500">by {detail.optometrist_name}</span>
          </p>
          {detail.amendment_reason && (
            <p className="mt-1 text-sm text-gray-600">
              Amendment reason: <em>{detail.amendment_reason}</em>
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href={`/clinic/patients/${detail.customer_id}`}>
              <History className="mr-1 h-4 w-4" aria-hidden /> Patient history
            </Link>
          </Button>
          {editable && (
            <>
              <Button variant="outline" onClick={() => save()} disabled={!dirty || busy !== null}>
                {busy === 'save' ? 'Saving…' : 'Save draft'}
              </Button>
              <Button onClick={() => setConfirmFinalise(true)} disabled={busy !== null}>
                <Lock className="mr-1 h-4 w-4" aria-hidden /> Finalise
              </Button>
            </>
          )}
          {isCurrent && canWrite && (
            <Button variant="outline" onClick={() => setAmendOpen(true)} disabled={busy !== null}>
              <PencilLine className="mr-1 h-4 w-4" aria-hidden /> Amend
            </Button>
          )}
          {isCurrent && canIssue && !detail.prescription && (
            <Button onClick={() => setIssueOpen(true)} disabled={busy !== null}>
              <FileSignature className="mr-1 h-4 w-4" aria-hidden /> Issue prescription
            </Button>
          )}
          {detail.prescription && (
            <Button
              variant="outline"
              onClick={() => {
                if (!printPrescription(detail.prescription!, patientName)) {
                  toast.error('Allow pop-ups for this site to print.');
                }
              }}
            >
              <Printer className="mr-1 h-4 w-4" aria-hidden /> Print prescription
            </Button>
          )}
          {detail.prescription && (
            <Button
              variant="outline"
              onClick={() =>
                void openSignedFile(
                  () => api.clinic.prescriptionPdf(detail.prescription!.id),
                  'Could not open the prescription PDF',
                )
              }
            >
              <Download className="mr-1 h-4 w-4" aria-hidden /> Download PDF
            </Button>
          )}
        </div>
      </div>

      {detail.status === 'finalised' && (
        <div className="rounded-md border border-gray-200 bg-gray-50 px-4 py-2 text-sm text-gray-600">
          Finalised {fmtDate(detail.finalised_at)}. A finalised consultation cannot be edited — use
          Amend to record a correction as a new version.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Presentation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {text('chief_complaint', 'Chief complaint', 2, true)}
              {text('history', 'History (ocular, medical, family)', 4)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Findings</CardTitle>
              <CardDescription>
                Refraction per eye. Sphere/cylinder/add in dioptres, axis in degrees, monocular PD
                in mm.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-xs uppercase text-gray-500">
                      <th className="px-2 py-2 text-left">Eye</th>
                      {GRID.map((g) => (
                        <th key={g.label} className="px-2 py-2 text-center">
                          {g.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(['od', 'os'] as const).map((eye) => (
                      <tr key={eye} className="border-t">
                        <th scope="row" className="px-2 py-2 text-left font-medium">
                          {eye === 'od' ? 'Right (OD)' : 'Left (OS)'}
                        </th>
                        {GRID.map((g) => (
                          <td key={g.label} className="px-2 py-2 text-center">
                            {cell(
                              g[eye],
                              g.step,
                              g.min,
                              g.max,
                              `${g.label} ${eye === 'od' ? 'right' : 'left'} eye`,
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-xs uppercase text-gray-500">
                      <th className="px-2 py-2 text-left">Eye</th>
                      <th className="px-2 py-2 text-center">VA unaided</th>
                      <th className="px-2 py-2 text-center">VA aided</th>
                      <th className="px-2 py-2 text-center">IOP (mmHg)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['od', 'os'] as const).map((eye) => {
                      const side = eye === 'od' ? 'right' : 'left';
                      return (
                        <tr key={eye} className="border-t">
                          <th scope="row" className="px-2 py-2 text-left font-medium">
                            {eye === 'od' ? 'Right (OD)' : 'Left (OS)'}
                          </th>
                          <td className="px-2 py-2 text-center">
                            {smallText(`va_unaided_${eye}`, `VA unaided ${side} eye`)}
                          </td>
                          <td className="px-2 py-2 text-center">
                            {smallText(`va_aided_${eye}`, `VA aided ${side} eye`)}
                          </td>
                          <td className="px-2 py-2 text-center">
                            {editable ? (
                              <Input
                                type="number"
                                step="0.5"
                                min={0}
                                max={80}
                                aria-label={`IOP ${side} eye`}
                                value={form[`iop_${eye}`]}
                                onChange={set(`iop_${eye}`)}
                                className="h-8 text-center"
                              />
                            ) : (
                              form[`iop_${eye}`] || '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {text('findings', 'Other findings (anterior/posterior segment, etc.)', 4)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Assessment &amp; plan</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {text('diagnosis', 'Diagnosis', 2, true)}
              {text('recommendations', 'Recommendations (lens type, coatings, advice)', 3)}
              <div className="space-y-1">
                <Label htmlFor="follow_up_date">Follow-up date</Label>
                {editable ? (
                  <Input
                    id="follow_up_date"
                    type="date"
                    className="w-48"
                    value={form.follow_up_date}
                    onChange={set('follow_up_date')}
                  />
                ) : (
                  <p className="text-sm">{form.follow_up_date || '—'}</p>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          {detail.prescription && (
            <Card>
              <CardHeader>
                <CardTitle>Issued prescription</CardTitle>
                <CardDescription>{detail.prescription.prescription_number}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p>Signed {fmtDate(detail.prescription.signed_at)}</p>
                <p>by {detail.prescription.issued_by_name}</p>
                <p className="text-gray-500">
                  Reg. No. {detail.prescription.issued_by_registration || 'not recorded'}
                </p>
                <p>Valid until {detail.prescription.valid_until}</p>
                {detail.prescription.superseded_at && (
                  <p className="text-brand-red font-medium">Superseded by an amendment</p>
                )}
              </CardContent>
            </Card>
          )}

          {detail.consultation_type && (
            <Card>
              <CardHeader>
                <CardTitle>Consultation type</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p className="font-medium">{detail.consultation_type.name}</p>
                <p className="text-gray-500">
                  {detail.consultation_type.duration_minutes} min · KES{' '}
                  {Number(detail.consultation_type.fee_kes).toLocaleString('en-KE')}
                </p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Uploaded prescriptions</CardTitle>
              <CardDescription>Scans the patient uploaded. Opening one is logged.</CardDescription>
            </CardHeader>
            <CardContent>
              {(detail.uploads ?? []).length === 0 ? (
                <p className="text-sm text-gray-500">No uploads.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {(detail.uploads ?? []).map((u) => (
                    <li key={u.id} className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1">
                        <FileText className="text-brand-blue h-4 w-4" aria-hidden />
                        {fmtDate(u.created_at)}
                        <span className="text-xs capitalize text-gray-500">· {u.status}</span>
                      </span>
                      {u.has_file ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void openSignedFile(
                              () => api.clinic.patientScan(detail.customer_id, u.id),
                              'Could not open the scan',
                            )
                          }
                        >
                          View scan
                        </Button>
                      ) : (
                        <span className="text-xs text-gray-400">No file</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Versions</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-2 text-sm">
                {detail.versions.map((v) => (
                  <li key={v.id}>
                    <Link
                      href={`/clinic/consultations/${v.id}`}
                      className={`hover:underline ${v.id === detail.id ? 'text-brand-blue font-semibold' : ''}`}
                    >
                      v{v.version} ·{' '}
                      {v.status === 'draft'
                        ? 'draft'
                        : v.superseded_at
                          ? 'superseded'
                          : 'finalised'}
                    </Link>
                    <div className="text-xs text-gray-500">
                      {v.optometrist_name} · {fmtDate(v.finalised_at ?? v.created_at)}
                    </div>
                    {v.amendment_reason && (
                      <div className="text-xs italic text-gray-500">{v.amendment_reason}</div>
                    )}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          {detail.eye_record && (
            <Card>
              <CardHeader>
                <CardTitle>Patient intake</CardTitle>
                <CardDescription>Self-reported at booking — not a measurement.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p>
                  {detail.eye_record.full_name}
                  {detail.eye_record.age != null ? `, ${detail.eye_record.age}` : ''}
                  {detail.eye_record.gender ? `, ${detail.eye_record.gender}` : ''}
                </p>
                {detail.eye_record.conditions.length > 0 && (
                  <p>Conditions: {detail.eye_record.conditions.join(', ')}</p>
                )}
                {detail.eye_record.history_notes && (
                  <p className="whitespace-pre-wrap text-gray-600">
                    {detail.eye_record.history_notes}
                  </p>
                )}
                <p className="text-gray-600">
                  OD {fmtDiopter(detail.eye_record.sphere_od)} /{' '}
                  {fmtDiopter(detail.eye_record.cyl_od)} × {detail.eye_record.axis_od ?? '—'} · OS{' '}
                  {fmtDiopter(detail.eye_record.sphere_os)} / {fmtDiopter(detail.eye_record.cyl_os)}{' '}
                  × {detail.eye_record.axis_os ?? '—'}
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Dialog open={confirmFinalise} onOpenChange={setConfirmFinalise}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Finalise this consultation?</DialogTitle>
            <DialogDescription>
              Once finalised it is signed and can no longer be edited. Corrections are recorded as a
              new version with a reason.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmFinalise(false)}>
              Cancel
            </Button>
            <Button onClick={finalise} disabled={busy !== null}>
              {busy === 'finalise' ? 'Finalising…' : 'Finalise'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={amendOpen} onOpenChange={setAmendOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Amend consultation</DialogTitle>
            <DialogDescription>
              Opens version {detail.version + 1} as a draft, pre-filled from this one. This version
              stays on record and is marked superseded when the amendment is finalised.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label htmlFor="amend-reason">Reason for the amendment</Label>
            <Textarea
              id="amend-reason"
              rows={3}
              maxLength={500}
              value={amendReason}
              onChange={(e) => setAmendReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAmendOpen(false)}>
              Cancel
            </Button>
            <Button onClick={amend} disabled={amendReason.trim().length < 3 || busy !== null}>
              {busy === 'amend' ? 'Opening…' : 'Open amendment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={issueOpen} onOpenChange={setIssueOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue e-prescription</DialogTitle>
            <DialogDescription>
              Signs a prescription with this consultation&apos;s refraction in your name. The
              customer sees it in their account straight away.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="valid-until">Valid until (default: 24 months)</Label>
              <Input
                id="valid-until"
                type="date"
                className="w-48"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rx-notes">Lens advice on the prescription (optional)</Label>
              <Textarea
                id="rx-notes"
                rows={3}
                maxLength={1000}
                placeholder={detail.recommendations ?? ''}
                value={rxNotes}
                onChange={(e) => setRxNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIssueOpen(false)}>
              Cancel
            </Button>
            <Button onClick={issue} disabled={busy !== null}>
              {busy === 'issue' ? 'Issuing…' : 'Sign and issue'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
