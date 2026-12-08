import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';
import { CustomerNotificationsService } from '../src/modules/customer-notifications/customer-notifications.service';
import { BroadcastService } from '../src/modules/messaging/broadcast.service';
import { NotificationTemplatesService } from '../src/modules/notifications/templates/notification-templates.service';
import { templatePairs } from '../src/modules/notifications/templates/template-registry';
import { FcmService, type FcmSendResult } from '../src/modules/push/fcm.service';
import type { PushContent } from '../src/modules/push/fcm-message';

/**
 * SPEC-12 E — messaging: editable notification templates and admin push
 * broadcast. Google (FCM) is the one thing faked, with a recorder; the HTTP
 * layer, permissions, database, rate limit and logs are real.
 */
jest.setTimeout(60_000);

describe('Messaging (e2e)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  let templates: NotificationTemplatesService;
  let broadcasts: BroadcastService;
  let notifications: CustomerNotificationsService;

  const runId = `${Date.now()}`;
  const PASSWORD = 'TestPassword123!';
  const userIds: string[] = [];
  const branchIds: string[] = [];
  /** The template this suite edits, restored afterwards. */
  const EDITED = { key: 'appointment.status.completed', channel: 'push' } as const;
  let editedBefore: { subject: string | null; body: string } | null = null;

  const fcm = {
    configured: true,
    sent: [] as Array<{ token: string; content: PushContent }>,
    reset() {
      this.configured = true;
      this.sent = [];
    },
    isConfigured() {
      return this.configured;
    },
    async send(token: string, content: PushContent): Promise<FcmSendResult> {
      this.sent.push({ token, content });
      return { ok: true };
    },
  };

  const anon = () =>
    createClient(process.env.SUPABASE_URL as string, process.env.SUPABASE_ANON_KEY as string, {
      auth: { persistSession: false },
    });

  async function signUp(prefix: string) {
    const email = `${prefix}-${runId}-${Math.floor(Math.random() * 1e6)}@optex-test.local`;
    const client = anon();
    const { data, error } = await client.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    return { client, email, userId: data.user!.id, token: data.session!.access_token };
  }

  async function staff(role: string): Promise<{ token: string; userId: string }> {
    const u = await signUp(`messaging-${role}`);
    await db.auth.admin.updateUserById(u.userId, { app_metadata: { role } });
    const { data, error } = await u.client.auth.signInWithPassword({
      email: u.email,
      password: PASSWORD,
    });
    if (error) throw error;
    return { token: data.session!.access_token, userId: u.userId };
  }

  async function customer(): Promise<{ customerId: string; token: string }> {
    const u = await signUp('messaging-customer');
    const { data, error } = await db
      .from('customers')
      .select('id')
      .eq('auth_user_id', u.userId)
      .single();
    if (error) throw error;
    return { customerId: (data as { id: string }).id, token: u.token };
  }

  async function device(customerId: string, name: string, muted: string[] = []): Promise<string> {
    const token = `msg-${runId}-${name}-`.padEnd(40, 'x');
    const { error } = await db.from('device_tokens').insert({
      customer_id: customerId,
      token,
      platform: 'android',
      muted_categories: muted,
    });
    if (error) throw error;
    return token;
  }

  let marketing: string;
  let superAdmin: string;
  let branchStaff: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FcmService)
      .useValue(fcm)
      .compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    db = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_SERVICE_ROLE_KEY as string,
      { auth: { persistSession: false } },
    );
    templates = app.get(NotificationTemplatesService);
    broadcasts = app.get(BroadcastService);
    notifications = app.get(CustomerNotificationsService);

    marketing = (await staff('marketing')).token;
    superAdmin = (await staff('super_admin')).token;
    branchStaff = (await staff('branch_staff')).token;

    const { data } = await db
      .from('notification_templates')
      .select('subject, body')
      .eq('key', EDITED.key)
      .eq('channel', EDITED.channel)
      .maybeSingle();
    editedBefore = data as typeof editedBefore;
  });

  beforeEach(() => fcm.reset());

  afterAll(async () => {
    if (editedBefore) {
      await db
        .from('notification_templates')
        .update({ ...editedBefore, updated_by: null })
        .eq('key', EDITED.key)
        .eq('channel', EDITED.channel);
    }
    templates.invalidate();
    await broadcasts.idle();
    await db
      .from('notification_log')
      .delete()
      .like('recipient', 'broadcast:%')
      .like('subject', `msg-e2e-${runId}%`);
    await db.from('notification_broadcasts').delete().like('title', `msg-e2e-${runId}%`);
    await db.from('device_tokens').delete().like('token', `msg-${runId}-%`);
    for (const id of branchIds) await db.from('branches').delete().eq('id', id);
    for (const id of userIds) await db.auth.admin.deleteUser(id);
    await app.close();
  });

  // ── Templates ──────────────────────────────────────────────────────────────

  describe('templates', () => {
    const url = '/api/admin/notification-templates';
    const put = (token: string, body: Record<string, unknown>) =>
      request(app.getHttpServer())
        .put(`${url}/${EDITED.key}/${EDITED.channel}`)
        .set(auth(token))
        .send(body);

    it('is limited to notifications.templates (Super Admin, Marketing)', async () => {
      await request(app.getHttpServer()).get(url).expect(401);
      await request(app.getHttpServer()).get(url).set(auth(branchStaff)).expect(403);
      await put(branchStaff, { subject: 'x', body: 'y' }).expect(403);
      await request(app.getHttpServer()).get(url).set(auth(superAdmin)).expect(200);
    });

    it('lists every built-in (key, channel), seeded from the hard-coded text', async () => {
      const res = await request(app.getHttpServer()).get(url).set(auth(marketing)).expect(200);
      const list = res.body as Array<Record<string, unknown>>;
      expect(list.map((t) => `${t.key}:${t.channel}`)).toEqual(
        templatePairs().map((p) => `${p.key}:${p.channel}`),
      );
      const sms = list.find((t) => t.key === 'order.confirmation' && t.channel === 'sms')!;
      expect(sms.body).toBe(sms.defaultBody);
      expect(sms.variables).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: 'order_number' })]),
      );
      const { count } = await db
        .from('notification_templates')
        .select('key', { count: 'exact', head: true });
      expect(count).toBeGreaterThanOrEqual(templatePairs().length);
    });

    it('refuses an unknown variable', async () => {
      const res = await put(marketing, { subject: 'Done', body: 'Thanks {{first_name}}' }).expect(
        400,
      );
      expect(res.body.code).toBe('TEMPLATE_INVALID');
      expect(res.body.message).toContain('{{first_name}}');
    });

    it('refuses an SMS longer than 459 characters', async () => {
      const res = await request(app.getHttpServer())
        .put(`${url}/order.status.dispatched/sms`)
        .set(auth(marketing))
        .send({ body: `Optex: {{order_number}} ${'x'.repeat(450)}` })
        .expect(400);
      expect(res.body.message).toContain('459');
    });

    it('404s an unknown key or a channel the key does not have', async () => {
      await request(app.getHttpServer())
        .put(`${url}/no.such/sms`)
        .set(auth(marketing))
        .send({ body: 'x' })
        .expect(404);
      await request(app.getHttpServer())
        .put(`${url}/order.placed/sms`)
        .set(auth(marketing))
        .send({ body: 'x' })
        .expect(404);
    });

    it('previews a draft with sample data, escaping email values', async () => {
      const res = await request(app.getHttpServer())
        .post(`${url}/order.cancellation.direct/email/preview`)
        .set(auth(marketing))
        .send({ subject: 'Cancelled {{order_number}}', body: '<p>{{order_number}}{{reason}}</p>' })
        .expect(200);
      expect(res.body.subject).toBe('Cancelled OPX-20261209-0042');
      expect(res.body.body).toBe('<p>OPX-20261209-0042 The frame is out of stock.</p>');
      expect(res.body.problems).toEqual([]);

      const sms = await request(app.getHttpServer())
        .post(`${url}/order.status.dispatched/sms/preview`)
        .set(auth(marketing))
        .send({ body: 'x'.repeat(200) })
        .expect(200);
      expect(sms.body.segments).toBe(2);
    });

    it('saves, audit-logs, and the next notification uses the new text', async () => {
      const subject = 'All done ✔';
      const body = 'Thanks for visiting — see you next time.';
      const res = await put(marketing, { subject, body }).expect(200);
      expect(res.body).toMatchObject({ subject, body, customised: true });

      const { data: audit } = await db
        .from('audit_log')
        .select('action, resource_id')
        .eq('action', 'notification_templates.update')
        .eq('resource_id', `${EDITED.key}:${EDITED.channel}`)
        .order('created_at', { ascending: false })
        .limit(1);
      expect(audit).toHaveLength(1);

      const c = await customer();
      await notifications.notifyTemplate(
        c.customerId,
        'appointment',
        EDITED.key,
        {},
        '/appointments',
      );
      const { data: feed } = await db
        .from('customer_notifications')
        .select('title, body')
        .eq('customer_id', c.customerId);
      expect(feed).toEqual([{ title: subject, body }]);
    });

    it('falls back to the built-in text when the row is gone', async () => {
      await db
        .from('notification_templates')
        .delete()
        .eq('key', EDITED.key)
        .eq('channel', EDITED.channel);
      templates.invalidate();
      const msg = await templates.render(EDITED.key, EDITED.channel, {});
      expect(msg.subject).toBe('Appointment completed');
      // Put the row back for the restore in afterAll.
      if (editedBefore) {
        await db.from('notification_templates').insert({ ...EDITED, ...editedBefore });
      }
    });
  });

  // ── Broadcast ──────────────────────────────────────────────────────────────

  describe('broadcast', () => {
    const url = '/api/admin/notifications/broadcast';
    const send = (token: string, body: Record<string, unknown>) =>
      request(app.getHttpServer()).post(url).set(auth(token)).send(body);
    const title = (n: string) => `msg-e2e-${runId} ${n}`;

    /** Rate-limit slot: only this suite broadcasts, so clear its own recent rows. */
    const clearSlot = async () => {
      await broadcasts.idle();
      await db
        .from('notification_broadcasts')
        .delete()
        .gte('created_at', new Date(Date.now() - 15 * 60_000).toISOString());
    };

    let branchId: string;
    let inBranch: string;
    let inBranchMuted: string;
    let elsewhere: string;

    beforeAll(async () => {
      const { data: branch, error } = await db
        .from('branches')
        .insert({ slug: `msg-e2e-${runId}`, name: `Messaging e2e ${runId}`, is_active: false })
        .select('id')
        .single();
      if (error) throw error;
      branchId = (branch as { id: string }).id;
      branchIds.push(branchId);

      const a = await customer();
      const b = await customer();
      const c = await customer();
      for (const cust of [a, b]) {
        const { error: apptErr } = await db.from('appointments').insert({
          customer_id: cust.customerId,
          branch_id: branchId,
          type: 'eye_test',
          scheduled_at: '2099-01-05T07:00:00Z',
          status: 'cancelled',
        });
        if (apptErr) throw apptErr;
      }
      inBranch = await device(a.customerId, 'a');
      inBranchMuted = await device(b.customerId, 'b', ['offer']);
      elsewhere = await device(c.customerId, 'c');
    });

    afterAll(async () => {
      await db.from('appointments').delete().eq('branch_id', branchId);
    });

    it('is limited to notifications.broadcast (Super Admin, Marketing)', async () => {
      await request(app.getHttpServer()).post(url).send({}).expect(401);
      await send(branchStaff, { title: 'x', body: 'y', audience: 'all' }).expect(403);
      await request(app.getHttpServer())
        .get('/api/admin/notifications/broadcasts')
        .set(auth(branchStaff))
        .expect(403);
    });

    it('validates the link and the audience', async () => {
      await send(marketing, {
        title: 'x',
        body: 'y',
        audience: 'all',
        link: 'https://evil.example',
      }).expect(400);
      await send(marketing, { title: 'x', body: 'y', audience: 'branch' }).expect(400);
      await send(marketing, { title: 'x', body: 'y', audience: 'everyone' }).expect(400);
      await send(marketing, { title: 'x'.repeat(101), body: 'y', audience: 'all' }).expect(400);
    });

    it('answers 503 with a clear message when FCM is not configured', async () => {
      await clearSlot();
      fcm.configured = false;
      const res = await send(marketing, { title: title('503'), body: 'b', audience: 'all' }).expect(
        503,
      );
      expect(res.body.code).toBe('PUSH_NOT_CONFIGURED');
      expect(res.body.message).toMatch(/not configured/);
      const { count } = await db
        .from('notification_broadcasts')
        .select('id', { count: 'exact', head: true })
        .eq('title', title('503'));
      expect(count).toBe(0);
    });

    it('sends to a branch’s customers, skips muted devices, logs in a terminal status', async () => {
      await clearSlot();
      const res = await send(marketing, {
        title: title('branch'),
        body: 'Free eye test this week',
        link: '/offers',
        audience: 'branch',
        branchId,
      }).expect(202);
      expect(res.body).toMatchObject({ audience: 'branch', branchId, link: '/offers' });
      await broadcasts.idle();

      const tokens = fcm.sent.map((s) => s.token);
      expect(tokens).toEqual([inBranch]);
      expect(tokens).not.toContain(inBranchMuted);
      expect(tokens).not.toContain(elsewhere);
      expect(fcm.sent[0].content).toMatchObject({
        category: 'offer',
        title: title('branch'),
        link: '/offers',
      });

      const done = await broadcasts.get(res.body.id);
      expect(done).toMatchObject({ status: 'sent', devicesAttempted: 1, devicesDelivered: 1 });

      const { data: log } = await db
        .from('notification_log')
        .select('channel, status, next_retry_at, attempts')
        .eq('recipient', `broadcast:${res.body.id}`);
      expect(log).toEqual([{ channel: 'push', status: 'sent', next_retry_at: null, attempts: 1 }]);
    });

    it('allows one broadcast per 10 minutes', async () => {
      const res = await send(superAdmin, {
        title: title('again'),
        body: 'b',
        audience: 'all',
      }).expect(429);
      expect(res.body.code).toBe('BROADCAST_RATE_LIMITED');
      expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
    });

    it('sends to every app user except muted ones', async () => {
      await clearSlot();
      const res = await send(superAdmin, {
        title: title('all'),
        body: 'Hello',
        audience: 'all',
      }).expect(202);
      await broadcasts.idle();
      const tokens = fcm.sent.map((s) => s.token);
      expect(tokens).toEqual(expect.arrayContaining([inBranch, elsewhere]));
      expect(tokens).not.toContain(inBranchMuted);

      const list = await request(app.getHttpServer())
        .get('/api/admin/notifications/broadcasts')
        .set(auth(marketing))
        .expect(200);
      expect(list.body[0]).toMatchObject({ id: res.body.id, status: 'sent' });

      const { data: audit } = await db
        .from('audit_log')
        .select('action')
        .eq('action', 'notifications.broadcast')
        .eq('resource_id', res.body.id);
      expect(audit).toHaveLength(1);
    });

    it('records an audience with no devices as abandoned, never retryable', async () => {
      await clearSlot();
      const { data: empty } = await db
        .from('branches')
        .insert({ slug: `msg-e2e-empty-${runId}`, name: `Empty ${runId}`, is_active: false })
        .select('id')
        .single();
      branchIds.push((empty as { id: string }).id);
      const res = await send(marketing, {
        title: title('empty'),
        body: 'Nobody',
        audience: 'branch',
        branchId: (empty as { id: string }).id,
      }).expect(202);
      await broadcasts.idle();
      expect(fcm.sent).toEqual([]);
      const { data: log } = await db
        .from('notification_log')
        .select('status, next_retry_at')
        .eq('recipient', `broadcast:${res.body.id}`);
      expect(log).toEqual([{ status: 'abandoned', next_retry_at: null }]);
      await clearSlot();
    });
  });
});
