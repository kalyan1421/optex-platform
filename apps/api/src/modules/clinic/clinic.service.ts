import {
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '../../auth/auth-user';
import { toHttpException } from '../../common/supabase-error';
import { SupabaseService } from '../../supabase/supabase.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import {
  assertAmendable,
  assertEditableDraft,
  assertFinalisable,
  assertInClinicBranch,
  assertIssuable,
  buildAmendment,
  buildIssuedPrescription,
  clinicBranchScope,
  draftPatch,
  finaliseRpcError,
  prescriptionNumber,
  scheduleWindow,
  validUntilDate,
  type ConsultationRow,
} from './consultation-rules';
import {
  CHECK_IN_STATUSES,
  pdfDataFor,
  pdfFileName,
  pdfNeedsRender,
  pdfPathFor,
  queueState,
  type QueueState,
} from './clinic-followup-rules';
import { buildPrescriptionPdf } from './prescription-pdf';
import type {
  AmendConsultationDto,
  ClinicScheduleQueryDto,
  IssuePrescriptionDto,
  SaveConsultationDto,
} from './dto/clinic.dto';

const CONSULTATION_COLUMNS = `
  id, appointment_id, customer_id, branch_id, optometrist_id, optometrist_name, eye_record_id,
  version, supersedes_id, amendment_reason, superseded_at, superseded_by,
  chief_complaint, history,
  va_unaided_od, va_unaided_os, va_aided_od, va_aided_os, iop_od, iop_os,
  sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, add_od, add_os, pd_od, pd_os,
  findings, diagnosis, recommendations, follow_up_date,
  status, finalised_at, created_at, updated_at, consultation_type_id
`;

/** Private bucket of prescription files (uploads, and issued PDFs since 0082). */
const PRESCRIPTIONS_BUCKET = 'prescriptions';
/** Seconds a signed download URL stays valid. */
const SIGNED_URL_TTL = 60;

/** Columns of an ISSUED prescription (0066) — never `file_url`. */
export const ISSUED_PRESCRIPTION_COLUMNS = `
  id, customer_id, consultation_id, branch_id, prescription_number,
  sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, add_od, add_os, pd_od, pd_os, pd,
  va_od, va_os, recommendations,
  issued_by, issued_by_name, issued_by_registration, signed_at, valid_until, superseded_at,
  pdf_path, created_at
`;

export interface IssuedPrescriptionRow {
  id: string;
  customer_id: string;
  consultation_id: string;
  branch_id: string | null;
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
  issued_by: string;
  issued_by_name: string;
  /** Registration number of the issuing optometrist at signing (0082). */
  issued_by_registration?: string | null;
  signed_at: string;
  valid_until: string;
  superseded_at: string | null;
  pdf_path: string | null;
  created_at: string;
  branch?: { name: string; address: string | null; phone: string | null } | null;
}

type RawEmbed<T> = T | T[] | null | undefined;
function one<T>(v: RawEmbed<T>): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

const OPEN_APPOINTMENT_STATUSES = ['pending', 'confirmed', 'rescheduled'];

/**
 * The optometrist's clinic (CR-01 R5): day schedule, consultations (draft →
 * finalised, amendments as new versions), e-prescription issue, and patient
 * history. Health data throughout: every write and every history read is
 * audit-logged, and every staff read is branch-scoped from the caller's JWT
 * (404, never 403, outside the branch). Customers only ever see the issued
 * prescription, through `listIssuedForCustomer`/`getIssuedForCustomer`.
 */
@Injectable()
export class ClinicService {
  private readonly logger = new Logger(ClinicService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly auditLog: AuditLogService,
  ) {}

  private get db() {
    return this.supabase.client;
  }

  // ── Schedule ──────────────────────────────────────────────────────────────

  async schedule(user: AuthUser, query: ClinicScheduleQueryDto) {
    const branchId = clinicBranchScope(user);
    const { from, to } = scheduleWindow(query.scope ?? 'today', query.date, new Date());

    let q = this.db
      .from('appointments')
      .select(
        'id, customer_id, branch_id, type, scheduled_at, status, contact_name, contact_phone, notes, checked_in_at, optometrist_id, consultation_type_id, consultation_type:consultation_types(id, name, duration_minutes), customer:customers(full_name, phone), branch:branches(name)',
      )
      .gte('scheduled_at', from)
      .lt('scheduled_at', to)
      .neq('status', 'cancelled')
      .order('scheduled_at', { ascending: true })
      .limit(300);
    if (branchId) q = q.eq('branch_id', branchId);

    const { data, error } = await q.returns<Record<string, unknown>[]>();
    if (error) throw toHttpException(error);
    const appts = data ?? [];
    const ids = appts.map((a) => a.id as string);

    const byAppt = new Map<string, Record<string, unknown>>();
    if (ids.length) {
      const { data: cons, error: cErr } = await this.db
        .from('consultations')
        .select('id, appointment_id, status, version, superseded_at, optometrist_name')
        .in('appointment_id', ids)
        .order('version', { ascending: false })
        .returns<Record<string, unknown>[]>();
      if (cErr) throw toHttpException(cErr);
      // Newest version per appointment (a draft amendment outranks its predecessor).
      for (const c of cons ?? []) {
        const key = c.appointment_id as string;
        if (!byAppt.has(key)) byAppt.set(key, c);
      }
    }

    return appts.map((a) => {
      const consultation = byAppt.get(a.id as string) ?? null;
      return {
        id: a.id as string,
        customer_id: (a.customer_id as string | null) ?? null,
        branch_id: a.branch_id as string,
        type: a.type as string,
        scheduled_at: a.scheduled_at as string,
        status: a.status as string,
        contact_name: (a.contact_name as string | null) ?? null,
        contact_phone: (a.contact_phone as string | null) ?? null,
        notes: (a.notes as string | null) ?? null,
        customer: one(a.customer as RawEmbed<{ full_name: string | null; phone: string | null }>),
        branch: one(a.branch as RawEmbed<{ name: string }>),
        consultation,
        checked_in_at: (a.checked_in_at as string | null) ?? null,
        optometrist_id: (a.optometrist_id as string | null) ?? null,
        consultation_type: one(
          a.consultation_type as RawEmbed<{ id: string; name: string; duration_minutes: number }>,
        ),
        queue_state: queueState({
          status: a.status as string,
          checked_in_at: a.checked_in_at as string | null,
          consultation: consultation as { status: string } | null,
        }) as QueueState,
      };
    });
  }

  /**
   * Today's clinic queue (Nairobi day): every non-cancelled, non-no-show
   * appointment with its derived queue state.
   */
  async queue(user: AuthUser) {
    const rows = await this.schedule(user, { scope: 'today' });
    return rows.filter((r) => r.status !== 'no_show');
  }

  /**
   * Reception checks a patient in (`appointments.write`). Branch-scoped from
   * the JWT like the admin appointments list; idempotent — a second check-in
   * keeps the first time.
   */
  async checkIn(appointmentId: string, user: AuthUser) {
    const { data: appt, error } = await this.db
      .from('appointments')
      .select('id, branch_id, status, checked_in_at')
      .eq('id', appointmentId)
      .maybeSingle<{
        id: string;
        branch_id: string;
        status: string;
        checked_in_at: string | null;
      }>();
    if (error) throw toHttpException(error);
    if (!appt || (user.branchId && appt.branch_id !== user.branchId)) {
      throw new NotFoundException('Appointment not found');
    }
    if (appt.checked_in_at) return { id: appt.id, checked_in_at: appt.checked_in_at };
    if (!(CHECK_IN_STATUSES as readonly string[]).includes(appt.status)) {
      throw new ConflictException({
        code: 'NOT_CHECKABLE',
        message: `A ${appt.status.replace('_', ' ')} appointment cannot be checked in.`,
      });
    }
    const now = new Date().toISOString();
    const { data, error: upErr } = await this.db
      .from('appointments')
      .update({ checked_in_at: now })
      .eq('id', appointmentId)
      .is('checked_in_at', null)
      .select('id, checked_in_at')
      .maybeSingle<{ id: string; checked_in_at: string }>();
    if (upErr) throw toHttpException(upErr);
    await this.auditLog.record({
      actor: user,
      action: 'appointments.check_in',
      resourceType: 'appointments',
      resourceId: appointmentId,
    });
    return data ?? { id: appointmentId, checked_in_at: now };
  }

  // ── Consultations ─────────────────────────────────────────────────────────

  async get(id: string, user: AuthUser) {
    const row = await this.load(id);
    assertInClinicBranch(row, user);

    const [versions, prescription, appointment, patient, eyeRecord, uploads, ctype] =
      await Promise.all([
        this.db
          .from('consultations')
          .select(
            'id, version, status, finalised_at, superseded_at, amendment_reason, optometrist_name, created_at',
          )
          .eq('appointment_id', row.appointment_id)
          .order('version', { ascending: true }),
        this.db
          .from('prescriptions')
          .select(ISSUED_PRESCRIPTION_COLUMNS)
          .eq('consultation_id', row.id)
          .maybeSingle<IssuedPrescriptionRow>(),
        this.db
          .from('appointments')
          .select('id, type, scheduled_at, status, notes, branch:branches(name, address, phone)')
          .eq('id', row.appointment_id)
          .maybeSingle<Record<string, unknown>>(),
        this.db
          .from('customers')
          .select('id, full_name, phone, email')
          .eq('id', row.customer_id)
          .maybeSingle<Record<string, unknown>>(),
        row.eye_record_id
          ? this.db
              .from('eye_records')
              .select(
                'id, full_name, age, gender, conditions, history_notes, sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, add_od, add_os, pd_od, pd_os, created_at',
              )
              .eq('id', row.eye_record_id)
              .maybeSingle<Record<string, unknown>>()
          : Promise.resolve({ data: null, error: null }),
        this.db
          .from('prescriptions')
          .select(
            'id, status, file_url, sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, pd, created_at',
          )
          .eq('customer_id', row.customer_id)
          .eq('source', 'upload')
          .order('created_at', { ascending: false })
          .limit(50)
          .returns<Record<string, unknown>[]>(),
        row.consultation_type_id
          ? this.db
              .from('consultation_types')
              .select('id, name, duration_minutes, fee_kes')
              .eq('id', row.consultation_type_id)
              .maybeSingle<Record<string, unknown>>()
          : Promise.resolve({ data: null, error: null }),
      ]);
    for (const r of [versions, prescription, appointment, patient, eyeRecord, uploads, ctype]) {
      if (r.error) throw toHttpException(r.error);
    }

    const appt = appointment.data;
    return {
      ...row,
      versions: versions.data ?? [],
      prescription: prescription.data ?? null,
      appointment: appt
        ? { ...appt, branch: one(appt.branch as RawEmbed<Record<string, unknown>>) }
        : null,
      patient: patient.data ?? null,
      eye_record: eyeRecord.data ?? null,
      // The patient's own uploaded scans: metadata + `has_file`, never the
      // storage path. Staff open one through `patientScanUrl` (audited).
      uploads: (uploads.data ?? []).map(withoutPath),
      consultation_type: ctype.data ?? null,
    };
  }

  /**
   * Starts the consultation for an appointment — or returns the latest
   * existing version, so a double click or a second optometrist opening the
   * same visit lands on the same record instead of a conflict.
   */
  async start(appointmentId: string, user: AuthUser): Promise<ConsultationRow> {
    const { data: appt, error } = await this.db
      .from('appointments')
      .select('id, customer_id, branch_id, status, consultation_type_id')
      .eq('id', appointmentId)
      .maybeSingle<{
        id: string;
        customer_id: string | null;
        branch_id: string;
        status: string;
        consultation_type_id?: string | null;
      }>();
    if (error) throw toHttpException(error);
    if (!appt) throw new NotFoundException('Appointment not found');
    assertInClinicBranch(appt, user, 'Appointment');

    const existing = await this.latestForAppointment(appointmentId);
    if (existing) return existing;

    if (!appt.customer_id) {
      throw new ConflictException({
        code: 'NO_CUSTOMER',
        message:
          'This appointment has no customer account, so no clinical record can be kept for it.',
      });
    }
    if (appt.status === 'cancelled') {
      throw new ConflictException({
        code: 'APPOINTMENT_CANCELLED',
        message: 'This appointment was cancelled.',
      });
    }

    // The intake the patient submitted with the booking (0037), if any, seeds
    // the history so the optometrist is not retyping it.
    const { data: intake } = await this.db
      .from('eye_records')
      .select('id, conditions, history_notes')
      .eq('appointment_id', appointmentId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string; conditions: string[] | null; history_notes: string | null }>();
    const history = intake
      ? [
          intake.conditions?.length ? `Reported conditions: ${intake.conditions.join(', ')}` : '',
          intake.history_notes ?? '',
        ]
          .filter(Boolean)
          .join('\n') || null
      : null;

    const author = await this.authorFor(user);
    const { data: created, error: insErr } = await this.db
      .from('consultations')
      .insert({
        appointment_id: appt.id,
        customer_id: appt.customer_id,
        branch_id: appt.branch_id,
        optometrist_id: author.id,
        optometrist_name: author.name,
        eye_record_id: intake?.id ?? null,
        history,
        // 0082: the consultation records the type the patient booked.
        ...(appt.consultation_type_id ? { consultation_type_id: appt.consultation_type_id } : {}),
      })
      .select(CONSULTATION_COLUMNS)
      .single<ConsultationRow>();

    if (insErr) {
      // Lost a race with a concurrent start: the unique draft index fired.
      if (insErr.code === '23505') {
        const raced = await this.latestForAppointment(appointmentId);
        if (raced) return raced;
      }
      throw toHttpException(insErr);
    }

    await this.auditLog.record({
      actor: user,
      action: 'consultation.start',
      resourceType: 'consultations',
      resourceId: created.id,
      metadata: { appointmentId, customerId: created.customer_id },
    });
    return created;
  }

  async save(id: string, dto: SaveConsultationDto, user: AuthUser): Promise<ConsultationRow> {
    const row = await this.load(id);
    assertInClinicBranch(row, user);
    assertEditableDraft(row, user);

    const patch = draftPatch(dto);
    if (Object.keys(patch).length === 0) return row;

    const { data, error } = await this.db
      .from('consultations')
      .update(patch)
      .eq('id', id)
      .eq('status', 'draft') // a finalise that landed in between wins
      .select(CONSULTATION_COLUMNS)
      .maybeSingle<ConsultationRow>();
    if (error) throw toHttpException(error);
    if (!data) {
      throw new ConflictException({
        code: 'CONSULTATION_FINALISED',
        message: 'This consultation was finalised while you were editing it.',
      });
    }

    // Field NAMES only: the audit log is for who-changed-what, and copying
    // clinical values into it would spread health data to a second table.
    await this.auditLog.record({
      actor: user,
      action: 'consultation.save',
      resourceType: 'consultations',
      resourceId: id,
      metadata: { fields: Object.keys(patch), version: row.version },
    });
    return data;
  }

  async finalise(id: string, user: AuthUser): Promise<ConsultationRow> {
    const row = await this.load(id);
    assertInClinicBranch(row, user);
    assertFinalisable(row, user);

    const { data, error } = await this.db.rpc('finalise_consultation', { p_id: id });
    if (error) {
      const mapped = finaliseRpcError(error.message);
      if (mapped) throw mapped;
      throw toHttpException(error);
    }
    const finalised = (Array.isArray(data) ? data[0] : data) as ConsultationRow | undefined;
    if (!finalised) throw new InternalServerErrorException('Failed to finalise consultation');

    // First sign-off closes the visit. An amendment does not touch it again.
    if (row.version === 1) {
      const { error: apptErr } = await this.db
        .from('appointments')
        .update({ status: 'completed' })
        .eq('id', row.appointment_id)
        .in('status', OPEN_APPOINTMENT_STATUSES);
      if (apptErr) {
        this.logger.warn(
          `Consultation ${id} finalised but appointment not completed: ${apptErr.message}`,
        );
      }
    }

    await this.auditLog.record({
      actor: user,
      action: 'consultation.finalise',
      resourceType: 'consultations',
      resourceId: id,
      before: { status: 'draft' },
      after: { status: 'finalised', version: finalised.version },
      metadata: row.supersedes_id ? { supersedes: row.supersedes_id } : undefined,
    });
    return finalised;
  }

  async amend(id: string, dto: AmendConsultationDto, user: AuthUser): Promise<ConsultationRow> {
    const row = await this.load(id);
    assertInClinicBranch(row, user);
    assertAmendable(row);

    const author = await this.authorFor(user);
    const { data, error } = await this.db
      .from('consultations')
      .insert(buildAmendment(row, author, dto.reason))
      .select(CONSULTATION_COLUMNS)
      .single<ConsultationRow>();
    if (error) {
      if (error.code === '23505') {
        throw new ConflictException({
          code: 'AMENDMENT_IN_PROGRESS',
          message: 'An amendment of this consultation is already open — finish that draft first.',
        });
      }
      throw toHttpException(error);
    }

    await this.auditLog.record({
      actor: user,
      action: 'consultation.amend',
      resourceType: 'consultations',
      resourceId: data.id,
      metadata: { supersedes: row.id, version: data.version, reason: data.amendment_reason },
    });
    return data;
  }

  async issuePrescription(
    id: string,
    dto: IssuePrescriptionDto,
    user: AuthUser,
  ): Promise<IssuedPrescriptionRow> {
    const row = await this.load(id);
    assertInClinicBranch(row, user);

    const { data: existing, error: exErr } = await this.db
      .from('prescriptions')
      .select('id')
      .eq('consultation_id', id)
      .maybeSingle<{ id: string }>();
    if (exErr) throw toHttpException(exErr);
    assertIssuable(row, Boolean(existing));

    const issuer = await this.authorFor(user);
    const now = new Date();
    const validUntil = dto.validUntil ?? validUntilDate(now);
    if (validUntil <= now.toISOString().slice(0, 10)) {
      throw new ConflictException({
        code: 'INVALID_VALIDITY',
        message: 'A prescription must be valid until a future date.',
      });
    }

    // One retry covers the (astronomically unlikely) number collision.
    for (let attempt = 0; attempt < 2; attempt++) {
      const insert = buildIssuedPrescription(row, issuer, {
        number: prescriptionNumber(now),
        signedAt: now,
        validUntil,
        recommendations: dto.recommendations ?? null,
      });
      const { data, error } = await this.db
        .from('prescriptions')
        .insert(insert)
        .select(ISSUED_PRESCRIPTION_COLUMNS)
        .single<IssuedPrescriptionRow>();
      if (!error && data) {
        // Render and store the PDF now so the first download is instant. Best
        // effort: a storage hiccup must not undo a signed prescription — the
        // download endpoints render it on demand if it is missing.
        try {
          await this.ensurePdf(data);
        } catch (e) {
          this.logger.warn(
            `PDF for ${data.prescription_number} not stored: ${(e as Error).message}`,
          );
        }
        await this.auditLog.record({
          actor: user,
          action: 'prescription.issue',
          resourceType: 'prescriptions',
          resourceId: data.id,
          metadata: {
            consultationId: id,
            prescriptionNumber: data.prescription_number,
            validUntil,
          },
        });
        return data;
      }
      if (error?.code === '23505' && error.message.includes('consultation')) {
        throw new ConflictException({
          code: 'PRESCRIPTION_EXISTS',
          message: 'A prescription has already been issued for this consultation.',
        });
      }
      if (error?.code !== '23505') throw toHttpException(error!);
    }
    throw new InternalServerErrorException('Failed to issue prescription');
  }

  // ── Patient history ───────────────────────────────────────────────────────

  /**
   * A patient's clinical timeline: consultations (every branch — clinical
   * continuity matters more than branch walls once the patient is yours),
   * prescriptions (issued and uploaded; metadata only, no file links) and
   * intake records. A branch-scoped optometrist can open it only for a
   * patient who has booked at their branch. The read itself is audited:
   * who looked at a patient's history is the DPA-relevant fact.
   */
  async patientHistory(customerId: string, user: AuthUser) {
    await this.assertPatientInBranch(customerId, user);

    const [patient, consultations, prescriptions, eyeRecords] = await Promise.all([
      this.db
        .from('customers')
        .select('id, full_name, phone, email, created_at')
        .eq('id', customerId)
        .maybeSingle<Record<string, unknown>>(),
      this.db
        .from('consultations')
        .select(
          'id, appointment_id, version, status, superseded_at, amendment_reason, optometrist_name, chief_complaint, diagnosis, recommendations, follow_up_date, sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, add_od, add_os, finalised_at, created_at, branch:branches(name)',
        )
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false })
        .limit(200)
        .returns<Record<string, unknown>[]>(),
      this.db
        .from('prescriptions')
        .select(
          'id, source, consultation_id, prescription_number, status, file_url, sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, add_od, add_os, pd, pd_od, pd_os, issued_by_name, issued_by_registration, signed_at, valid_until, superseded_at, created_at',
        )
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false })
        .limit(200)
        .returns<Record<string, unknown>[]>(),
      this.db
        .from('eye_records')
        .select(
          'id, appointment_id, conditions, history_notes, sphere_od, sphere_os, cyl_od, cyl_os, axis_od, axis_os, status, created_at',
        )
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false })
        .limit(200),
    ]);
    for (const r of [patient, consultations, prescriptions, eyeRecords]) {
      if (r.error) throw toHttpException(r.error);
    }
    if (!patient.data) throw new NotFoundException('Patient not found');

    await this.auditLog.record({
      actor: user,
      action: 'clinic.patient_history_view',
      resourceType: 'customers',
      resourceId: customerId,
    });

    return {
      patient: patient.data,
      consultations: (consultations.data ?? []).map((c) => ({
        ...c,
        branch: one(c.branch as RawEmbed<{ name: string }>),
      })),
      prescriptions: (prescriptions.data ?? []).map(withoutPath),
      eye_records: eyeRecords.data ?? [],
    };
  }

  /**
   * A 60 s signed URL for one of a patient's UPLOADED prescription scans,
   * for the clinic's consultation and history views. Same reach as the
   * history itself (a branch-scoped optometrist only for a patient who booked
   * at their branch; 404 otherwise) plus the upload's ownership: it must be
   * this patient's file. Every access is audit-logged — who looked at whose
   * scan is the DPA-relevant fact.
   */
  async patientScanUrl(
    customerId: string,
    prescriptionId: string,
    user: AuthUser,
  ): Promise<{ url: string; expiresIn: number }> {
    await this.assertPatientInBranch(customerId, user);
    const { data, error } = await this.db
      .from('prescriptions')
      .select('id, customer_id, source, file_url')
      .eq('id', prescriptionId)
      .maybeSingle<{
        id: string;
        customer_id: string | null;
        source: string;
        file_url: string | null;
      }>();
    if (error) throw toHttpException(error);
    if (!data || data.customer_id !== customerId || data.source !== 'upload' || !data.file_url) {
      throw new NotFoundException('Prescription scan not found');
    }
    const url = await this.signedUrl(data.file_url);
    await this.auditLog.record({
      actor: user,
      action: 'clinic.prescription_scan_view',
      resourceType: 'prescriptions',
      resourceId: prescriptionId,
      metadata: { customerId },
    });
    return { url, expiresIn: SIGNED_URL_TTL };
  }

  /** Staff PDF download of an issued prescription, branch-scoped and audited. */
  async staffPrescriptionPdf(
    prescriptionId: string,
    user: AuthUser,
  ): Promise<{ url: string; expiresIn: number; fileName: string }> {
    const scope = clinicBranchScope(user);
    const rx = await this.loadIssued(prescriptionId);
    if (!rx || (scope && rx.branch_id !== scope)) {
      throw new NotFoundException('Prescription not found');
    }
    const out = await this.pdfUrl(rx);
    await this.auditLog.record({
      actor: user,
      action: 'prescription.pdf_download',
      resourceType: 'prescriptions',
      resourceId: prescriptionId,
    });
    return out;
  }

  /** The customer's PDF of their own issued prescription (404 otherwise). */
  async customerPrescriptionPdf(
    user: AuthUser,
    prescriptionId: string,
  ): Promise<{ url: string; expiresIn: number; fileName: string }> {
    const customerId = await this.customerIdFor(user);
    const rx = await this.loadIssued(prescriptionId);
    if (!rx || !customerId || rx.customer_id !== customerId) {
      throw new NotFoundException('Prescription not found');
    }
    return this.pdfUrl(rx);
  }

  // ── PDF internals ─────────────────────────────────────────────────────────

  private async loadIssued(id: string): Promise<IssuedPrescriptionRow | null> {
    const { data, error } = await this.db
      .from('prescriptions')
      .select(`${ISSUED_PRESCRIPTION_COLUMNS}, branch:branches(name, address, phone)`)
      .eq('id', id)
      .eq('source', 'consultation')
      .not('signed_at', 'is', null)
      .maybeSingle<Record<string, unknown>>();
    if (error) throw toHttpException(error);
    return data ? this.normaliseIssued(data) : null;
  }

  private async pdfUrl(
    rx: IssuedPrescriptionRow,
  ): Promise<{ url: string; expiresIn: number; fileName: string }> {
    const path = await this.ensurePdf(rx);
    const fileName = pdfFileName(rx);
    const url = await this.signedUrl(path, fileName);
    return { url, expiresIn: SIGNED_URL_TTL, fileName };
  }

  /**
   * Returns the storage path of an up-to-date PDF, rendering and storing it
   * first when it is missing or stale (e.g. the prescription was superseded
   * since). `pdf_path` is one of the two columns the 0066 immutability
   * trigger lets change on a signed prescription.
   */
  private async ensurePdf(rx: IssuedPrescriptionRow): Promise<string> {
    const path = pdfPathFor(rx);
    if (!pdfNeedsRender(rx)) return path;

    const [{ data: patient }, { data: staff }, branch] = await Promise.all([
      this.db
        .from('customers')
        .select('full_name')
        .eq('id', rx.customer_id)
        .maybeSingle<{ full_name: string | null }>(),
      rx.issued_by_registration
        ? Promise.resolve({ data: null })
        : this.db
            .from('staff_users')
            .select('registration_number')
            .eq('auth_user_id', rx.issued_by)
            .maybeSingle<{ registration_number: string | null }>(),
      rx.branch || !rx.branch_id
        ? Promise.resolve(rx.branch ?? null)
        : this.db
            .from('branches')
            .select('name, address, phone')
            .eq('id', rx.branch_id)
            .maybeSingle<{ name: string; address: string | null; phone: string | null }>()
            .then((r) => r.data ?? null),
    ]);
    const bytes = await buildPrescriptionPdf(
      pdfDataFor(
        { ...rx, branch },
        patient?.full_name ?? null,
        (staff as { registration_number?: string | null } | null)?.registration_number ?? null,
      ),
    );
    const { error: upErr } = await this.db.storage
      .from(PRESCRIPTIONS_BUCKET)
      .upload(path, Buffer.from(bytes), { contentType: 'application/pdf', upsert: true });
    if (upErr) throw toHttpException(upErr);
    const { error } = await this.db
      .from('prescriptions')
      .update({ pdf_path: path })
      .eq('id', rx.id);
    if (error) throw toHttpException(error);
    rx.pdf_path = path;
    return path;
  }

  private async signedUrl(path: string, downloadName?: string): Promise<string> {
    const { data, error } = await this.db.storage
      .from(PRESCRIPTIONS_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL, downloadName ? { download: downloadName } : undefined);
    if (error || !data?.signedUrl) {
      throw new InternalServerErrorException('Failed to generate download URL');
    }
    return data.signedUrl;
  }

  /**
   * A branch-scoped caller reaches a patient only if the patient has booked
   * at their branch (404 otherwise, never 403). Super Admin: everyone.
   */
  private async assertPatientInBranch(customerId: string, user: AuthUser): Promise<void> {
    const branchId = clinicBranchScope(user);
    if (!branchId) return;
    const { count, error } = await this.db
      .from('appointments')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId)
      .eq('branch_id', branchId);
    if (error) throw toHttpException(error);
    if (!count) throw new NotFoundException('Patient not found');
  }

  // ── Customer-facing ───────────────────────────────────────────────────────

  async listIssuedForCustomer(user: AuthUser): Promise<IssuedPrescriptionRow[]> {
    const customerId = await this.customerIdFor(user);
    if (!customerId) return [];
    const { data, error } = await this.db
      .from('prescriptions')
      .select(`${ISSUED_PRESCRIPTION_COLUMNS}, branch:branches(name, address, phone)`)
      .eq('customer_id', customerId)
      .eq('source', 'consultation')
      .not('signed_at', 'is', null)
      .order('signed_at', { ascending: false })
      .limit(200)
      .returns<Record<string, unknown>[]>();
    if (error) throw toHttpException(error);
    return (data ?? []).map((r) => this.normaliseIssued(r));
  }

  async getIssuedForCustomer(user: AuthUser, id: string) {
    const customerId = await this.customerIdFor(user);
    const { data, error } = await this.db
      .from('prescriptions')
      .select(`${ISSUED_PRESCRIPTION_COLUMNS}, branch:branches(name, address, phone)`)
      .eq('id', id)
      .eq('source', 'consultation')
      .not('signed_at', 'is', null)
      .maybeSingle<Record<string, unknown>>();
    if (error) throw toHttpException(error);
    if (!data || !customerId || data.customer_id !== customerId) {
      throw new NotFoundException('Prescription not found');
    }
    const { data: patient } = await this.db
      .from('customers')
      .select('full_name')
      .eq('id', customerId)
      .maybeSingle<{ full_name: string | null }>();
    return { ...this.normaliseIssued(data), patient_name: patient?.full_name ?? null };
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private normaliseIssued(r: Record<string, unknown>): IssuedPrescriptionRow {
    return {
      ...(r as unknown as IssuedPrescriptionRow),
      branch: one(
        r.branch as RawEmbed<{ name: string; address: string | null; phone: string | null }>,
      ),
    };
  }

  private async load(id: string): Promise<ConsultationRow> {
    const { data, error } = await this.db
      .from('consultations')
      .select(CONSULTATION_COLUMNS)
      .eq('id', id)
      .maybeSingle<ConsultationRow>();
    if (error) throw toHttpException(error);
    if (!data) throw new NotFoundException('Consultation not found');
    return data;
  }

  private async latestForAppointment(appointmentId: string): Promise<ConsultationRow | null> {
    const { data, error } = await this.db
      .from('consultations')
      .select(CONSULTATION_COLUMNS)
      .eq('appointment_id', appointmentId)
      .order('version', { ascending: false })
      .limit(1)
      .maybeSingle<ConsultationRow>();
    if (error) throw toHttpException(error);
    return data ?? null;
  }

  /** The clinician's name as recorded on the record (staff directory, else email). */
  private async authorFor(
    user: AuthUser,
  ): Promise<{ id: string; name: string; registration: string | null }> {
    const { data } = await this.db
      .from('staff_users')
      .select('full_name, deactivated_at, registration_number')
      .eq('auth_user_id', user.id)
      .maybeSingle<{
        full_name: string;
        deactivated_at: string | null;
        registration_number?: string | null;
      }>();
    if (data?.deactivated_at) {
      throw new ForbiddenException('This staff account is deactivated');
    }
    return {
      id: user.id,
      name: data?.full_name || user.email || 'Optometrist',
      registration: data?.registration_number ?? null,
    };
  }

  private async customerIdFor(user: AuthUser): Promise<string | null> {
    const { data, error } = await this.db
      .from('customers')
      .select('id')
      .eq('auth_user_id', user.id)
      .maybeSingle<{ id: string }>();
    if (error) throw toHttpException(error);
    return data?.id ?? null;
  }
}

/** Drops a prescription's storage path and says only whether a file exists. */
function withoutPath(r: Record<string, unknown>): Record<string, unknown> {
  const { file_url, ...rest } = r;
  return { ...rest, has_file: Boolean(file_url) };
}
