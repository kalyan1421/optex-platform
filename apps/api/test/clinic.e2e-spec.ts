import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';

/**
 * Clinic (CR-01 R5) end to end, including the follow-ups (0082–0084):
 *
 *   start → save → finalise → issue → the customer sees it (and its PDF)
 *   → amend → finalise → issue → the customer sees version 2, version 1
 *     marked superseded.
 *
 * Plus the guarantees that ride on that flow: a signed prescription answers
 * the admin status PATCH with 409 PRESCRIPTION_LOCKED (not the trigger as a
 * 500), the queue/check-in path, and branch containment of the staff PDF and
 * scan endpoints. Needs migrations through 0084 applied.
 */
describe('Clinic (e2e)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  let customerToken: string;
  let customerId: string;
  let doctorToken: string;
  let otherDoctorToken: string;
  let adminToken: string;
  let branchId: string;
  let otherBranchId: string;
  let appointmentId: string;
  const userIds: string[] = [];

  const PASSWORD = 'TestPassword123!';
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  async function signUp(): Promise<{ id: string; email: string }> {
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const email = `clinic-e2e-${Date.now()}-${Math.floor(Math.random() * 1e5)}@optex-test.local`;
    const { data, error } = await anon.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    return { id: data.user!.id, email };
  }

  async function signIn(email: string): Promise<string> {
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const { data, error } = await anon.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw error;
    return data.session!.access_token;
  }

  /** A staff account: app_metadata role/branch + a staff_users directory row. */
  async function staff(role: string, branch: string | null, name: string): Promise<string> {
    const { id, email } = await signUp();
    await db.auth.admin.updateUserById(id, {
      app_metadata: { role, ...(branch ? { branch_id: branch } : {}) },
    });
    await db.from('staff_users').insert({
      auth_user_id: id,
      full_name: name,
      email,
      role_id: role,
      branch_id: branch,
      ...(role === 'doctor' ? { registration_number: 'E2E-REG-42' } : {}),
    });
    return signIn(email);
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    db = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_SERVICE_ROLE_KEY as string,
      { auth: { persistSession: false } },
    );

    const { data: branches } = await db
      .from('branches')
      .select('id')
      .eq('is_active', true)
      .order('name')
      .limit(2);
    branchId = branches![0].id;
    otherBranchId = branches![1].id;

    const customer = await signUp();
    customerToken = await signIn(customer.email);
    const { data: cust } = await db
      .from('customers')
      .upsert(
        { auth_user_id: customer.id, email: customer.email, full_name: 'E2E Patient' },
        {
          onConflict: 'auth_user_id',
        },
      )
      .select('id')
      .single();
    customerId = cust!.id;

    doctorToken = await staff('doctor', branchId, 'Dr E2E');
    otherDoctorToken = await staff('doctor', otherBranchId, 'Dr Elsewhere');
    adminToken = await staff('super_admin', null, 'E2E Admin');

    const { data: type } = await db
      .from('consultation_types')
      .select('id')
      .eq('active', true)
      .limit(1)
      .single();
    // Today in Nairobi: the queue is today's diary, and "an hour from now"
    // falls on tomorrow when the suite runs after 23:00. This suite's rows are
    // kept (see afterAll), so a fixed time fills its slot after a few runs:
    // walk today's half-hour slots (UTC 03:00 = 06:00 Nairobi) until one has room.
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
    const base = Date.parse(`${today}T03:00:00.000Z`);
    let appt: { id: string } | null = null;
    let lastError: unknown = null;
    for (let i = 0; i < 36 && !appt; i++) {
      const { data, error } = await db
        .from('appointments')
        .insert({
          customer_id: customerId,
          branch_id: branchId,
          type: 'eye_test',
          scheduled_at: new Date(base + i * 30 * 60_000).toISOString(),
          status: 'confirmed',
          consultation_type_id: type!.id,
        })
        .select('id')
        .single<{ id: string }>();
      appt = data;
      lastError = error;
    }
    if (!appt) throw lastError ?? new Error('no free slot today for the clinic fixture');
    appointmentId = appt.id;
  });

  afterAll(async () => {
    // Clinical rows reference the appointment/customer with RESTRICT and the
    // signed rows are immutable by trigger, so this suite's fixtures stay in
    // the throwaway test database; only the sign-ins are removed.
    for (const id of userIds) {
      await db.auth.admin.deleteUser(id);
    }
    await app.close();
  });

  let v1Id: string;
  let rx1Id: string;

  it('reception checks the patient in and the queue shows it', async () => {
    const res = await http()
      .post(`/api/admin/appointments/${appointmentId}/check-in`)
      .set(auth(adminToken))
      .expect(200);
    expect(res.body.checked_in_at).toBeTruthy();

    const queue = await http().get('/api/clinic/queue').set(auth(doctorToken)).expect(200);
    const row = queue.body.find((r: { id: string }) => r.id === appointmentId);
    expect(row.queue_state).toBe('checked_in');
    expect(row.consultation_type?.name).toBeTruthy();
  });

  it('starts a consultation (idempotent) that records the booked type', async () => {
    const res = await http()
      .post('/api/clinic/consultations')
      .set(auth(doctorToken))
      .send({ appointmentId })
      .expect(200);
    expect(res.body.status).toBe('draft');
    expect(res.body.version).toBe(1);
    expect(res.body.consultation_type_id).toBeTruthy();
    v1Id = res.body.id;

    const again = await http()
      .post('/api/clinic/consultations')
      .set(auth(doctorToken))
      .send({ appointmentId })
      .expect(200);
    expect(again.body.id).toBe(v1Id);
  });

  it('another branch cannot see it', async () => {
    await http().get(`/api/clinic/consultations/${v1Id}`).set(auth(otherDoctorToken)).expect(404);
  });

  it('saves the draft, then finalises it', async () => {
    await http()
      .patch(`/api/clinic/consultations/${v1Id}`)
      .set(auth(doctorToken))
      .send({
        chief_complaint: 'Blurred distance vision',
        diagnosis: 'Myopia',
        sphere_od: -1.25,
        sphere_os: -1.5,
        pd_od: 31.5,
        pd_os: 32,
      })
      .expect(200);

    const res = await http()
      .post(`/api/clinic/consultations/${v1Id}/finalise`)
      .set(auth(doctorToken))
      .expect(200);
    expect(res.body.status).toBe('finalised');

    const queue = await http().get('/api/clinic/queue').set(auth(doctorToken)).expect(200);
    expect(queue.body.find((r: { id: string }) => r.id === appointmentId)?.queue_state).toBe(
      'done',
    );

    await http()
      .patch(`/api/clinic/consultations/${v1Id}`)
      .set(auth(doctorToken))
      .send({ diagnosis: 'changed' })
      .expect(409);
  });

  it('issues the prescription with the registration number snapshot', async () => {
    const res = await http()
      .post(`/api/clinic/consultations/${v1Id}/prescription`)
      .set(auth(doctorToken))
      .send({})
      .expect(201);
    rx1Id = res.body.id;
    expect(res.body.prescription_number).toMatch(/^RX-\d{6}-[A-Z0-9]{6}$/);
    expect(res.body.issued_by_registration).toBe('E2E-REG-42');
  });

  it('the customer sees it and can download its PDF', async () => {
    const list = await http().get('/api/prescriptions/issued').set(auth(customerToken)).expect(200);
    expect(list.body.map((r: { id: string }) => r.id)).toContain(rx1Id);

    const pdf = await http()
      .get(`/api/prescriptions/issued/${rx1Id}/pdf`)
      .set(auth(customerToken))
      .expect(200);
    expect(pdf.body.url).toMatch(/^https?:\/\//);
    expect(pdf.body.expiresIn).toBe(60);
    expect(pdf.body.fileName).toMatch(/\.pdf$/);
  });

  it('staff PDF download is branch-scoped', async () => {
    await http().get(`/api/clinic/prescriptions/${rx1Id}/pdf`).set(auth(doctorToken)).expect(200);
    await http()
      .get(`/api/clinic/prescriptions/${rx1Id}/pdf`)
      .set(auth(otherDoctorToken))
      .expect(404);
  });

  it('the admin status PATCH on a signed prescription is a clean 409', async () => {
    const res = await http()
      .patch(`/api/admin/prescriptions/${rx1Id}`)
      .set(auth(adminToken))
      .send({ status: 'pending' })
      .expect(409);
    expect(res.body.code ?? res.body.error?.code).toBe('PRESCRIPTION_LOCKED');
  });

  it('a scan of another patient is not reachable through this patient', async () => {
    await http()
      .get(`/api/clinic/patients/${customerId}/prescriptions/${rx1Id}/scan`)
      .set(auth(doctorToken))
      .expect(404); // an issued prescription is not an uploaded scan
    await http()
      .get(`/api/clinic/patients/${customerId}/history`)
      .set(auth(otherDoctorToken))
      .expect(404);
  });

  it('amending creates version 2; the customer then sees v2 and v1 superseded', async () => {
    const amend = await http()
      .post(`/api/clinic/consultations/${v1Id}/amend`)
      .set(auth(doctorToken))
      .send({ reason: 'Axis transcription error' })
      .expect(201);
    expect(amend.body.version).toBe(2);
    expect(amend.body.supersedes_id).toBe(v1Id);
    const v2Id = amend.body.id as string;

    await http()
      .patch(`/api/clinic/consultations/${v2Id}`)
      .set(auth(doctorToken))
      .send({ cyl_od: -0.5, axis_od: 90 })
      .expect(200);
    await http()
      .post(`/api/clinic/consultations/${v2Id}/finalise`)
      .set(auth(doctorToken))
      .expect(200);
    const rx2 = await http()
      .post(`/api/clinic/consultations/${v2Id}/prescription`)
      .set(auth(doctorToken))
      .send({})
      .expect(201);

    const list = await http().get('/api/prescriptions/issued').set(auth(customerToken)).expect(200);
    const byId = new Map(
      list.body.map((r: { id: string; superseded_at: string | null }) => [r.id, r]),
    );
    expect((byId.get(rx2.body.id) as { superseded_at: string | null }).superseded_at).toBeNull();
    expect((byId.get(rx1Id) as { superseded_at: string | null }).superseded_at).toBeTruthy();

    // The superseded PDF is re-rendered to match (its own storage key).
    await http().get(`/api/prescriptions/issued/${rx1Id}/pdf`).set(auth(customerToken)).expect(200);
    const { data } = await db.from('prescriptions').select('pdf_path').eq('id', rx1Id).single();
    expect(data!.pdf_path).toMatch(/-superseded\.pdf$/);
  });

  it('health-data consent is versioned and recorded once', async () => {
    const before = await http()
      .get('/api/consents/health-data')
      .set(auth(customerToken))
      .expect(200);
    expect(before.body.accepted).toBe(false);
    await http()
      .post('/api/consents/health-data')
      .set(auth(customerToken))
      .send({ version: 'not-a-version' })
      .expect(409);
    const after = await http()
      .post('/api/consents/health-data')
      .set(auth(customerToken))
      .send({ version: before.body.version })
      .expect(200);
    expect(after.body.accepted).toBe(true);
    await http()
      .post('/api/consents/health-data')
      .set(auth(customerToken))
      .send({ version: before.body.version })
      .expect(200);
    const { count } = await db
      .from('consents')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', customerId);
    expect(count).toBe(1);
  });
});
