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
 */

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
  signed_at: string;
  /** YYYY-MM-DD */
  valid_until: string;
  /** Set when an amended consultation issued a replacement. */
  superseded_at: string | null;
  /** Storage path of a rendered PDF, once one exists (null today — print from HTML). */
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
    signed_at: string | null;
    valid_until: string | null;
    superseded_at: string | null;
    created_at: string;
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
}

/** Customer e-prescriptions (`/prescriptions/issued/*`). */
export interface IssuedPrescriptionsApi {
  /** `GET /prescriptions/issued` */
  list: () => Promise<IssuedPrescription[]>;
  /** `GET /prescriptions/issued/:id` */
  get: (id: string) => Promise<IssuedPrescriptionDetail>;
}

type ClinicRequest = <T>(
  path: string,
  options?: {
    method?: 'GET' | 'POST' | 'PATCH';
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
  };
}

export function createIssuedPrescriptionsApi(request: ClinicRequest): IssuedPrescriptionsApi {
  return {
    list: () => request<IssuedPrescription[]>('/prescriptions/issued'),
    get: (id) => request<IssuedPrescriptionDetail>(`/prescriptions/issued/${enc(id)}`),
  };
}
