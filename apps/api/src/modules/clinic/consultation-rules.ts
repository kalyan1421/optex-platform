/**
 * Pure rules of the consultation lifecycle (CR-01 R5), kept free of I/O so the
 * state machine is unit-testable without a database:
 *
 *   draft ──save──▶ draft ──finalise──▶ finalised (immutable)
 *                                          │
 *                                        amend(reason)
 *                                          ▼
 *                         new row, version n+1, draft ──finalise──▶ finalised
 *                         (the old version is stamped superseded)
 *
 * The database enforces the same invariants independently (0065 trigger,
 * partial unique indexes, `finalise_consultation`), so these functions are the
 * friendly 4xx in front of a hard stop, not the only line of defence.
 */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';

export const CONSULTATION_STATUSES = ['draft', 'finalised'] as const;
export type ConsultationStatus = (typeof CONSULTATION_STATUSES)[number];

/** Clinical fields a draft may carry. Every one is nullable until finalise. */
export const CONSULTATION_CLINICAL_FIELDS = [
  'chief_complaint',
  'history',
  'va_unaided_od',
  'va_unaided_os',
  'va_aided_od',
  'va_aided_os',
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
  'findings',
  'diagnosis',
  'recommendations',
  'follow_up_date',
] as const;
export type ConsultationClinicalField = (typeof CONSULTATION_CLINICAL_FIELDS)[number];

export type ConsultationClinical = {
  [K in ConsultationClinicalField]: K extends
    | 'iop_od'
    | 'iop_os'
    | 'sphere_od'
    | 'sphere_os'
    | 'cyl_od'
    | 'cyl_os'
    | 'axis_od'
    | 'axis_os'
    | 'add_od'
    | 'add_os'
    | 'pd_od'
    | 'pd_os'
    ? number | null
    : string | null;
};

/** A `consultations` row (0065). */
export interface ConsultationRow extends ConsultationClinical {
  id: string;
  appointment_id: string;
  customer_id: string;
  branch_id: string;
  optometrist_id: string;
  optometrist_name: string;
  eye_record_id: string | null;
  /** Consultation type copied from the appointment (0082); absent before it. */
  consultation_type_id?: string | null;
  version: number;
  supersedes_id: string | null;
  amendment_reason: string | null;
  superseded_at: string | null;
  superseded_by: string | null;
  status: ConsultationStatus;
  finalised_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Throws unless `row` is a draft the caller may edit. */
export function assertEditableDraft(row: ConsultationRow, user: AuthUser): void {
  if (row.status !== 'draft') {
    throw new ConflictException({
      code: 'CONSULTATION_FINALISED',
      message: 'This consultation is finalised and cannot be changed. Amend it instead.',
    });
  }
  // A draft belongs to the clinician writing it. Super Admin may step in (an
  // optometrist off sick with a half-written record) — that edit is audited.
  if (row.optometrist_id !== user.id && user.role !== 'super_admin') {
    throw new ForbiddenException({
      code: 'NOT_CONSULTATION_AUTHOR',
      message: 'Only the optometrist who started this consultation can edit it.',
    });
  }
}

/** The fields a finalised consultation must have. Returns the missing ones. */
export function missingForFinalise(row: ConsultationClinical): ConsultationClinicalField[] {
  const required: ConsultationClinicalField[] = ['chief_complaint', 'diagnosis'];
  return required.filter((f) => {
    const v = row[f];
    return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
  });
}

/** Throws unless `row` can be finalised now. */
export function assertFinalisable(row: ConsultationRow, user: AuthUser): void {
  assertEditableDraft(row, user);
  const missing = missingForFinalise(row);
  if (missing.length > 0) {
    throw new BadRequestException({
      code: 'CONSULTATION_INCOMPLETE',
      message: `Fill in ${missing.map((f) => f.replace(/_/g, ' ')).join(' and ')} before finalising.`,
      missing,
    });
  }
}

/** Throws unless `row` is the current finalised version (the only one amendable). */
export function assertAmendable(row: ConsultationRow): void {
  if (row.status !== 'finalised') {
    throw new ConflictException({
      code: 'CONSULTATION_NOT_FINALISED',
      message: 'Only a finalised consultation can be amended — edit the draft directly.',
    });
  }
  if (row.superseded_at) {
    throw new ConflictException({
      code: 'CONSULTATION_SUPERSEDED',
      message: 'This version has already been superseded by a later amendment.',
    });
  }
}

/**
 * The insert payload for an amendment: the previous version's clinical content
 * carried forward as the starting point, a new version number, and a link back.
 */
export function buildAmendment(
  previous: ConsultationRow,
  author: { id: string; name: string },
  reason: string,
): Record<string, unknown> {
  const clinical: Record<string, unknown> = {};
  for (const f of CONSULTATION_CLINICAL_FIELDS) clinical[f] = previous[f];
  return {
    ...clinical,
    appointment_id: previous.appointment_id,
    customer_id: previous.customer_id,
    branch_id: previous.branch_id,
    eye_record_id: previous.eye_record_id,
    ...(previous.consultation_type_id
      ? { consultation_type_id: previous.consultation_type_id }
      : {}),
    optometrist_id: author.id,
    optometrist_name: author.name,
    version: previous.version + 1,
    supersedes_id: previous.id,
    amendment_reason: reason.trim(),
    status: 'draft',
  };
}

/** Patch for a draft save: only clinical fields, only those actually sent. */
export function draftPatch(input: Partial<ConsultationClinical>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const f of CONSULTATION_CLINICAL_FIELDS) {
    const v = (input as Record<string, unknown>)[f];
    if (v !== undefined) patch[f] = typeof v === 'string' && v.trim() === '' ? null : v;
  }
  return patch;
}

/** Whether the refraction has anything a lens can be made from. */
export function hasRefraction(row: ConsultationClinical): boolean {
  return row.sphere_od !== null || row.sphere_os !== null;
}

/** Default validity of an issued spectacle prescription. */
export const DEFAULT_VALIDITY_MONTHS = 24;

/** `YYYY-MM-DD`, `months` after `from` (UTC). */
export function validUntilDate(from: Date, months = DEFAULT_VALIDITY_MONTHS): string {
  const d = new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months, from.getUTCDate()),
  );
  return d.toISOString().slice(0, 10);
}

/** Throws unless a prescription may be issued from `row`. */
export function assertIssuable(row: ConsultationRow, alreadyIssued: boolean): void {
  if (row.status !== 'finalised') {
    throw new ConflictException({
      code: 'CONSULTATION_NOT_FINALISED',
      message: 'Finalise the consultation before issuing a prescription.',
    });
  }
  if (row.superseded_at) {
    throw new ConflictException({
      code: 'CONSULTATION_SUPERSEDED',
      message: 'This version was amended — issue the prescription from the latest version.',
    });
  }
  if (alreadyIssued) {
    throw new ConflictException({
      code: 'PRESCRIPTION_EXISTS',
      message: 'A prescription has already been issued for this consultation.',
    });
  }
  if (!hasRefraction(row)) {
    throw new BadRequestException({
      code: 'NO_REFRACTION',
      message: 'Record a refraction (at least one sphere value) before issuing a prescription.',
    });
  }
}

/** The `prescriptions` insert for an issued e-prescription (0066). */
export function buildIssuedPrescription(
  row: ConsultationRow,
  issuer: { id: string; name: string; registration?: string | null },
  opts: { number: string; signedAt: Date; validUntil: string; recommendations?: string | null },
): Record<string, unknown> {
  return {
    customer_id: row.customer_id,
    source: 'consultation',
    consultation_id: row.id,
    branch_id: row.branch_id,
    status: 'processed',
    processed_at: opts.signedAt.toISOString(),
    sphere_od: row.sphere_od,
    sphere_os: row.sphere_os,
    cyl_od: row.cyl_od,
    cyl_os: row.cyl_os,
    axis_od: row.axis_od,
    axis_os: row.axis_os,
    add_od: row.add_od,
    add_os: row.add_os,
    pd_od: row.pd_od,
    pd_os: row.pd_os,
    // Single `pd` (uploads' column) is the binocular sum when both eyes exist,
    // so a consumer that only knows the old column still gets a usable value.
    pd: row.pd_od !== null && row.pd_os !== null ? Number(row.pd_od) + Number(row.pd_os) : null,
    va_od: row.va_aided_od ?? row.va_unaided_od,
    va_os: row.va_aided_os ?? row.va_unaided_os,
    recommendations: opts.recommendations ?? row.recommendations,
    prescription_number: opts.number,
    issued_by: issuer.id,
    issued_by_name: issuer.name,
    // 0082: snapshot of the optometrist's registration number at signing.
    ...(issuer.registration ? { issued_by_registration: issuer.registration } : {}),
    signed_at: opts.signedAt.toISOString(),
    valid_until: opts.validUntil,
  };
}

/** `RX-YYMMDD-XXXXXX`: human-quotable, date-ordered, collision-resistant. */
export function prescriptionNumber(now: Date, random: () => number = Math.random): string {
  const ymd = now.toISOString().slice(2, 10).replace(/-/g, '');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += alphabet[Math.floor(random() * alphabet.length)];
  return `RX-${ymd}-${suffix}`;
}

/** Maps the SQL errors `finalise_consultation` raises to stable API errors. */
export function finaliseRpcError(message: string | undefined): Error | null {
  if (!message) return null;
  if (message.includes('consultation_not_found')) {
    return new NotFoundException('Consultation not found');
  }
  if (message.includes('consultation_finalised')) {
    return new ConflictException({
      code: 'CONSULTATION_FINALISED',
      message: 'This consultation is already finalised.',
    });
  }
  if (message.includes('consultation_predecessor_invalid')) {
    return new ConflictException({
      code: 'CONSULTATION_SUPERSEDED',
      message: 'The version this amendment replaces has already been superseded.',
    });
  }
  return null;
}

/**
 * Branch scope for the clinic. A branch-scoped caller (an optometrist) works
 * only at their branch; an unscoped Super Admin sees every branch. An
 * optometrist account with no branch assigned sees nothing rather than
 * everything — failing closed.
 */
export function clinicBranchScope(user: AuthUser): string | null {
  if (user.branchId) return user.branchId;
  if (user.role === 'super_admin') return null;
  throw new ForbiddenException({
    code: 'NO_BRANCH',
    message: 'Your account is not assigned to a branch. Ask a Super Admin to assign one.',
  });
}

/** 404 (not 403) for an out-of-branch row — never confirm it exists. */
export function assertInClinicBranch(
  row: { branch_id: string | null },
  user: AuthUser,
  what = 'Consultation',
): void {
  const scope = clinicBranchScope(user);
  if (scope && row.branch_id !== scope) throw new NotFoundException(`${what} not found`);
}

const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Today's date in Nairobi (fixed +03:00, no DST), `YYYY-MM-DD`. */
export function nairobiToday(now: Date): string {
  return new Date(now.getTime() + NAIROBI_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * The UTC [from, to) window for a schedule scope: one Nairobi day for
 * `today`/`date`, or today plus the next 13 days for `upcoming`.
 */
export function scheduleWindow(
  scope: 'today' | 'upcoming' | 'date',
  date: string | undefined,
  now: Date,
): { from: string; to: string } {
  const day = scope === 'date' && date ? date : nairobiToday(now);
  const start = new Date(`${day}T00:00:00+03:00`);
  const days = scope === 'upcoming' ? 14 : 1;
  const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
  return { from: start.toISOString(), to: end.toISOString() };
}
