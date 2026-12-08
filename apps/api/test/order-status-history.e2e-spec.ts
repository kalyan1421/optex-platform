import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';

/**
 * SPEC-12 A — order status history (migration 0098).
 *
 * The trigger on `orders` records every status an order enters. The admin
 * status endpoint and cancellation record the staff member as the actor; a
 * write with no actor set (payment webhook, expiry cron — here a direct
 * service-role update) is `system`; the insert is the ordering customer.
 * `GET /orders/:id/tracking` returns per-stage dates and `history`, and the
 * admin order detail returns `statusHistory`.
 */
describe('Order status history (e2e)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  let token: string;
  let adminToken: string;
  let adminAuthId: string;
  let customerAuthId: string;
  let customerId: string;
  const orderIds: string[] = [];
  const userIds: string[] = [];

  const PASSWORD = 'TestPassword123!';
  const STAFF_NAME = 'E2E History Staff';
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function newAccount(): Promise<{ token: string; email: string; id: string }> {
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const email = `history-e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;
    const { data, error } = await anon.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    return { token: data.session!.access_token, email, id: data.user!.id };
  }

  async function seedOrder(status: string, paymentMethod = 'mpesa'): Promise<string> {
    const { data, error } = await db
      .from('orders')
      .insert({
        customer_id: customerId,
        order_number: `E2E-HIST-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
        subtotal_kes: 10000,
        vat_kes: 1600,
        shipping_kes: 300,
        total_kes: 11900,
        status,
        payment_status: 'paid',
        payment_method: paymentMethod,
        shipping: { name: 'E2E Tester', city: 'Nairobi' },
      })
      .select('id')
      .single();
    if (error) throw error;
    orderIds.push(data!.id);
    return data!.id;
  }

  async function historyRows(orderId: string) {
    const { data, error } = await db
      .from('order_status_history')
      .select('from_status, to_status, changed_at, actor_type, actor_id, note')
      .eq('order_id', orderId)
      .order('changed_at', { ascending: true });
    if (error) throw error;
    return data!;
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

    const customer = await newAccount();
    token = customer.token;
    customerAuthId = customer.id;
    const { data: row } = await db
      .from('customers')
      .select('id')
      .eq('email', customer.email)
      .single();
    customerId = row!.id;

    const admin = await newAccount();
    adminAuthId = admin.id;
    await db.auth.admin.updateUserById(admin.id, { app_metadata: { role: 'super_admin' } });
    await db.from('staff_users').insert({
      auth_user_id: admin.id,
      role_id: 'super_admin',
      full_name: STAFF_NAME,
      email: admin.email,
    });
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const { data: session } = await anon.auth.signInWithPassword({
      email: admin.email,
      password: PASSWORD,
    });
    adminToken = session.session!.access_token;
  });

  afterAll(async () => {
    for (const id of orderIds) {
      await db.from('order_cancellation_requests').delete().eq('order_id', id);
      await db.from('orders').delete().eq('id', id);
    }
    await db.from('staff_users').delete().eq('auth_user_id', adminAuthId);
    for (const id of userIds) {
      await db.auth.admin.deleteUser(id);
    }
    await app.close();
  });

  it('records the initial status on insert as the ordering customer', async () => {
    const id = await seedOrder('pending_payment');
    const rows = await historyRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      from_status: null,
      to_status: 'pending_payment',
      actor_type: 'customer',
      actor_id: customerAuthId,
    });
  });

  it('records a write with no actor set as system, and skips no-op updates', async () => {
    const id = await seedOrder('pending_payment');
    // What a payment webhook does: a plain service-role update.
    await db.from('orders').update({ status: 'received' }).eq('id', id);
    // Touching other columns does not add a row.
    await db.from('orders').update({ notes: 'unrelated' }).eq('id', id);
    await db.from('orders').update({ status: 'received' }).eq('id', id);

    const rows = await historyRows(id);
    expect(rows.map((r) => r.to_status)).toEqual(['pending_payment', 'received']);
    expect(rows[1]).toMatchObject({
      from_status: 'pending_payment',
      actor_type: 'system',
      actor_id: null,
    });
  });

  it('received → processing → dispatched: tracking shows three distinct real timestamps (accept)', async () => {
    const id = await seedOrder('received', 'cod');
    await sleep(20);
    await request(app.getHttpServer())
      .patch(`/api/admin/orders/${id}/status`)
      .set(auth(adminToken))
      .send({ status: 'processing', note: 'Lenses cut' })
      .expect(200);
    await sleep(20);
    await request(app.getHttpServer())
      .patch(`/api/admin/orders/${id}/status`)
      .set(auth(adminToken))
      .send({ status: 'dispatched' })
      .expect(200);

    const res = await request(app.getHttpServer())
      .get(`/api/orders/${id}/tracking`)
      .set(auth(token))
      .expect(200);

    const byKey = Object.fromEntries(
      (res.body.stages as { key: string; at: string | null }[]).map((s) => [s.key, s]),
    );
    const stamps = [byKey.received.at, byKey.processing.at, byKey.dispatched.at];
    for (const at of stamps) expect(typeof at).toBe('string');
    expect(new Set(stamps).size).toBe(3);
    const times = stamps.map((s) => Date.parse(s as string));
    expect(times[0]).toBeLessThan(times[1]);
    expect(times[1]).toBeLessThan(times[2]);
    expect(byKey.delivered.at).toBeNull();

    expect(res.body.history.map((h: { status: string }) => h.status)).toEqual([
      'received',
      'processing',
      'dispatched',
    ]);
    // The customer view carries status and time only — nothing about who.
    expect(Object.keys(res.body.history[0]).sort()).toEqual(['at', 'status']);

    const rows = await historyRows(id);
    expect(rows[1]).toMatchObject({
      to_status: 'processing',
      actor_type: 'staff',
      actor_id: adminAuthId,
      note: 'Lenses cut',
    });
  });

  it('admin order detail returns the history with the staff name', async () => {
    const id = await seedOrder('received', 'cod');
    await request(app.getHttpServer())
      .patch(`/api/admin/orders/${id}/status`)
      .set(auth(adminToken))
      .send({ status: 'processing' })
      .expect(200);

    const res = await request(app.getHttpServer())
      .get(`/api/admin/orders/${id}`)
      .set(auth(adminToken))
      .expect(200);

    const history = res.body.statusHistory as {
      fromStatus: string | null;
      status: string;
      at: string;
      actorType: string;
      actorName: string | null;
    }[];
    expect(history.map((h) => h.status)).toEqual(['received', 'processing']);
    expect(history[0]).toMatchObject({ fromStatus: null, actorType: 'customer' });
    expect(history[1]).toMatchObject({
      fromStatus: 'received',
      actorType: 'staff',
      actorName: STAFF_NAME,
    });
  });

  it('records an admin cancellation as staff, and tracking stays dateless for stages', async () => {
    const id = await seedOrder('received', 'cod');
    await db.from('orders').update({ payment_status: 'pending' }).eq('id', id);
    await request(app.getHttpServer())
      .patch(`/api/admin/orders/${id}/cancel`)
      .set(auth(adminToken))
      .send({ reason: 'Customer called to cancel.' })
      .expect(200);

    const rows = await historyRows(id);
    expect(rows.map((r) => r.to_status)).toEqual(['received', 'cancelled']);
    expect(rows[1]).toMatchObject({ actor_type: 'staff', actor_id: adminAuthId });

    const res = await request(app.getHttpServer())
      .get(`/api/orders/${id}/tracking`)
      .set(auth(token))
      .expect(200);
    expect(res.body.cancelled).toBe(true);
    for (const stage of res.body.stages as { at: string | null }[]) {
      expect(stage.at).toBeNull();
    }
    expect(res.body.history.at(-1).status).toBe('cancelled');
  });

  it('still answers 409 when the order moved under the admin', async () => {
    const id = await seedOrder('received', 'cod');
    // Simulate the race: the API validates received → processing, but the
    // conditional write inside admin_set_order_status sees another status.
    const { data, error } = await db.rpc('admin_set_order_status', {
      p_order_id: id,
      p_expected: 'processing',
      p_next: 'dispatched',
      p_notes: null,
      p_actor_id: adminAuthId,
    });
    expect(error).toBeNull();
    expect(data).toBe(false);
    expect((await historyRows(id)).map((r) => r.to_status)).toEqual(['received']);
  });

  it('is service-role only: a customer token cannot read the table directly', async () => {
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      {
        auth: { persistSession: false },
        global: { headers: { Authorization: `Bearer ${token}` } },
      },
    );
    const { data } = await anon.from('order_status_history').select('id').limit(1);
    expect(data ?? []).toHaveLength(0);
  });
});
