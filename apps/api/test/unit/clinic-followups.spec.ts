import { ConflictException, ForbiddenException, HttpException } from '@nestjs/common';
import type { AuthUser } from '../../src/auth/auth-user';
import {
  bookedDoctorsPerSlot,
  doctorsWorkingSlot,
  filterSlotsByDoctors,
  type DoctorLeave,
  type DoctorShift,
} from '../../src/modules/appointments/doctor-availability';
import {
  pdfDataFor,
  pdfFileName,
  pdfNeedsRender,
  pdfPathFor,
  queueState,
  validateDoctorSchedule,
  validateLeave,
  type IssuedForPdf,
} from '../../src/modules/clinic/clinic-followup-rules';
import {
  REGISTRATION_PLACEHOLDER,
  buildPrescriptionPdf,
  pdfSafe,
  prescriptionPdfLines,
} from '../../src/modules/clinic/prescription-pdf';
import {
  consentEnforced,
  currentConsent,
  needsConsent,
} from '../../src/modules/consents/consent-texts';
import { ConsentsService } from '../../src/modules/consents/consents.service';
import {
  PrescriptionsService,
  assertPrescriptionMutable,
} from '../../src/modules/prescriptions/prescriptions.service';

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    const body = (e as HttpException).getResponse?.() as { code?: string } | string;
    return typeof body === 'object' ? body.code : undefined;
  }
  return undefined;
}

async function codeOfAsync(p: Promise<unknown>): Promise<{ status?: number; code?: string }> {
  try {
    await p;
  } catch (e) {
    const body = (e as HttpException).getResponse?.() as { code?: string } | string;
    return {
      status: (e as HttpException).getStatus?.(),
      code: typeof body === 'object' ? body.code : undefined,
    };
  }
  return {};
}

/**
 * A minimal PostgREST stand-in: every chain method returns the builder, and
 * each awaited terminal (`maybeSingle`, `single`, or awaiting the builder)
 * yields the next queued response. Mutations are recorded.
 */
function fakeSupabase(responses: Array<{ data: unknown; error: unknown }>) {
  const calls: Array<{ table: string; op: string; payload?: unknown }> = [];
  const next = () => Promise.resolve(responses.shift() ?? { data: null, error: null });
  const builder = (table: string): Record<string, unknown> => {
    const b: Record<string, unknown> = {};
    for (const m of [
      'select',
      'eq',
      'neq',
      'in',
      'is',
      'not',
      'gte',
      'lte',
      'order',
      'limit',
      'returns',
    ]) {
      b[m] = () => b;
    }
    for (const op of ['update', 'insert', 'upsert', 'delete']) {
      b[op] = (payload?: unknown) => {
        calls.push({ table, op, payload });
        return b;
      };
    }
    b.maybeSingle = next;
    b.single = next;
    b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => next().then(res, rej);
    return b;
  };
  return { client: { from: (t: string) => builder(t) }, calls };
}

// ─── 1. Locked prescriptions ─────────────────────────────────────────────────

describe('PRESCRIPTION_LOCKED', () => {
  it('refuses a signed, optometrist-issued prescription', () => {
    expect(
      codeOf(() =>
        assertPrescriptionMutable({ source: 'consultation', signed_at: '2026-12-07T09:00:00Z' }),
      ),
    ).toBe('PRESCRIPTION_LOCKED');
  });

  it('lets uploads (and unsigned rows) through', () => {
    expect(() => assertPrescriptionMutable({ source: 'upload', signed_at: null })).not.toThrow();
    expect(() =>
      assertPrescriptionMutable({ source: 'consultation', signed_at: null }),
    ).not.toThrow();
    expect(() => assertPrescriptionMutable({})).not.toThrow();
  });

  it('the admin status PATCH answers 409 before writing anything', async () => {
    const supabase = fakeSupabase([
      // fetchById
      {
        data: { id: 'rx-1', customer_id: 'c-1', status: 'processed', file_url: null },
        error: null,
      },
      // lock read
      { data: { source: 'consultation', signed_at: '2026-12-07T09:00:00Z' }, error: null },
    ]);
    const svc = new PrescriptionsService(supabase as never, { record: jest.fn() } as never);
    const res = await codeOfAsync(
      svc.updateStatusAsAdmin('rx-1', 'pending', { id: 'admin', role: 'super_admin' }),
    );
    expect(res).toEqual({ status: 409, code: 'PRESCRIPTION_LOCKED' });
    expect(supabase.calls.filter((c) => c.op === 'update')).toHaveLength(0);
  });

  it('even a same-status PATCH on a signed prescription is refused, not a silent no-op', async () => {
    const supabase = fakeSupabase([
      { data: { id: 'rx-1', status: 'processed' }, error: null },
      { data: { source: 'consultation', signed_at: '2026-12-07T09:00:00Z' }, error: null },
    ]);
    const svc = new PrescriptionsService(supabase as never, { record: jest.fn() } as never);
    const res = await codeOfAsync(
      svc.updateStatusAsAdmin('rx-1', 'processed', { id: 'admin', role: 'super_admin' }),
    );
    expect(res.code).toBe('PRESCRIPTION_LOCKED');
  });
});

// ─── 3. Prescription PDF ─────────────────────────────────────────────────────

const issued = (over: Partial<IssuedForPdf> = {}): IssuedForPdf => ({
  id: 'rx-1',
  customer_id: 'cust-1',
  prescription_number: 'RX-261207-K7Q2MZ',
  sphere_od: -1.25,
  sphere_os: -1.5,
  cyl_od: -0.5,
  cyl_os: null,
  axis_od: 90,
  axis_os: null,
  add_od: 1.5,
  add_os: 1.5,
  pd_od: 31.5,
  pd_os: 32,
  pd: 63.5,
  va_od: '6/6',
  va_os: '6/9',
  recommendations: 'Single vision distance lenses.\nReview in 12 months.',
  issued_by_name: 'Dr Jane Wanjiru',
  issued_by_registration: 'OOB-1234',
  signed_at: '2026-12-07T06:30:00Z',
  valid_until: '2028-12-07',
  superseded_at: null,
  pdf_path: null,
  branch: { name: 'Optex Moi Avenue', address: 'Moi Avenue, Nairobi', phone: '+254700000000' },
  ...over,
});

describe('prescription PDF builder', () => {
  it('draws every field of the print view', () => {
    const lines = prescriptionPdfLines(pdfDataFor(issued(), 'Amina Otieno'));
    const text = lines.join('\n');
    for (const expected of [
      'OPTEX OPTICIANS',
      'Spectacle Prescription',
      'No. RX-261207-K7Q2MZ',
      'Issued 07 December 2026',
      'Optex Moi Avenue',
      'Moi Avenue, Nairobi',
      '+254700000000',
      'Amina Otieno',
      'Valid until',
      '07 December 2028',
      'Right (OD)',
      'Left (OS)',
      '-1.25',
      '-1.50',
      '-0.50',
      '90',
      '+1.50',
      '31.5',
      '6/6',
      '6/9',
      'Binocular PD: 63.5 mm',
      'Recommendations',
      'Review in 12 months.',
      'Dr Jane Wanjiru',
      'Registration No. OOB-1234',
    ]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain('SUPERSEDED');
  });

  it('marks a superseded prescription and shows a placeholder without a registration number', () => {
    const text = prescriptionPdfLines(
      pdfDataFor(
        issued({ superseded_at: '2026-12-08T00:00:00Z', issued_by_registration: null }),
        null,
      ),
    ).join('\n');
    expect(text).toContain('SUPERSEDED');
    expect(text).toContain(`Registration No. ${REGISTRATION_PLACEHOLDER}`);
  });

  it('falls back to the directory registration number for older rows', () => {
    const data = pdfDataFor(issued({ issued_by_registration: undefined }), 'A', 'DIR-77');
    expect(data.registrationNumber).toBe('DIR-77');
    // The snapshot wins when present.
    expect(pdfDataFor(issued(), 'A', 'DIR-77').registrationNumber).toBe('OOB-1234');
  });

  it('renders a real PDF document with the number in its metadata', async () => {
    const bytes = await buildPrescriptionPdf(pdfDataFor(issued(), 'Amina Otieno'));
    const head = Buffer.from(bytes.slice(0, 5)).toString('latin1');
    expect(head).toBe('%PDF-');
    expect(bytes.length).toBeGreaterThan(1000);
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe('Prescription RX-261207-K7Q2MZ');
    expect(doc.getAuthor()).toBe('Optex Opticians');
  });

  it('does not throw on names the standard fonts cannot encode', async () => {
    const data = pdfDataFor(issued({ recommendations: 'Use — “daily” 👓' }), 'Zoë Ŵambui 王');
    await expect(buildPrescriptionPdf(data)).resolves.toBeInstanceOf(Uint8Array);
    expect(pdfSafe('Zoë 王 — “x”')).toBe('Zoe ? - "x"');
  });

  it('stores the PDF under the customer folder and re-renders when superseded', () => {
    expect(pdfPathFor(issued())).toBe('cust-1/issued/RX-261207-K7Q2MZ.pdf');
    expect(pdfNeedsRender(issued())).toBe(true);
    expect(pdfNeedsRender(issued({ pdf_path: 'cust-1/issued/RX-261207-K7Q2MZ.pdf' }))).toBe(false);
    const superseded = issued({
      pdf_path: 'cust-1/issued/RX-261207-K7Q2MZ.pdf',
      superseded_at: '2026-12-08T00:00:00Z',
    });
    expect(pdfNeedsRender(superseded)).toBe(true);
    expect(pdfPathFor(superseded)).toBe('cust-1/issued/RX-261207-K7Q2MZ-superseded.pdf');
    expect(pdfFileName(issued())).toBe('Optex-RX-261207-K7Q2MZ.pdf');
  });
});

// ─── 6. Availability slot filtering ──────────────────────────────────────────

const SLOTS = ['09:00', '09:30', '10:00', '10:30', '11:00', '14:00', '14:30'];
const DATE = '2026-12-09'; // a Wednesday

const shift = (
  id: string,
  start: string,
  end: string,
  weekday: DoctorShift['weekday'] = 'wed',
) => ({
  optometristId: id,
  weekday,
  start,
  end,
});

describe('optometrist availability', () => {
  it('keeps the branch-hours rule when the branch has no schedules', () => {
    expect(
      filterSlotsByDoctors({
        candidates: SLOTS,
        slotMinutes: 30,
        date: DATE,
        weekday: 'wed',
        shifts: [],
        leave: [],
      }),
    ).toEqual(SLOTS);
  });

  it('limits slots to times at least one optometrist works in full', () => {
    const shifts = [shift('a', '09:00', '10:15'), shift('b', '14:00', '15:00')];
    expect(
      filterSlotsByDoctors({
        candidates: SLOTS,
        slotMinutes: 30,
        date: DATE,
        weekday: 'wed',
        shifts,
        leave: [],
      }),
    ).toEqual(['09:00', '09:30', '14:00', '14:30']); // 10:00–10:30 overruns a's 10:15 end
  });

  it('ignores other weekdays: a schedule elsewhere in the week closes this day', () => {
    const shifts = [shift('a', '09:00', '17:00', 'mon')];
    expect(
      filterSlotsByDoctors({
        candidates: SLOTS,
        slotMinutes: 30,
        date: DATE,
        weekday: 'wed',
        shifts,
        leave: [],
      }),
    ).toEqual([]);
  });

  it('drops an optometrist on leave that date (inclusive range)', () => {
    const shifts = [shift('a', '09:00', '12:00'), shift('b', '14:00', '15:00')];
    const leave: DoctorLeave[] = [{ optometristId: 'a', startDate: '2026-12-08', endDate: DATE }];
    expect(
      filterSlotsByDoctors({
        candidates: SLOTS,
        slotMinutes: 30,
        date: DATE,
        weekday: 'wed',
        shifts,
        leave,
      }),
    ).toEqual(['14:00', '14:30']);
    expect(doctorsWorkingSlot(shifts, leave, '2026-12-10', 'wed', '09:00', 30)).toEqual(['a']);
  });

  it('with a chosen optometrist: only their hours, not on leave, not double-booked', () => {
    const shifts = [shift('a', '09:00', '11:00'), shift('b', '09:00', '15:00')];
    const bookedByDoctor = bookedDoctorsPerSlot(
      SLOTS,
      [
        { start: '09:30', optometristId: 'a' },
        { start: '10:10', optometristId: 'b' }, // off-grid, falls in 10:00
        { start: '09:00', optometristId: null }, // "any" booking does not pin a doctor
      ],
      30,
    );
    const base = {
      candidates: SLOTS,
      slotMinutes: 30,
      date: DATE,
      weekday: 'wed' as const,
      shifts,
      leave: [],
    };
    expect(filterSlotsByDoctors({ ...base, optometristId: 'a', bookedByDoctor })).toEqual([
      '09:00',
      '10:00',
      '10:30',
    ]);
    expect(filterSlotsByDoctors({ ...base, optometristId: 'b', bookedByDoctor })).toEqual([
      '09:00',
      '09:30',
      '10:30',
      '11:00',
      '14:00',
      '14:30',
    ]);
    expect(
      filterSlotsByDoctors({
        ...base,
        optometristId: 'a',
        leave: [{ optometristId: 'a', startDate: DATE, endDate: DATE }],
      }),
    ).toEqual([]);
  });

  it('a chosen optometrist at a branch without schedules is only checked for clashes', () => {
    const bookedByDoctor = bookedDoctorsPerSlot(
      SLOTS,
      [{ start: '11:00', optometristId: 'a' }],
      30,
    );
    expect(
      filterSlotsByDoctors({
        candidates: SLOTS,
        slotMinutes: 30,
        date: DATE,
        weekday: 'wed',
        shifts: [],
        leave: [],
        optometristId: 'a',
        bookedByDoctor,
      }),
    ).toEqual(SLOTS.filter((s) => s !== '11:00'));
  });

  it('validates working patterns and leave', () => {
    expect(validateDoctorSchedule([{ weekday: 'mon', start: '09:00', end: '13:00' }])).toEqual([]);
    expect(validateDoctorSchedule([{ weekday: 'xyz', start: '09:00', end: '13:00' }])[0]).toMatch(
      /Unknown weekday/,
    );
    expect(validateDoctorSchedule([{ weekday: 'mon', start: '13:00', end: '09:00' }])[0]).toMatch(
      /start before end/,
    );
    expect(
      validateDoctorSchedule([
        { weekday: 'mon', start: '09:00', end: '13:00' },
        { weekday: 'mon', start: '12:00', end: '15:00' },
      ]),
    ).toEqual(['mon: working windows overlap']);
    expect(validateLeave('2026-12-10', '2026-12-09')).toHaveLength(1);
    expect(validateLeave('2026-12-10', '2026-12-10')).toEqual([]);
  });
});

// ─── 6. Queue state ──────────────────────────────────────────────────────────

describe('clinic queue state', () => {
  it('derives booked → checked_in → in_consultation → done', () => {
    expect(queueState({ status: 'confirmed', checked_in_at: null, consultation: null })).toBe(
      'booked',
    );
    expect(
      queueState({
        status: 'confirmed',
        checked_in_at: '2026-12-07T06:00:00Z',
        consultation: null,
      }),
    ).toBe('checked_in');
    expect(
      queueState({ status: 'confirmed', checked_in_at: null, consultation: { status: 'draft' } }),
    ).toBe('in_consultation');
    expect(
      queueState({
        status: 'confirmed',
        checked_in_at: null,
        consultation: { status: 'finalised' },
      }),
    ).toBe('done');
    expect(queueState({ status: 'completed', checked_in_at: null, consultation: null })).toBe(
      'done',
    );
  });
});

// ─── 7. Consent versioning ───────────────────────────────────────────────────

describe('health-data consent', () => {
  const user: AuthUser = { id: 'auth-1', role: 'customer' };
  const current = currentConsent('health_data');

  it('asks again only when the current version was not accepted', () => {
    expect(needsConsent('health_data', [])).toBe(true);
    expect(needsConsent('health_data', ['2020-01-01'])).toBe(true);
    expect(needsConsent('health_data', ['2020-01-01', current.version])).toBe(false);
    expect(current.body.length).toBeGreaterThan(0);
    expect(current.acceptLabel).toBeTruthy();
  });

  it('is enforced server-side only when HEALTH_CONSENT_REQUIRED=true', () => {
    expect(consentEnforced({})).toBe(false);
    expect(consentEnforced({ HEALTH_CONSENT_REQUIRED: 'TRUE' })).toBe(true);
    expect(consentEnforced({ HEALTH_CONSENT_REQUIRED: 'no' })).toBe(false);
  });

  it('refuses to record acceptance of an outdated version', async () => {
    const svc = new ConsentsService(fakeSupabase([]) as never);
    await expect(svc.accept(user, 'health_data', '1999-01-01', 'web')).rejects.toBeInstanceOf(
      ConflictException,
    );
    const res = await codeOfAsync(svc.accept(user, 'health_data', '1999-01-01', 'web'));
    expect(res.code).toBe('CONSENT_VERSION_OUTDATED');
  });

  it('reports a customer who accepted only an old version as not accepted', async () => {
    const supabase = fakeSupabase([
      { data: { id: 'cust-1' }, error: null },
      { data: [{ version: '2020-01-01', accepted_at: '2020-01-01T00:00:00Z' }], error: null },
    ]);
    const status = await new ConsentsService(supabase as never).status(user, 'health_data');
    expect(status.accepted).toBe(false);
    expect(status.version).toBe(current.version);
  });

  it('accepting the current version upserts one row and reads back accepted', async () => {
    const supabase = fakeSupabase([
      { data: { id: 'cust-1' }, error: null }, // customerId
      { data: null, error: null }, // upsert
      { data: { id: 'cust-1' }, error: null }, // status → customerId
      { data: [{ version: current.version, accepted_at: '2026-12-07T08:00:00Z' }], error: null },
    ]);
    const status = await new ConsentsService(supabase as never).accept(
      user,
      'health_data',
      current.version,
      'ios',
    );
    expect(status.accepted).toBe(true);
    expect(status.acceptedAt).toBe('2026-12-07T08:00:00Z');
    expect(supabase.calls).toEqual([
      {
        table: 'consents',
        op: 'upsert',
        payload: {
          customer_id: 'cust-1',
          consent_type: 'health_data',
          version: current.version,
          source: 'ios',
        },
      },
    ]);
  });

  it('blocks a health-data action without consent only when enforced', async () => {
    const prev = process.env.HEALTH_CONSENT_REQUIRED;
    try {
      delete process.env.HEALTH_CONSENT_REQUIRED;
      await expect(
        new ConsentsService(fakeSupabase([]) as never).assertHealthConsent(user),
      ).resolves.toBeUndefined();
      process.env.HEALTH_CONSENT_REQUIRED = 'true';
      const svc = new ConsentsService(fakeSupabase([{ data: null, error: null }]) as never);
      await expect(svc.assertHealthConsent(user)).rejects.toBeInstanceOf(ForbiddenException);
    } finally {
      if (prev === undefined) delete process.env.HEALTH_CONSENT_REQUIRED;
      else process.env.HEALTH_CONSENT_REQUIRED = prev;
    }
  });
});
