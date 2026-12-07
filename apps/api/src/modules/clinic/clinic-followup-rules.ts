/**
 * Pure rules of the R5 clinic follow-ups (queue state, schedule/leave
 * validation, PDF data assembly, storage paths). No I/O, unit-testable.
 */
import { WEEKDAYS, isHhMm, minutesOf, type Weekday } from '../appointments/slot-schedule';
import type { PrescriptionPdfData } from './prescription-pdf';

// ─── Clinic queue ────────────────────────────────────────────────────────────

export const QUEUE_STATES = ['booked', 'checked_in', 'in_consultation', 'done'] as const;
export type QueueState = (typeof QUEUE_STATES)[number];

/**
 * Where a patient is in today's clinic. Derived, never stored, so it cannot
 * drift from the facts it summarises:
 *   done            — the visit is completed or its consultation is finalised;
 *   in_consultation — a consultation draft is open;
 *   checked_in      — reception checked them in;
 *   booked          — none of the above yet.
 */
export function queueState(appt: {
  status: string;
  checked_in_at: string | null | undefined;
  consultation: { status: string } | null | undefined;
}): QueueState {
  if (appt.status === 'completed' || appt.consultation?.status === 'finalised') return 'done';
  if (appt.consultation?.status === 'draft') return 'in_consultation';
  if (appt.checked_in_at) return 'checked_in';
  return 'booked';
}

/** Appointment statuses reception can check a patient in from. */
export const CHECK_IN_STATUSES = ['pending', 'confirmed', 'rescheduled'] as const;

// ─── Optometrist schedules & leave ───────────────────────────────────────────

export interface ScheduleWindowInput {
  weekday: string;
  start: string;
  end: string;
}

/**
 * Problems with a doctor's weekly pattern at one branch (empty = valid):
 * known weekday, HH:MM, start before end, no overlapping windows on a day.
 */
export function validateDoctorSchedule(windows: ScheduleWindowInput[]): string[] {
  const problems: string[] = [];
  if (windows.length > 28) problems.push('At most 28 working windows per optometrist and branch');
  const byDay = new Map<Weekday, [number, number][]>();
  for (const w of windows) {
    if (!(WEEKDAYS as readonly string[]).includes(w.weekday)) {
      problems.push(`Unknown weekday "${w.weekday}"`);
      continue;
    }
    if (!isHhMm(w.start) || !isHhMm(w.end) || minutesOf(w.start) >= minutesOf(w.end)) {
      problems.push(`${w.weekday}: each window must be HH:MM with start before end`);
      continue;
    }
    const day = w.weekday as Weekday;
    const list = byDay.get(day) ?? [];
    list.push([minutesOf(w.start), minutesOf(w.end)]);
    byDay.set(day, list);
  }
  for (const [day, list] of byDay) {
    const sorted = [...list].sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i][0] < sorted[i - 1][1]) {
        problems.push(`${day}: working windows overlap`);
        break;
      }
    }
  }
  return problems;
}

/** Problems with a leave range (empty = valid). Dates are YYYY-MM-DD. */
export function validateLeave(startDate: string, endDate: string): string[] {
  const problems: string[] = [];
  if (endDate < startDate) problems.push('Leave must end on or after its start date');
  const days = (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 864e5;
  if (days > 366) problems.push('Leave can cover at most one year per entry');
  return problems;
}

// ─── Prescription PDF ────────────────────────────────────────────────────────

/** The issued-prescription fields the PDF needs (a subset of the row). */
export interface IssuedForPdf {
  id: string;
  customer_id: string;
  prescription_number: string;
  sphere_od: number | null;
  sphere_os: number | null;
  cyl_od: number | null;
  cyl_os: number | null;
  axis_od: number | null;
  axis_os: number | null;
  add_od: number | null;
  add_os: number | null;
  pd_od: number | null;
  pd_os: number | null;
  pd: number | null;
  va_od: string | null;
  va_os: string | null;
  recommendations: string | null;
  issued_by_name: string;
  issued_by_registration?: string | null;
  signed_at: string;
  valid_until: string;
  superseded_at: string | null;
  pdf_path: string | null;
  branch?: { name: string; address: string | null; phone: string | null } | null;
}

export function pdfDataFor(
  rx: IssuedForPdf,
  patientName: string | null,
  registrationFallback: string | null = null,
): PrescriptionPdfData {
  return {
    prescriptionNumber: rx.prescription_number,
    patientName,
    branchName: rx.branch?.name ?? null,
    branchAddress: rx.branch?.address ?? null,
    branchPhone: rx.branch?.phone ?? null,
    signedAt: rx.signed_at,
    validUntil: rx.valid_until,
    optometristName: rx.issued_by_name,
    registrationNumber: rx.issued_by_registration ?? registrationFallback,
    superseded: Boolean(rx.superseded_at),
    od: {
      sphere: rx.sphere_od,
      cyl: rx.cyl_od,
      axis: rx.axis_od,
      add: rx.add_od,
      pd: rx.pd_od,
      va: rx.va_od,
    },
    os: {
      sphere: rx.sphere_os,
      cyl: rx.cyl_os,
      axis: rx.axis_os,
      add: rx.add_os,
      pd: rx.pd_os,
      va: rx.va_os,
    },
    pd: rx.pd,
    recommendations: rx.recommendations,
  };
}

/**
 * Storage key of a prescription's PDF in the private `prescriptions` bucket.
 * Under the customer's folder (like uploads), so account deletion's file
 * sweep finds it. A superseded prescription gets its own key, so the stored
 * PDF always matches the row's current state.
 */
export function pdfPathFor(
  rx: Pick<IssuedForPdf, 'customer_id' | 'prescription_number' | 'superseded_at'>,
): string {
  const safe = rx.prescription_number.replace(/[^A-Za-z0-9-]/g, '');
  return `${rx.customer_id}/issued/${safe}${rx.superseded_at ? '-superseded' : ''}.pdf`;
}

/** Whether the stored PDF (if any) is missing or out of date. */
export function pdfNeedsRender(
  rx: Pick<IssuedForPdf, 'customer_id' | 'prescription_number' | 'superseded_at' | 'pdf_path'>,
): boolean {
  return rx.pdf_path !== pdfPathFor(rx);
}

/** Download file name offered to the browser. */
export function pdfFileName(rx: Pick<IssuedForPdf, 'prescription_number'>): string {
  return `Optex-${rx.prescription_number.replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
}
