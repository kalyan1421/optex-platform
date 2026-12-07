import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Read by ConfigService at module init; real env vars win over `.env`.
process.env.PAYMENTS_MODE = 'mock';
process.env.PAYMENT_INIT_RATE_LIMIT = '10000';

import { AppModule } from '../src/app.module';
import { OrderExpiryJob } from '../src/modules/cron/order-expiry.job';

/**
 * Launch-readiness contracts end to end against the real database:
 * C2 config, C3/C9 mock payments with only a customer bearer token, C5 expiry
 * and ORDER_NOT_PAYABLE, C1 account deletion, `paymentReference`, and
 * `/api/health/ready`.
 */
jest.setTimeout(90_000);

describe('Launch readiness (e2e)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  let owner: { id: string; token: string; customerId: string };
  let other: { id: string; token: string; customerId: string };

  const runId = `${Date.now()}`;
  const userIds: string[] = [];
  const orderIds: string[] = [];
  const PASSWORD = 'TestPassword123!';

  async function newAccount() {
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const email = `launch-e2e-${runId}-${Math.floor(Math.random() * 1e6)}@optex-test.local`;
    const { data, error } = await anon.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    const { data: customer, error: cErr } = await db
      .from('customers')
      .select('id')
      .eq('auth_user_id', data.user!.id)
      .single();
    if (cErr) throw cErr;
    return { id: data.user!.id, token: data.session!.access_token, customerId: customer!.id };
  }

  async function seedOrder(
    tag: string,
    customerId: string,
    extra: Record<string, unknown> = {},
  ): Promise<string> {
    const { data, error } = await db
      .from('orders')
      .insert({
        customer_id: customerId,
        order_number: `E2E-LR-${runId}-${tag}`,
        subtotal_kes: 1000,
        vat_kes: 160,
        shipping_kes: 0,
        total_kes: 1160,
        status: 'pending_payment',
        payment_status: 'pending',
        payment_method: 'mpesa',
        shipping: {},
        ...extra,
      })
      .select('id')
      .single();
    if (error) throw error;
    orderIds.push(data!.id);
    return data!.id;
  }

  const http = () => request(app.getHttpServer());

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
    owner = await newAccount();
    other = await newAccount();
  });

  afterAll(async () => {
    for (const id of orderIds) {
      await db.from('payment_attempt_claims').delete().eq('order_id', id);
      await db.from('mpesa_transactions').delete().eq('order_id', id);
      await db.from('pesapal_transactions').delete().eq('order_id', id);
      await db.from('orders').delete().eq('id', id);
    }
    for (const id of userIds) await db.auth.admin.deleteUser(id);
    await app.close();
  });

  it('GET /api/payments/config is public and reports mock mode, cash on delivery first', async () => {
    const res = await http().get('/api/payments/config').expect(200);
    expect(res.body).toEqual({
      mode: 'mock',
      methods: ['cod', 'mpesa', 'pesapal'],
      promoCodes: expect.any(Boolean),
    });
  });

  it('GET /api/health/ready answers 200 when the database is reachable', async () => {
    const res = await http().get('/api/health/ready').expect(200);
    expect(res.body).toMatchObject({ status: 'ready', checks: { database: 'ok' } });
  });

  describe('mock M-Pesa settled from the test screen (C9)', () => {
    let orderId: string;
    let reference: string;

    it('push returns a mock CheckoutRequestID without contacting Daraja', async () => {
      orderId = await seedOrder('mock-mpesa', owner.customerId);
      const res = await http()
        .post('/api/payments/mpesa/stk-push')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ orderId, phone: '0712345678' })
        .expect(201);
      reference = res.body.checkoutRequestId;
      expect(reference).toMatch(/^ws_MOCK_/);
    });

    it('another customer cannot settle it (403, like every other payment route)', async () => {
      await http()
        .post('/api/payments/mock/complete')
        .set('Authorization', `Bearer ${other.token}`)
        .send({ reference, outcome: 'success' })
        .expect(403);
    });

    it('the owner settles it with only their bearer token, through the normal credit path', async () => {
      const res = await http()
        .post('/api/payments/mock/complete')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ reference, outcome: 'success' })
        .expect(200);
      expect(res.body).toMatchObject({ provider: 'mpesa', orderId, paid: true });

      const detail = await http()
        .get(`/api/orders/${orderId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(200);
      expect(detail.body).toMatchObject({ paymentStatus: 'paid', status: 'processing' });
      expect(detail.body.paymentReference).toMatch(/^MOCK[0-9A-F]{8}$/);
      expect(detail.body.expiresAt).toBeNull();
    });

    it('paying it again answers 409 ORDER_NOT_PAYABLE (C5/C7)', async () => {
      const res = await http()
        .post('/api/payments/mpesa/stk-push')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ orderId, phone: '0712345678' })
        .expect(409);
      expect(res.body.code).toBe('ORDER_NOT_PAYABLE');
    });
  });

  it('mock Pesapal redirects to the storefront test screen and can be failed', async () => {
    const orderId = await seedOrder('mock-pesapal', owner.customerId, {
      payment_method: 'pesapal',
    });
    const init = await http()
      .post('/api/payments/pesapal/initiate')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ orderId })
      .expect(201);
    const url = new URL(init.body.redirectUrl);
    expect(url.pathname).toBe('/payment/test');
    expect(url.searchParams.get('method')).toBe('pesapal');
    const ref = url.searchParams.get('ref')!;
    expect(ref).toMatch(/^MOCK-/);

    const res = await http()
      .post('/api/payments/mock/complete')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reference: ref, outcome: 'failure' })
      .expect(200);
    expect(res.body).toMatchObject({ provider: 'pesapal', paid: false });
  });

  it('the expiry cron cancels a stale unpaid order but never a COD order (C5/C8)', async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
    const stale = await seedOrder('stale', owner.customerId, { created_at: twoHoursAgo });
    const fresh = await seedOrder('fresh', owner.customerId);
    const cod = await seedOrder('cod', owner.customerId, {
      created_at: twoHoursAgo,
      status: 'received',
      payment_method: 'cod',
    });

    await app.get(OrderExpiryJob).expireDue();

    const { data } = await db.from('orders').select('id, status').in('id', [stale, fresh, cod]);
    const status = Object.fromEntries((data ?? []).map((o) => [o.id, o.status]));
    expect(status[stale]).toBe('cancelled');
    expect(status[fresh]).toBe('pending_payment');
    expect(status[cod]).toBe('received');
  });

  describe('account deletion (C1)', () => {
    it('refuses while an order is open: 409 OPEN_ORDERS', async () => {
      const account = await newAccount();
      await seedOrder('open', account.customerId);
      const res = await http()
        .post('/api/me/delete')
        .set('Authorization', `Bearer ${account.token}`)
        .send({ confirm: true })
        .expect(409);
      expect(res.body.code).toBe('OPEN_ORDERS');
    });

    it('requires confirm: true', async () => {
      await http()
        .post('/api/me/delete')
        .set('Authorization', `Bearer ${other.token}`)
        .send({})
        .expect(400);
    });

    it('anonymises the customer, keeps paid orders, and deletes the auth user', async () => {
      const account = await newAccount();
      const paid = await seedOrder('kept', account.customerId, {
        status: 'delivered',
        payment_status: 'paid',
        shipping: {
          name: 'Jane Doe',
          phone: '0712345678',
          address: '1 Somewhere Rd',
          city: 'Nairobi',
        },
      });

      await http()
        .post('/api/me/delete')
        .set('Authorization', `Bearer ${account.token}`)
        .send({ confirm: true })
        .expect(204);

      const { data: customer } = await db
        .from('customers')
        .select('full_name, email, phone, auth_user_id, deleted_at')
        .eq('id', account.customerId)
        .single();
      expect(customer).toMatchObject({
        full_name: 'Deleted customer',
        email: null,
        phone: null,
        auth_user_id: null,
      });
      expect(customer!.deleted_at).not.toBeNull();

      const { data: order } = await db
        .from('orders')
        .select('id, shipping')
        .eq('id', paid)
        .single();
      expect(order!.id).toBe(paid);
      expect(order!.shipping).toEqual({ city: 'Nairobi', redacted: true });

      const { data: user } = await db.auth.admin.getUserById(account.id);
      expect(user.user).toBeNull();
    });
  });
});
