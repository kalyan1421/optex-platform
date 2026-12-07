/**
 * CR-01 R5 — optometrist clinic + issued e-prescriptions.
 *
 * Staff: `api.clinic.*` → `/api/clinic/*` (permissions `consultations.read`,
 * `consultations.write`, `prescriptions.issue`; branch-scoped server-side).
 * Customer: `api.issuedPrescriptions.*` → `/api/prescriptions/issued/*`.
 *
 * Rows are snake_case, mirroring the `consultations` (0065) and `prescriptions`
 * (0066) columns, like `EyeRecord` and `Prescription`.
 *
 * Stable error codes (`ApiError.code`): CONSULTATION_FINALISED,
 * CONSULTATION_INCOMPLETE, CONSULTATION_NOT_FINALISED, CONSULTATION_SUPERSEDED,
 * AMENDMENT_IN_PROGRESS, NOT_CONSULTATION_AUTHOR, PRESCRIPTION_EXISTS,
 * NO_REFRACTION, INVALID_VALIDITY, NO_CUSTOMER, APPOINTMENT_CANCELLED, NO_BRANCH.
 *
 * Follow-ups (0082–0084): PRESCRIPTION_LOCKED (admin status PATCH on a signed
 * prescription), NOT_CHECKABLE, INVALID_SCHEDULE, INVALID_LEAVE,
 * DUPLICATE_CONSULTATION_TYPE, NO_OPTOMETRIST_AVAILABLE, INVALID_OPTOMETRIST,
 * INVALID_CONSULTATION_TYPE, CONSENT_REQUIRED, CONSENT_VERSION_OUTDATED.
 */

import type { Weekday } from './admin-ops';

export type ConsultationStatus = 'draft' | 'finalised';

/** Clinical fields of a consultation — all nullable while a draft. */
export interface ConsultationClinical {
  chief_complaint: string | null;
  history: string | null;
  va_unaided_od: string | null;
  va_unaided_os: string | null;
  va_aided_od: string | null;
  va_aided_os: string | null;
  iop_od: number | null;
  iop_os: number | null;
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
  findings: string | null;
  diagnosis: string | null;
  recommendations: string | null;
  /** YYYY-MM-DD */
  follow_up_date: string | null;
}

export interface Consultation extends ConsultationClinical {
  id: string;
  appointment_id: string;
  customer_id: string;
  branch_id: string;
  optometrist_id: string;
  optometrist_name: string;
  eye_record_id: string | null;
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

/** An e-prescription issued by an optometrist (prescriptions.source = 'consultation'). */
export interface IssuedPrescription {
  id: string;
  customer_id: string;
  consultation_id: string;
  branch_id: string | null;
  /** e.g. `RX-261207-K7Q2MZ` */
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
  /** Binocular PD (sum of the per-eye values when both exist). */
  pd: number | null;
  va_od: string | null;
  va_os: string | null;
  recommendations: string | null;
  issued_by: string;
  issued_by_name: string;
  /** Optometrist registration number at signing (0082); null if none was on file. */
  issued_by_registration?: string | null;
  signed_at: string;
  /** YYYY-MM-DD */
  valid_until: string;
  /** Set when an amended consultation issued a replacement. */
  superseded_at: string | null;
  /** Storage path of the rendered PDF (set on issue / first download). Use `pdf()` to download. */
  pdf_path: string | null;
  created_at: string;
  branch?: { name: string; address: string | null; phone: string | null } | null;
}

export interface IssuedPrescriptionDetail extends IssuedPrescription {
  patient_name: string | null;
}

export interface ClinicScheduleQuery {
  /** Default `today`. `upcoming` = the next 14 days. `date` needs `date`. */
  scope?: 'today' | 'upcoming' | 'date';
  /** YYYY-MM-DD (Nairobi) */
  date?: string;
}

export interface ClinicAppointment {
  id: string;
  customer_id: string | null;
  branch_id: string;
  type: string;
  scheduled_at: string;
  status: string;
  contact_name: string | null;
  contact_phone: string | null;
  notes: string | null;
  customer: { full_name: string | null; phone: string | null } | null;
  branch: { name: string } | null;
  /** The newest consultation version for this visit, if one was started. */
  consultation: {
    id: string;
    appointment_id: string;
    status: ConsultationStatus;
    version: number;
    superseded_at: string | null;
    optometrist_name: string;
  } | null;
  /** When reception checked the patient in (0082). */
  checked_in_at?: string | null;
  /** Optometrist the customer asked for (auth user id), null = any. */
  optometrist_id?: string | null;
  consultation_type?: { id: string; name: string; duration_minutes: number } | null;
  /** Derived: booked → checked_in → in_consultation → done. */
  queue_state?: ClinicQueueState;
}

export type ClinicQueueState = 'booked' | 'checked_in' | 'in_consultation' | 'done';

/** A patient's uploaded prescription scan, as the clinic sees it (no storage path). */
export interface ClinicUploadedScan {
  id: string;
  status: string;
  /** Whether a file exists to open with `api.clinic.patientScan`. */
  has_file: boolean;
  sphere_od: number | null;
  sphere_os: number | null;
  cyl_od: number | null;
  cyl_os: number | null;
  axis_od: number | null;
  axis_os: number | null;
  pd: number | null;
  created_at: string;
}

/** A short-lived signed URL (60 s). */
export interface SignedFileUrl {
  url: string;
  expiresIn: number;
  /** Suggested file name (PDF downloads). */
  fileName?: string;
}

export interface ConsultationVersionSummary {
  id: string;
  version: number;
  status: ConsultationStatus;
  finalised_at: string | null;
  superseded_at: string | null;
  amendment_reason: string | null;
  optometrist_name: string;
  created_at: string;
}

export interface ConsultationDetail extends Consultation {
  versions: ConsultationVersionSummary[];
  prescription: IssuedPrescription | null;
  appointment: {
    id: string;
    type: string;
    scheduled_at: string;
    status: string;
    notes: string | null;
    branch: { name: string; address: string | null; phone: string | null } | null;
  } | null;
  /** The patient's uploaded scans (0082 follow-up); open one with `patientScan`. */
  uploads?: ClinicUploadedScan[];
  /** The consultation type recorded for this visit, if any. */
  consultation_type?: {
    id: string;
    name: string;
    duration_minutes: number;
    fee_kes: number;
  } | null;
  patient: {
    id: string;
    full_name: string | null;
    phone: string | null;
    email: string | null;
  } | null;
  /** The intake the patient submitted with the booking (0037), if any. */
  eye_record: {
    id: string;
    full_name: string;
    age: number | null;
    gender: string | null;
    conditions: string[];
    history_notes: string | null;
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
    created_at: string;
  } | null;
}

/** Body for `PATCH /clinic/consultations/:id`. `null` clears a field. */
export type SaveConsultationInput = Partial<ConsultationClinical>;

export interface IssuePrescriptionInput {
  /** YYYY-MM-DD; defaults to 24 months from today. */
  validUntil?: string;
  /** Lens advice printed on the prescription; defaults to the consultation's recommendations. */
  recommendations?: string;
}

export interface PatientHistory {
  patient: {
    id: string;
    full_name: string | null;
    phone: string | null;
    email: string | null;
    created_at: string;
  };
  consultations: Array<
    Pick<
      Consultation,
      | 'id'
      | 'appointment_id'
      | 'version'
      | 'status'
      | 'superseded_at'
      | 'amendment_reason'
      | 'optometrist_name'
      | 'chief_complaint'
      | 'diagnosis'
      | 'recommendations'
      | 'follow_up_date'
      | 'sphere_od'
      | 'sphere_os'
      | 'cyl_od'
      | 'cyl_os'
      | 'axis_od'
      | 'axis_os'
      | 'add_od'
      | 'add_os'
      | 'finalised_at'
      | 'created_at'
    > & { branch: { name: string } | null }
  >;
  prescriptions: Array<{
    id: string;
    source: 'upload' | 'consultation';
    consultation_id: string | null;
    prescription_number: string | null;
    status: string;
    sphere_od: number | null;
    sphere_os: number | null;
    cyl_od: number | null;
    cyl_os: number | null;
    axis_od: number | null;
    axis_os: number | null;
    add_od: number | null;
    add_os: number | null;
    pd: number | null;
    pd_od: number | null;
    pd_os: number | null;
    issued_by_name: string | null;
    issued_by_registration?: string | null;
    signed_at: string | null;
    valid_until: string | null;
    superseded_at: string | null;
    created_at: string;
    /** Uploads: whether a scan file exists (open with `patientScan`). */
    has_file?: boolean;
  }>;
  eye_records: Array<{
    id: string;
    appointment_id: string | null;
    conditions: string[];
    history_notes: string | null;
    sphere_od: number | null;
    sphere_os: number | null;
    cyl_od: number | null;
    cyl_os: number | null;
    axis_od: number | null;
    axis_os: number | null;
    status: string;
    created_at: string;
  }>;
}

/** Staff clinic (`/clinic/*`). */
export interface ClinicApi {
  /** `GET /clinic/appointments` */
  schedule: (query?: ClinicScheduleQuery) => Promise<ClinicAppointment[]>;
  /** `POST /clinic/consultations` — returns the existing latest version if already started. */
  start: (appointmentId: string) => Promise<Consultation>;
  /** `GET /clinic/consultations/:id` */
  get: (id: string) => Promise<ConsultationDetail>;
  /** `PATCH /clinic/consultations/:id` (draft only) */
  save: (id: string, input: SaveConsultationInput) => Promise<Consultation>;
  /** `POST /clinic/consultations/:id/finalise` */
  finalise: (id: string) => Promise<Consultation>;
  /** `POST /clinic/consultations/:id/amend` — returns the new draft version. */
  amend: (id: string, reason: string) => Promise<Consultation>;
  /** `POST /clinic/consultations/:id/prescription` */
  issuePrescription: (id: string, input?: IssuePrescriptionInput) => Promise<IssuedPrescription>;
  /** `GET /clinic/patients/:customerId/history` (audited) */
  patientHistory: (customerId: string) => Promise<PatientHistory>;
  /** `GET /clinic/queue` — today's patients with their queue state. */
  queue: () => Promise<ClinicAppointment[]>;
  /** `GET /clinic/patients/:customerId/prescriptions/:id/scan` — 60 s signed URL (audited). */
  patientScan: (customerId: string, prescriptionId: string) => Promise<SignedFileUrl>;
  /** `GET /clinic/prescriptions/:id/pdf` — 60 s signed URL of the issued PDF (audited). */
  prescriptionPdf: (prescriptionId: string) => Promise<SignedFileUrl>;
  /** `POST /admin/appointments/:id/check-in` (`appointments.write`). */
  checkIn: (appointmentId: string) => Promise<{ id: string; checked_in_at: string }>;
}

export interface ConsultationType {
  id: string;
  name: string;
  duration_minutes: number;
  fee_kes: number;
  active: boolean;
  sort_order: number;
  /** Seeded placeholder the owner has not confirmed yet (name, duration, fee). */
  owner_to_confirm: boolean;
  created_at: string;
  updated_at: string;
}

export interface ConsultationTypeInput {
  name: string;
  durationMinutes: number;
  feeKes?: number;
  active?: boolean;
  sortOrder?: number;
}

export interface ScheduleWindow {
  weekday: Weekday;
  /** HH:MM */
  start: string;
  /** HH:MM */
  end: string;
}

export interface ClinicOptometrist {
  /** auth user id */
  id: string;
  name: string;
  email: string | null;
  branch_id: string | null;
  branch_name: string | null;
  registration_number: string | null;
  active: boolean;
  schedule: Array<ScheduleWindow & { id: string; branch_id: string }>;
}

export interface OptometristLeave {
  id: string;
  optometrist_id: string;
  /** YYYY-MM-DD */
  start_date: string;
  /** YYYY-MM-DD, inclusive */
  end_date: string;
  reason: string | null;
  created_at: string;
}

/** Clinic configuration (`/clinic/settings/*`, permission `clinic.manage`). */
export interface ClinicSettingsApi {
  consultationTypes: () => Promise<ConsultationType[]>;
  createConsultationType: (input: ConsultationTypeInput) => Promise<ConsultationType>;
  updateConsultationType: (
    id: string,
    input: Partial<ConsultationTypeInput>,
  ) => Promise<ConsultationType>;
  optometrists: () => Promise<ClinicOptometrist[]>;
  /** Replaces the optometrist's weekly pattern at one branch. */
  replaceSchedule: (
    optometristId: string,
    input: { branchId: string; windows: ScheduleWindow[] },
  ) => Promise<ClinicOptometrist | null>;
  leave: (query?: { optometristId?: string; from?: string }) => Promise<OptometristLeave[]>;
  addLeave: (input: {
    optometristId: string;
    startDate: string;
    endDate: string;
    reason?: string;
  }) => Promise<OptometristLeave>;
  deleteLeave: (id: string) => Promise<void>;
}

/** Public booking options (no auth). */
export interface BookingOptionsApi {
  /** `GET /appointments/consultation-types` — active types. */
  consultationTypes: () => Promise<ConsultationType[]>;
  /** `GET /appointments/optometrists?branchId=` — for the optional optometrist choice. */
  optometrists: (branchId: string) => Promise<Array<{ id: string; name: string }>>;
}

export interface ConsentStatus {
  type: 'health_data';
  version: string;
  title: string;
  body: string[];
  acceptLabel: string;
  accepted: boolean;
  acceptedAt: string | null;
}

/** Customer consents (`/consents/*`). */
export interface ConsentsApi {
  /** `GET /consents/health-data` */
  healthData: () => Promise<ConsentStatus>;
  /** `POST /consents/health-data` — 409 CONSENT_VERSION_OUTDATED if the text changed. */
  acceptHealthData: (version: string) => Promise<ConsentStatus>;
}

/** Customer e-prescriptions (`/prescriptions/issued/*`). */
export interface IssuedPrescriptionsApi {
  /** `GET /prescriptions/issued` */
  list: () => Promise<IssuedPrescription[]>;
  /** `GET /prescriptions/issued/:id` */
  get: (id: string) => Promise<IssuedPrescriptionDetail>;
  /** `GET /prescriptions/issued/:id/pdf` — 60 s signed URL of the PDF. */
  pdf: (id: string) => Promise<SignedFileUrl>;
}

type ClinicRequest = <T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    query?: Record<string, string | undefined>;
  },
) => Promise<T>;

const enc = encodeURIComponent;

export function createClinicApi(request: ClinicRequest): ClinicApi {
  return {
    schedule: (query) =>
      request<ClinicAppointment[]>('/clinic/appointments', {
        query: { scope: query?.scope, date: query?.date },
      }),
    start: (appointmentId) =>
      request<Consultation>('/clinic/consultations', { method: 'POST', body: { appointmentId } }),
    get: (id) => request<ConsultationDetail>(`/clinic/consultations/${enc(id)}`),
    save: (id, input) =>
      request<Consultation>(`/clinic/consultations/${enc(id)}`, { method: 'PATCH', body: input }),
    finalise: (id) =>
      request<Consultation>(`/clinic/consultations/${enc(id)}/finalise`, { method: 'POST' }),
    amend: (id, reason) =>
      request<Consultation>(`/clinic/consultations/${enc(id)}/amend`, {
        method: 'POST',
        body: { reason },
      }),
    issuePrescription: (id, input) =>
      request<IssuedPrescription>(`/clinic/consultations/${enc(id)}/prescription`, {
        method: 'POST',
        body: input ?? {},
      }),
    patientHistory: (customerId) =>
      request<PatientHistory>(`/clinic/patients/${enc(customerId)}/history`),
    queue: () => request<ClinicAppointment[]>('/clinic/queue'),
    patientScan: (customerId, prescriptionId) =>
      request<SignedFileUrl>(
        `/clinic/patients/${enc(customerId)}/prescriptions/${enc(prescriptionId)}/scan`,
      ),
    prescriptionPdf: (prescriptionId) =>
      request<SignedFileUrl>(`/clinic/prescriptions/${enc(prescriptionId)}/pdf`),
    checkIn: (appointmentId) =>
      request<{ id: string; checked_in_at: string }>(
        `/admin/appointments/${enc(appointmentId)}/check-in`,
        { method: 'POST' },
      ),
  };
}

export function createClinicSettingsApi(request: ClinicRequest): ClinicSettingsApi {
  return {
    consultationTypes: () => request<ConsultationType[]>('/clinic/settings/consultation-types'),
    createConsultationType: (input) =>
      request<ConsultationType>('/clinic/settings/consultation-types', {
        method: 'POST',
        body: input,
      }),
    updateConsultationType: (id, input) =>
      request<ConsultationType>(`/clinic/settings/consultation-types/${enc(id)}`, {
        method: 'PATCH',
        body: input,
      }),
    optometrists: () => request<ClinicOptometrist[]>('/clinic/settings/optometrists'),
    replaceSchedule: (optometristId, input) =>
      request<ClinicOptometrist | null>(
        `/clinic/settings/optometrists/${enc(optometristId)}/schedule`,
        { method: 'PUT', body: input },
      ),
    leave: (query) =>
      request<OptometristLeave[]>('/clinic/settings/leave', {
        query: { optometristId: query?.optometristId, from: query?.from },
      }),
    addLeave: (input) =>
      request<OptometristLeave>('/clinic/settings/leave', { method: 'POST', body: input }),
    deleteLeave: (id) => request<void>(`/clinic/settings/leave/${enc(id)}`, { method: 'DELETE' }),
  };
}

export function createBookingOptionsApi(request: ClinicRequest): BookingOptionsApi {
  return {
    consultationTypes: () => request<ConsultationType[]>('/appointments/consultation-types'),
    optometrists: (branchId) =>
      request<Array<{ id: string; name: string }>>('/appointments/optometrists', {
        query: { branchId },
      }),
  };
}

export function createConsentsApi(request: ClinicRequest): ConsentsApi {
  return {
    healthData: () => request<ConsentStatus>('/consents/health-data'),
    acceptHealthData: (version) =>
      request<ConsentStatus>('/consents/health-data', { method: 'POST', body: { version } }),
  };
}

export function createIssuedPrescriptionsApi(request: ClinicRequest): IssuedPrescriptionsApi {
  return {
    list: () => request<IssuedPrescription[]>('/prescriptions/issued'),
    get: (id) => request<IssuedPrescriptionDetail>(`/prescriptions/issued/${enc(id)}`),
    pdf: (id) => request<SignedFileUrl>(`/prescriptions/issued/${enc(id)}/pdf`),
  };
}
