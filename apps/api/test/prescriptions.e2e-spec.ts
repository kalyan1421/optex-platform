import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';

/**
 * Prescriptions — HEALTH data, stored in a private bucket, exposed only via
 * 60-second signed URLs. Zero test coverage existed for any of it before this
 * file: not the ownership isolation the service's own comments call out as
 * the point ("never exposes another customer's prescription"), not the
 * upload validation, not the admin path.
 */
describe('Prescriptions (e2e)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  let token: string;
  let otherToken: string;
  let adminToken: string;
  const userIds: string[] = [];
  const prescriptionIds: string[] = [];
  const orderIds: string[] = [];
  let otherUserId: string;

  const PASSWORD = 'TestPassword123!';
  const PDF_BYTES = Buffer.from('%PDF-1.4 e2e fixture, not a real PDF');

  /**
   * Capturing `id` (not just `email`) is what lets `afterAll` delete the
   * `auth.users` row directly — `customers.auth_user_id` cascades, so a
   * customer row deleted only by email lookup was leaving the auth user
   * itself behind on every run.
   */
  async function newAccount(): Promise<{ token: string; email: string; userId: string }> {
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const email = `rx-e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;
    const { data, error } = await anon.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    return { token: data.session!.access_token, email, userId: data.user!.id };
  }

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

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

    const primary = await newAccount();
    token = primary.token;
    const other = await newAccount();
    otherToken = other.token;
    otherUserId = other.userId;

    const admin = await newAccount();
    const { data: adminUsers } = await db.auth.admin.listUsers();
    const adminRow = adminUsers.users.find((u) => u.email === admin.email);
    await db.auth.admin.updateUserById(adminRow!.id, { app_metadata: { role: 'super_admin' } });
    const anonForAdmin = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const { data: adminSession } = await anonForAdmin.auth.signInWithPassword({
      email: admin.email,
      password: PASSWORD,
    });
    adminToken = adminSession.session!.access_token;
  });

  afterAll(async () => {
    for (const id of prescriptionIds) {
      const { data: row } = await db
        .from('prescriptions')
        .select('file_url')
        .eq('id', id)
        .maybeSingle();
      if (row?.file_url) {
        await db.storage.from('prescriptions').remove([row.file_url]);
      }
      await db.from('prescriptions').delete().eq('id', id);
    }
    for (const id of orderIds) {
      await db.from('orders').delete().eq('id', id);
    }
    // prescriptions.customer_id has no ON DELETE CASCADE — must be gone
    // before deleting the auth user, or the cascade to `customers` 409s.
    for (const id of userIds) {
      await db.auth.admin.deleteUser(id);
    }
    await app.close();
  });

  it('requires authentication for every customer route', async () => {
    await request(app.getHttpServer()).get('/api/prescriptions').expect(401);
    await request(app.getHttpServer())
      .get('/api/prescriptions/00000000-0000-0000-0000-000000000000/download')
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/prescriptions/upload')
      .attach('file', PDF_BYTES, 'rx.pdf')
      .expect(401);
  });

  it('rejects an unsupported file type', async () => {
    await request(app.getHttpServer())
      .post('/api/prescriptions/upload')
      .set(auth(token))
      .attach('file', Buffer.from('not a real prescription'), 'rx.txt')
      .expect(400);
  });

  it('rejects a file over the 10MB ceiling at the parser, without buffering it', async () => {
    // 413, not 400: `FileInterceptor` now carries `limits.fileSize`, so multer
    // aborts the stream at the ceiling. This assertion is the regression guard
    // on that — with no limit, multer's default is Infinity and Nest buffers
    // the whole body into the heap before the service's `file.size` check can
    // reject it, which made an arbitrarily large POST a memory-exhaustion
    // vector (measured: a 300 MB upload was fully buffered, then 400'd).
    // A 400 here means the limit has been dropped and the old behaviour is back.
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 1, 1);
    await request(app.getHttpServer())
      .post('/api/prescriptions/upload')
      .set(auth(token))
      .attach('file', oversized, 'rx.pdf')
      .expect(413);
  }, 15000);

  it('caps upload attempts well below the global browsing quota', async () => {
    // Uploading is not browsing: the global 300/min bucket applied here meant a
    // single caller could sustain 300 multipart POSTs a minute.
    //
    // A tiny file of an unsupported type: rejected by the service before it
    // reaches storage, so the probe leaves nothing behind, and guards run
    // before the handler so each attempt still consumes its throttle slot.
    // (An oversized payload would be the more direct probe but is unusable
    // here — multer aborts the stream mid-write and supertest raises
    // ECONNRESET rather than returning a status.) A fresh account gets its own
    // bucket, since the tracker keys per bearer token, so this cannot starve
    // the other tests in this file.
    const previous = process.env.UPLOAD_RATE_LIMIT;
    process.env.UPLOAD_RATE_LIMIT = '3';
    try {
      const probe = await newAccount();
      const tiny = Buffer.from('not a pdf');
      const statuses: number[] = [];
      for (let i = 0; i < 5; i += 1) {
        const res = await request(app.getHttpServer())
          .post('/api/prescriptions/upload')
          .set(auth(probe.token))
          .attach('file', tiny, 'rx.txt');
        statuses.push(res.status);
      }
      // First few are 400 (unsupported type), then the throttler takes over.
      expect(statuses).toContain(429);
      expect(statuses.indexOf(429)).toBeGreaterThan(0);
    } finally {
      if (previous === undefined) delete process.env.UPLOAD_RATE_LIMIT;
      else process.env.UPLOAD_RATE_LIMIT = previous;
    }
  }, 60000);

  it('uploads a prescription and stores it under the caller alone', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/prescriptions/upload')
      .set(auth(token))
      .field('sphere_od', '-1.25')
      .field('sphere_os', '-1.5')
      .field('pd', '62')
      .attach('file', PDF_BYTES, 'rx.pdf')
      .expect(201);

    expect(res.body.status).toBe('pending');
    expect(Number(res.body.sphere_od)).toBe(-1.25);
    prescriptionIds.push(res.body.id);

    const { data: row } = await db
      .from('prescriptions')
      .select('file_url')
      .eq('id', res.body.id)
      .single();
    // Storage isolation: the object path is namespaced by customer id, not
    // guessable from the prescription id alone.
    expect(row!.file_url).toMatch(/^[0-9a-f-]{36}\//i);
  });

  it('lists only the caller’s own prescriptions', async () => {
    const mine = await request(app.getHttpServer())
      .get('/api/prescriptions')
      .set(auth(token))
      .expect(200);
    expect(mine.body.length).toBeGreaterThanOrEqual(1);

    const theirs = await request(app.getHttpServer())
      .get('/api/prescriptions')
      .set(auth(otherToken))
      .expect(200);
    expect(theirs.body).toHaveLength(0);
  });

  it('signs a download URL for the caller’s own prescription', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/prescriptions/${prescriptionIds[0]}/download`)
      .set(auth(token))
      .expect(200);

    expect(res.body.expiresIn).toBe(60);
    expect(res.body.url).toMatch(/^https?:\/\//);
  });

  it('404s a download attempt on another customer’s prescription — no info leak', async () => {
    await request(app.getHttpServer())
      .get(`/api/prescriptions/${prescriptionIds[0]}/download`)
      .set(auth(otherToken))
      .expect(404);
  });

  it('refuses to attach an upload to another customer’s order — 404, nothing stored', async () => {
    const { data: otherCustomer } = await db
      .from('customers')
      .select('id')
      .eq('auth_user_id', otherUserId)
      .single();
    const { data: order, error } = await db
      .from('orders')
      .insert({
        customer_id: otherCustomer!.id,
        subtotal_kes: 3500,
        total_kes: 3500,
        payment_method: 'mpesa',
        shipping: {},
      })
      .select('id')
      .single();
    if (error) throw error;
    orderIds.push(order!.id);

    const before = await request(app.getHttpServer())
      .get('/api/prescriptions')
      .set(auth(token))
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/prescriptions/upload')
      .set(auth(token))
      .field('order_id', order!.id)
      .attach('file', PDF_BYTES, 'rx.pdf')
      .expect(404);

    const after = await request(app.getHttpServer())
      .get('/api/prescriptions')
      .set(auth(token))
      .expect(200);
    expect(after.body).toHaveLength(before.body.length);
  });

  describe('typed in by the customer (manual)', () => {
    let manualId: string;
    const valid = {
      sphere_od: -1.25,
      sphere_os: -1.5,
      cyl_od: -0.5,
      axis_od: 90,
      add_od: 1.5,
      add_os: 1.5,
      pd_od: 31,
      pd_os: 31.5,
    };

    it('requires authentication', async () => {
      await request(app.getHttpServer()).post('/api/prescriptions/manual').send(valid).expect(401);
    });

    it.each([
      ['a sphere off the 0.25 step', { ...valid, sphere_od: -1.3 }],
      ['a sphere out of range', { ...valid, sphere_os: -20.25 }],
      ['a missing sphere', { sphere_od: -1 }],
      ['a cylinder out of range', { ...valid, cyl_od: -6.25 }],
      ['a cylinder with no axis', { ...valid, axis_od: undefined }],
      ['an axis with no cylinder', { ...valid, axis_os: 45 }],
      ['an axis over 180', { ...valid, axis_od: 181 }],
      ['a fractional axis', { ...valid, axis_od: 90.5 }],
      ['an ADD over +4', { ...valid, add_od: 4.25 }],
      ['a single PD out of range', { sphere_od: 0, sphere_os: 0, pd: 49 }],
      ['a per-eye PD out of range', { ...valid, pd_od: 41 }],
      ['PD for one eye only', { ...valid, pd_os: undefined }],
      ['single and per-eye PD together', { ...valid, pd: 62 }],
    ])('rejects %s', async (_label, body) => {
      await request(app.getHttpServer())
        .post('/api/prescriptions/manual')
        .set(auth(token))
        .send(body)
        .expect(400);
    });

    it('saves typed values with no file, pending review', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/prescriptions/manual')
        .set(auth(token))
        .send(valid)
        .expect(201);
      prescriptionIds.push(res.body.id);
      manualId = res.body.id;

      expect(res.body.source).toBe('manual');
      expect(res.body.status).toBe('pending');
      expect(res.body.file_url).toBeNull();
      expect(Number(res.body.sphere_od)).toBe(-1.25);
      expect(Number(res.body.cyl_od)).toBe(-0.5);
      expect(res.body.axis_od).toBe(90);
      expect(res.body.cyl_os).toBeNull();
      expect(res.body.axis_os).toBeNull();
      expect(Number(res.body.add_os)).toBe(1.5);
      expect(Number(res.body.pd_os)).toBe(31.5);
      expect(res.body.pd).toBeNull();
    });

    it('accepts a single PD and plano (0.00) spheres', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/prescriptions/manual')
        .set(auth(token))
        .send({ sphere_od: 0, sphere_os: 0.25, cyl_os: 0, pd: 62.5 })
        .expect(201);
      prescriptionIds.push(res.body.id);
      expect(Number(res.body.pd)).toBe(62.5);
      // A zero cylinder is stored as no cylinder.
      expect(res.body.cyl_os).toBeNull();
    });

    it('lists it beside uploads, with source and power values, for the owner only', async () => {
      const mine = await request(app.getHttpServer())
        .get('/api/prescriptions')
        .set(auth(token))
        .expect(200);
      const manual = mine.body.find((p: { id: string }) => p.id === manualId);
      expect(manual.source).toBe('manual');
      expect(Number(manual.add_od)).toBe(1.5);
      expect(mine.body.some((p: { source: string }) => p.source === 'upload')).toBe(true);

      const theirs = await request(app.getHttpServer())
        .get('/api/prescriptions')
        .set(auth(otherToken))
        .expect(200);
      expect(theirs.body).toHaveLength(0);
    });

    it('has nothing to download', async () => {
      await request(app.getHttpServer())
        .get(`/api/prescriptions/${manualId}/download`)
        .set(auth(token))
        .expect(404);
    });

    it('joins the admin review queue', async () => {
      const list = await request(app.getHttpServer())
        .get('/api/admin/prescriptions?pageSize=100&status=pending')
        .set(auth(adminToken))
        .expect(200);
      const row = list.body.data.find((p: { id: string }) => p.id === manualId);
      expect(row).toBeDefined();
      expect(row.source).toBe('manual');
      expect(row.file_url).toBeNull();
    });
  });

  describe('admin', () => {
    it('refuses a non-admin on every admin route', async () => {
      await request(app.getHttpServer())
        .get('/api/admin/prescriptions?pageSize=100')
        .set(auth(otherToken))
        .expect(403);
      await request(app.getHttpServer())
        .get(`/api/admin/prescriptions/${prescriptionIds[0]}/download`)
        .set(auth(otherToken))
        .expect(403);
    });

    it('can list and download any customer’s prescription', async () => {
      const list = await request(app.getHttpServer())
        .get('/api/admin/prescriptions?pageSize=100')
        .set(auth(adminToken))
        .expect(200);
      expect(list.body.data.find((p: { id: string }) => p.id === prescriptionIds[0])).toBeDefined();

      const dl = await request(app.getHttpServer())
        .get(`/api/admin/prescriptions/${prescriptionIds[0]}/download`)
        .set(auth(adminToken))
        .expect(200);
      expect(dl.body.url).toMatch(/^https?:\/\//);
    });

    it('marking processed stamps processed_at; marking pending clears it', async () => {
      const processed = await request(app.getHttpServer())
        .patch(`/api/admin/prescriptions/${prescriptionIds[0]}`)
        .set(auth(adminToken))
        .send({ status: 'processed' })
        .expect(200);
      expect(processed.body.status).toBe('processed');
      expect(processed.body.processed_at).toBeTruthy();

      const backToPending = await request(app.getHttpServer())
        .patch(`/api/admin/prescriptions/${prescriptionIds[0]}`)
        .set(auth(adminToken))
        .send({ status: 'pending' })
        .expect(200);
      expect(backToPending.body.status).toBe('pending');
      expect(backToPending.body.processed_at).toBeNull();
    });
  });
});
