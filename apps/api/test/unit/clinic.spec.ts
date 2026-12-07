import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { AuthUser } from '../../src/auth/auth-user';
import { PERMISSION_KEY } from '../../src/auth/decorators';
import { PermissionsGuard } from '../../src/auth/permissions.guard';
import { ClinicController } from '../../src/modules/clinic/clinic.controller';
import { ClinicService } from '../../src/modules/clinic/clinic.service';
import {
  assertAmendable,
  assertEditableDraft,
  assertFinalisable,
  assertIssuable,
  buildAmendment,
  buildIssuedPrescription,
  clinicBranchScope,
  CONSULTATION_CLINICAL_FIELDS,
  draftPatch,
  finaliseRpcError,
  missingForFinalise,
  prescriptionNumber,
  scheduleWindow,
  validUntilDate,
  type ConsultationRow,
} from '../../src/modules/clinic/consultation-rules';
import { IssuedPrescriptionsController } from '../../src/modules/clinic/issued-prescriptions.controller';

// ─── fixtures ────────────────────────────────────────────────────────────────

const BRANCH = '11111111-1111-1111-1111-111111111111';
const OTHER_BRANCH = '22222222-2222-2222-2222-222222222222';
const doctor: AuthUser = { id: 'doc-1', role: 'doctor', branchId: BRANCH };
const otherDoctor: AuthUser = { id: 'doc-2', role: 'doctor', branchId: BRANCH };
const admin: AuthUser = { id: 'admin-1', role: 'super_admin', aal: 'aal2' };

function consultation(over: Partial<ConsultationRow> = {}): ConsultationRow {
  const blank = Object.fromEntries(CONSULTATION_CLINICAL_FIELDS.map((f) => [f, null]));
  return {
    ...(blank as Pick<ConsultationRow, (typeof CONSULTATION_CLINICAL_FIELDS)[number]>),
    id: 'c-1',
    appointment_id: 'a-1',
    customer_id: 'cust-1',
    branch_id: BRANCH,
    optometrist_id: doctor.id,
    optometrist_name: 'Dr One',
    eye_record_id: null,
    version: 1,
    supersedes_id: null,
    amendment_reason: null,
    superseded_at: null,
    superseded_by: null,
    status: 'draft',
    finalised_at: null,
    created_at: '2026-12-07T08:00:00Z',
    updated_at: '2026-12-07T08:00:00Z',
    ...over,
  };
}

const finalised = (over: Partial<ConsultationRow> = {}) =>
  consultation({
    status: 'finalised',
    finalised_at: '2026-12-07T09:00:00Z',
    chief_complaint: 'Blurred distance vision',
    diagnosis: 'Myopia',
    sphere_od: -1.25,
    sphere_os: -1.5,
    ...over,
  });

function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    const body = (e as HttpException).getResponse?.() as { code?: string } | string;
    return typeof body === 'object' ? body.code : undefined;
  }
  return undefined;
}

// ─── state machine ───────────────────────────────────────────────────────────

describe('consultation state machine (CR-01 R5)', () => {
  it('lets the author edit a draft', () => {
    expect(() => assertEditableDraft(consultation(), doctor)).not.toThrow();
  });

  it('refuses edits to a finalised consultation (immutability)', () => {
    expect(() => assertEditableDraft(finalised(), doctor)).toThrow(ConflictException);
    expect(codeOf(() => assertEditableDraft(finalised(), doctor))).toBe('CONSULTATION_FINALISED');
  });

  it("refuses another optometrist's draft, but lets Super Admin step in", () => {
    expect(() => assertEditableDraft(consultation(), otherDoctor)).toThrow(ForbiddenException);
    expect(codeOf(() => assertEditableDraft(consultation(), otherDoctor))).toBe(
      'NOT_CONSULTATION_AUTHOR',
    );
    expect(() => assertEditableDraft(consultation(), admin)).not.toThrow();
  });

  it('requires a chief complaint and a diagnosis to finalise', () => {
    expect(missingForFinalise(consultation())).toEqual(['chief_complaint', 'diagnosis']);
    expect(missingForFinalise(consultation({ chief_complaint: '  ', diagnosis: 'x' }))).toEqual([
      'chief_complaint',
    ]);
    expect(() => assertFinalisable(consultation(), doctor)).toThrow(BadRequestException);
    expect(codeOf(() => assertFinalisable(consultation(), doctor))).toBe('CONSULTATION_INCOMPLETE');
    expect(() =>
      assertFinalisable(consultation({ chief_complaint: 'a', diagnosis: 'b' }), doctor),
    ).not.toThrow();
  });

  it('cannot finalise twice', () => {
    expect(codeOf(() => assertFinalisable(finalised(), doctor))).toBe('CONSULTATION_FINALISED');
  });

  it('only amends the current finalised version', () => {
    expect(codeOf(() => assertAmendable(consultation()))).toBe('CONSULTATION_NOT_FINALISED');
    expect(codeOf(() => assertAmendable(finalised({ superseded_at: 'x' })))).toBe(
      'CONSULTATION_SUPERSEDED',
    );
    expect(() => assertAmendable(finalised())).not.toThrow();
  });

  it('an amendment is a new draft version carrying the content forward', () => {
    const prev = finalised({ version: 2, id: 'c-2', eye_record_id: 'er-1' });
    const next = buildAmendment(prev, { id: 'doc-2', name: 'Dr Two' }, '  axis typo  ');
    expect(next).toMatchObject({
      version: 3,
      supersedes_id: 'c-2',
      amendment_reason: 'axis typo',
      status: 'draft',
      appointment_id: prev.appointment_id,
      customer_id: prev.customer_id,
      branch_id: prev.branch_id,
      eye_record_id: 'er-1',
      optometrist_id: 'doc-2',
      optometrist_name: 'Dr Two',
      diagnosis: 'Myopia',
      sphere_od: -1.25,
    });
    // Never copies identity/lifecycle columns of the old row.
    expect(next).not.toHaveProperty('id');
    expect(next).not.toHaveProperty('finalised_at');
    expect(next).not.toHaveProperty('superseded_at');
  });

  it('a draft save only patches clinical fields that were sent, blank → null', () => {
    const patch = draftPatch({
      diagnosis: 'Presbyopia',
      findings: '   ',
      sphere_od: null,
      // not clinical: must be ignored even if smuggled in
      ...({ status: 'finalised', optometrist_id: 'x' } as object),
    });
    expect(patch).toEqual({ diagnosis: 'Presbyopia', findings: null, sphere_od: null });
  });

  it('maps finalise_consultation errors to stable codes', () => {
    expect(finaliseRpcError('consultation_not_found')).toBeInstanceOf(NotFoundException);
    expect(
      (
        (finaliseRpcError('consultation_finalised') as HttpException).getResponse() as {
          code: string;
        }
      ).code,
    ).toBe('CONSULTATION_FINALISED');
    expect(
      (
        (finaliseRpcError('x consultation_predecessor_invalid') as HttpException).getResponse() as {
          code: string;
        }
      ).code,
    ).toBe('CONSULTATION_SUPERSEDED');
    expect(finaliseRpcError('something else')).toBeNull();
  });
});

describe('e-prescription issue rules', () => {
  it('requires a finalised, current consultation with a refraction, issued once', () => {
    expect(codeOf(() => assertIssuable(consultation(), false))).toBe('CONSULTATION_NOT_FINALISED');
    expect(codeOf(() => assertIssuable(finalised({ superseded_at: 'x' }), false))).toBe(
      'CONSULTATION_SUPERSEDED',
    );
    expect(codeOf(() => assertIssuable(finalised(), true))).toBe('PRESCRIPTION_EXISTS');
    expect(
      codeOf(() => assertIssuable(finalised({ sphere_od: null, sphere_os: null }), false)),
    ).toBe('NO_REFRACTION');
    expect(() => assertIssuable(finalised(), false)).not.toThrow();
  });

  it('builds a signed, fileless prescription from the consultation', () => {
    const signedAt = new Date('2026-12-07T10:00:00Z');
    const rx = buildIssuedPrescription(
      finalised({ pd_od: 31.5, pd_os: 32, va_unaided_od: '6/12', va_aided_od: '6/6' }),
      { id: 'doc-1', name: 'Dr One' },
      { number: 'RX-261207-ABCDEF', signedAt, validUntil: '2028-12-07' },
    );
    expect(rx).toMatchObject({
      source: 'consultation',
      consultation_id: 'c-1',
      customer_id: 'cust-1',
      status: 'processed',
      sphere_od: -1.25,
      pd: 63.5,
      va_od: '6/6',
      issued_by: 'doc-1',
      issued_by_name: 'Dr One',
      signed_at: signedAt.toISOString(),
      valid_until: '2028-12-07',
      prescription_number: 'RX-261207-ABCDEF',
    });
    expect(rx).not.toHaveProperty('file_url');
  });

  it('defaults validity to 24 months and numbers prescriptions by date', () => {
    expect(validUntilDate(new Date('2026-12-07T10:00:00Z'))).toBe('2028-12-07');
    expect(prescriptionNumber(new Date('2026-12-07T10:00:00Z'), () => 0)).toBe('RX-261207-AAAAAA');
    expect(prescriptionNumber(new Date())).toMatch(/^RX-\d{6}-[A-Z2-9]{6}$/);
  });
});

describe('clinic scope and schedule window', () => {
  it('scopes an optometrist to their branch, Super Admin to none, and fails closed', () => {
    expect(clinicBranchScope(doctor)).toBe(BRANCH);
    expect(clinicBranchScope(admin)).toBeNull();
    expect(codeOf(() => clinicBranchScope({ id: 'x', role: 'doctor' }))).toBe('NO_BRANCH');
  });

  it('uses Nairobi days', () => {
    // 22:30 UTC on the 6th is already the 7th in Nairobi.
    const now = new Date('2026-12-06T22:30:00Z');
    expect(scheduleWindow('today', undefined, now)).toEqual({
      from: '2026-12-06T21:00:00.000Z',
      to: '2026-12-07T21:00:00.000Z',
    });
    expect(scheduleWindow('upcoming', undefined, now).to).toBe('2026-12-20T21:00:00.000Z');
    expect(scheduleWindow('date', '2026-12-25', now).from).toBe('2026-12-24T21:00:00.000Z');
  });
});

// ─── service against a fake Supabase ─────────────────────────────────────────

type Call = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };
type Responder = (call: Call) => { data?: unknown; error?: unknown; count?: number };

function fakeSupabase(responder: Responder, rpc?: (fn: string, args: unknown) => unknown) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, op: 'select', filters: [] };
    const resolve = () => {
      calls.push(call);
      const r = responder(call);
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null, count: r.count });
    };
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'order', 'limit', 'gte', 'lt', 'neq', 'returns']) {
      b[m] = () => b;
    }
    for (const m of ['eq', 'in', 'not']) {
      b[m] = (col: string, v: unknown) => {
        call.filters.push([`${m}:${col}`, v]);
        return b;
      };
    }
    b.insert = (payload: unknown) => {
      call.op = 'insert';
      call.payload = payload;
      return b;
    };
    b.update = (payload: unknown) => {
      call.op = 'update';
      call.payload = payload;
      return b;
    };
    b.maybeSingle = resolve;
    b.single = resolve;
    b.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => resolve().then(ok, ko);
    return b;
  };
  const client = {
    from,
    rpc: async (fn: string, args: unknown) => ({ data: rpc?.(fn, args) ?? null, error: null }),
  };
  return { supabase: { client } as never, calls };
}

describe('ClinicService (fake database)', () => {
  const audit = { record: jest.fn(async () => undefined) };
  beforeEach(() => {
    audit.record.mockClear();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  it('never writes to a finalised consultation', async () => {
    const { supabase, calls } = fakeSupabase((c) =>
      c.table === 'consultations' && c.op === 'select' ? { data: finalised() } : {},
    );
    const svc = new ClinicService(supabase, audit as never);
    await expect(svc.save('c-1', { diagnosis: 'changed' }, doctor)).rejects.toThrow(
      ConflictException,
    );
    expect(calls.some((c) => c.op === 'update')).toBe(false);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('saves a draft with a status guard and audits field names only', async () => {
    const { supabase, calls } = fakeSupabase((c) => {
      if (c.table !== 'consultations') return {};
      if (c.op === 'update') return { data: consultation({ diagnosis: 'Myopia' }) };
      return { data: consultation() };
    });
    const svc = new ClinicService(supabase, audit as never);
    await svc.save('c-1', { diagnosis: 'Myopia' }, doctor);
    const update = calls.find((c) => c.op === 'update')!;
    expect(update.payload).toEqual({ diagnosis: 'Myopia' });
    expect(update.filters).toContainEqual(['eq:status', 'draft']);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'consultation.save',
        metadata: { fields: ['diagnosis'], version: 1 },
      }),
    );
    expect(JSON.stringify((audit.record.mock.calls[0] as unknown[])[0])).not.toContain('Myopia');
  });

  it('404s a consultation from another branch', async () => {
    const { supabase } = fakeSupabase(() => ({ data: consultation({ branch_id: OTHER_BRANCH }) }));
    const svc = new ClinicService(supabase, audit as never);
    await expect(svc.get('c-1', doctor)).rejects.toThrow(NotFoundException);
  });

  it('finalises through the atomic RPC, closes the visit, and audits', async () => {
    const draft = consultation({ chief_complaint: 'a', diagnosis: 'b' });
    const rpc = jest.fn(() => [{ ...draft, status: 'finalised', finalised_at: 'now' }]);
    const { supabase, calls } = fakeSupabase(
      (c) => (c.table === 'consultations' ? { data: draft } : {}),
      rpc,
    );
    const svc = new ClinicService(supabase, audit as never);
    const out = await svc.finalise('c-1', doctor);
    expect(out.status).toBe('finalised');
    expect(rpc).toHaveBeenCalledWith('finalise_consultation', { p_id: 'c-1' });
    const appt = calls.find((c) => c.table === 'appointments' && c.op === 'update')!;
    expect(appt.payload).toEqual({ status: 'completed' });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'consultation.finalise' }),
    );
  });

  it('an amendment inserts version n+1 and leaves the original untouched', async () => {
    const prev = finalised();
    const { supabase, calls } = fakeSupabase((c) => {
      if (c.table === 'staff_users') return { data: { full_name: 'Dr One', deactivated_at: null } };
      if (c.op === 'insert') return { data: { ...(c.payload as object), id: 'c-2' } };
      return { data: prev };
    });
    const svc = new ClinicService(supabase, audit as never);
    const next = await svc.amend('c-1', { reason: 'wrong axis' }, doctor);
    expect(next).toMatchObject({ id: 'c-2', version: 2, supersedes_id: 'c-1', status: 'draft' });
    expect(calls.filter((c) => c.table === 'consultations' && c.op === 'update')).toHaveLength(0);
  });

  it('a concurrent amendment is a stable 409', async () => {
    const { supabase } = fakeSupabase((c) => {
      if (c.op === 'insert') return { error: { code: '23505', message: 'duplicate' } };
      if (c.table === 'staff_users') return { data: null };
      return { data: finalised() };
    });
    const svc = new ClinicService(supabase, audit as never);
    await expect(svc.amend('c-1', { reason: 'again' }, doctor)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'AMENDMENT_IN_PROGRESS' }),
    });
  });

  it('issues one prescription per finalised consultation and audits it', async () => {
    let inserted: Record<string, unknown> | null = null;
    const { supabase } = fakeSupabase((c) => {
      if (c.table === 'consultations') return { data: finalised() };
      if (c.table === 'staff_users') return { data: { full_name: 'Dr One', deactivated_at: null } };
      if (c.table === 'prescriptions' && c.op === 'insert') {
        inserted = c.payload as Record<string, unknown>;
        return { data: { ...inserted, id: 'rx-1' } };
      }
      return { data: null };
    });
    const svc = new ClinicService(supabase, audit as never);
    const rx = await svc.issuePrescription('c-1', {}, doctor);
    expect(rx.id).toBe('rx-1');
    expect(inserted).toMatchObject({ source: 'consultation', issued_by: 'doc-1' });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'prescription.issue', resourceId: 'rx-1' }),
    );
  });

  it('refuses a second prescription for the same consultation', async () => {
    const { supabase } = fakeSupabase((c) => {
      if (c.table === 'consultations') return { data: finalised() };
      if (c.table === 'prescriptions') return { data: { id: 'rx-1' } };
      return {};
    });
    const svc = new ClinicService(supabase, audit as never);
    await expect(svc.issuePrescription('c-1', {}, doctor)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PRESCRIPTION_EXISTS' }),
    });
  });

  it("hides another customer's issued prescription behind a 404", async () => {
    const { supabase } = fakeSupabase((c) => {
      if (c.table === 'customers') return { data: { id: 'cust-me' } };
      return { data: { id: 'rx-1', customer_id: 'cust-other' } };
    });
    const svc = new ClinicService(supabase, audit as never);
    await expect(svc.getIssuedForCustomer({ id: 'u' }, 'rx-1')).rejects.toThrow(NotFoundException);
  });

  it('only lists signed, consultation-sourced prescriptions to the customer', async () => {
    const { supabase, calls } = fakeSupabase((c) =>
      c.table === 'customers' ? { data: { id: 'cust-me' } } : { data: [] },
    );
    const svc = new ClinicService(supabase, audit as never);
    await svc.listIssuedForCustomer({ id: 'u' });
    const q = calls.find((c) => c.table === 'prescriptions')!;
    expect(q.filters).toEqual(
      expect.arrayContaining([
        ['eq:customer_id', 'cust-me'],
        ['eq:source', 'consultation'],
        ['not:signed_at', 'is'],
      ]),
    );
  });

  it("refuses a patient's history outside the optometrist's branch", async () => {
    const { supabase } = fakeSupabase((c) => (c.table === 'appointments' ? { count: 0 } : {}));
    const svc = new ClinicService(supabase, audit as never);
    await expect(svc.patientHistory('cust-1', doctor)).rejects.toThrow(NotFoundException);
    expect(audit.record).not.toHaveBeenCalled();
  });
});

// ─── permission matrix ───────────────────────────────────────────────────────

/**
 * The role→permission matrix as the migrations seed it: every explicit
 * `('role', 'permission')` tuple in a role_permissions insert, plus Super
 * Admin's "everything". Read from the SQL itself so this test fails if a
 * migration changes the grants.
 */
function seededMatrix(): Map<string, Set<string>> {
  const dir = join(__dirname, '../../../../Backend/supabase/migrations');
  const matrix = new Map<string, Set<string>>();
  const all = new Set<string>();
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const sql = readFileSync(join(dir, file), 'utf8');
    for (const m of sql.matchAll(/insert into public\.permissions[^;]*;/gi)) {
      for (const p of m[0].matchAll(/\(\s*'([a-z_]+\.[a-z_]+)'\s*,/g)) all.add(p[1]);
    }
    for (const m of sql.matchAll(/insert into public\.role_permissions[^;]*;/gi)) {
      for (const t of m[0].matchAll(/\(\s*'([a-z_]+)'\s*,\s*'([a-z_]+\.[a-z_]+)'\s*\)/g)) {
        if (!matrix.has(t[1])) matrix.set(t[1], new Set());
        matrix.get(t[1])!.add(t[2]);
      }
    }
  }
  matrix.set('super_admin', all);
  return matrix;
}

describe('R5 permission matrix', () => {
  const matrix = seededMatrix();
  const perms = (role: string) => matrix.get(role) ?? new Set<string>();

  it('grants the optometrist the clinical permissions', () => {
    for (const p of [
      'consultations.read',
      'consultations.write',
      'prescriptions.issue',
      'eye_records.read',
      'eye_records.write',
    ]) {
      expect(perms('doctor').has(p)).toBe(true);
    }
  });

  it('gives the optometrist nothing financial or commercial', () => {
    const doctorPerms = [...perms('doctor')];
    expect(
      doctorPerms.filter((p) =>
        /^(payments|dashboard|analytics|orders|customers|promotions|products|inventory|staff)\./.test(
          p,
        ),
      ),
    ).toEqual([]);
  });

  it('Super Admin holds the new permissions; other roles do not', () => {
    for (const p of ['consultations.read', 'consultations.write', 'prescriptions.issue']) {
      expect(perms('super_admin').has(p)).toBe(true);
      for (const role of [
        'branch_manager',
        'branch_staff',
        'inventory_manager',
        'accountant',
        'marketing',
      ]) {
        expect(perms(role).has(p)).toBe(false);
      }
    }
  });

  const reflector = new Reflector();
  const routes = (ctrl: { prototype: object }) =>
    Object.getOwnPropertyNames(ctrl.prototype)
      .filter((k) => k !== 'constructor')
      .map((k) => ({
        name: k,
        handler: (ctrl.prototype as Record<string, () => unknown>)[k],
        permission: reflector.get<string | undefined>(
          PERMISSION_KEY,
          (ctrl.prototype as Record<string, () => unknown>)[k],
        ),
      }));

  it('every clinic route is permission-gated', () => {
    const r = routes(ClinicController);
    expect(r.length).toBeGreaterThanOrEqual(8);
    for (const route of r) expect(route.permission).toMatch(/^(consultations|prescriptions)\./);
  });

  it('customer prescription routes carry no staff permission', () => {
    for (const route of routes(IssuedPrescriptionsController)) {
      expect(route.permission).toBeUndefined();
    }
  });

  const guard = new PermissionsGuard(reflector, {
    getPermissions: async (role: string) => perms(role),
  } as never);
  const ctx = (handler: () => unknown, user: AuthUser | undefined) =>
    ({
      getHandler: () => handler,
      getClass: () => ClinicController,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as unknown as ExecutionContext;

  const roles: [string, boolean][] = [
    ['doctor', true],
    ['super_admin', true],
    ['branch_manager', false],
    ['branch_staff', false],
    ['inventory_manager', false],
    ['accountant', false],
    ['marketing', false],
  ];

  it.each(roles)('PermissionsGuard: %s on every clinic route → allowed=%s', async (role, ok) => {
    for (const route of routes(ClinicController)) {
      const user: AuthUser = { id: 'u', role, aal: 'aal2', branchId: BRANCH };
      const attempt = guard.canActivate(ctx(route.handler, user));
      if (ok) await expect(attempt).resolves.toBe(true);
      else await expect(attempt).rejects.toThrow(ForbiddenException);
    }
  });

  it('PermissionsGuard: a customer (no role) cannot reach the clinic', async () => {
    for (const route of routes(ClinicController)) {
      await expect(guard.canActivate(ctx(route.handler, { id: 'c' }))).rejects.toThrow(
        ForbiddenException,
      );
    }
  });
});
