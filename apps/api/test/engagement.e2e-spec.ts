import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';

/**
 * SPEC-12 D, content and engagement, against the real database:
 * testimonials (public read of active rows, `content.write` CRUD, audit log),
 * newsletter (idempotent sign-up with one answer for every case, unsubscribe
 * by token, 5/hour per caller, admin list + CSV with `newsletter.read`) and
 * the WhatsApp support number (`GET /support/contact`, the mobile contract).
 *
 * Anonymous newsletter calls each carry a random X-Forwarded-For address: the
 * throttler's counters live in Postgres (P-02), so a fixed address would carry
 * one run's sign-ups into the next run's hourly bucket.
 */
jest.setTimeout(90_000);

describe('Content and engagement (e2e)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  let marketing: string;
  let branchStaff: string;
  let customer: string;

  const runId = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const PASSWORD = 'TestPassword123!';
  const userIds: string[] = [];
  const testimonialIds: string[] = [];
  const emailPrefix = `newsletter-e2e-${runId}`;
  let originalWhatsapp: unknown;

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const randomIp = () =>
    `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}`;

  async function account(role: string | null): Promise<string> {
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const email = `engagement-e2e-${runId}-${Math.floor(Math.random() * 1e6)}@optex-test.local`;
    const { data, error } = await anon.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    if (!role) return data.session!.access_token;
    await db.auth.admin.updateUserById(data.user!.id, { app_metadata: { role } });
    const { data: session, error: signInError } = await anon.auth.signInWithPassword({
      email,
      password: PASSWORD,
    });
    if (signInError) throw signInError;
    return session.session!.access_token;
  }

  async function subscriberRows(email: string) {
    const { data, error } = await db
      .from('newsletter_subscribers')
      .select('id, email, unsubscribed_at, unsubscribe_token, consent_at, source')
      .eq('email', email.toLowerCase());
    if (error) throw error;
    return data ?? [];
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication<NestExpressApplication>();
    app.setGlobalPrefix('api');
    // Mirrors main.ts, so the throttler sees the forwarded address.
    (app as NestExpressApplication).set('trust proxy', 1);
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    db = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_SERVICE_ROLE_KEY as string,
      { auth: { persistSession: false } },
    );

    const { data: setting } = await db
      .from('app_settings')
      .select('value')
      .eq('key', 'support.whatsapp_number')
      .maybeSingle();
    originalWhatsapp = setting?.value ?? '';

    [marketing, branchStaff, customer] = await Promise.all([
      account('marketing'),
      account('branch_staff'),
      account(null),
    ]);
  });

  afterAll(async () => {
    if (testimonialIds.length) await db.from('testimonials').delete().in('id', testimonialIds);
    await db.from('newsletter_subscribers').delete().like('email', `${emailPrefix}%`);
    await db
      .from('app_settings')
      .update({ value: originalWhatsapp })
      .eq('key', 'support.whatsapp_number');
    for (const id of userIds) await db.auth.admin.deleteUser(id);
    await app.close();
  });

  // ── Testimonials ───────────────────────────────────────────────────────────

  describe('testimonials', () => {
    it('refuses the admin routes without content.write', async () => {
      await http().get('/api/admin/testimonials').expect(401);
      await http().get('/api/admin/testimonials').set(auth(customer)).expect(403);
      await http()
        .post('/api/admin/testimonials')
        .set(auth(branchStaff))
        .send({ name: 'X', quote: 'Y' })
        .expect(403);
    });

    it('validates rating and photo URL', async () => {
      await http()
        .post('/api/admin/testimonials')
        .set(auth(marketing))
        .send({ name: 'Bad', quote: 'Rating', rating: 6 })
        .expect(400);
      await http()
        .post('/api/admin/testimonials')
        .set(auth(marketing))
        .send({ name: 'Bad', quote: 'Photo', photoUrl: 'javascript:alert(1)' })
        .expect(400);
      await http()
        .post('/api/admin/testimonials')
        .set(auth(marketing))
        .send({ name: '   ', quote: 'Blank name' })
        .expect(400);
    });

    it('creates, lists active rows publicly in order, edits and deletes (audit-logged)', async () => {
      const second = await http()
        .post('/api/admin/testimonials')
        .set(auth(marketing))
        .send({
          name: `E2E Second ${runId}`,
          location: 'Nairobi',
          quote: 'Shown second.',
          rating: 4,
          sortOrder: -9000,
          photoUrl: '/testimonials/e2e.webp',
        })
        .expect(201);
      testimonialIds.push(second.body.id);
      const first = await http()
        .post('/api/admin/testimonials')
        .set(auth(marketing))
        .send({ name: `E2E First ${runId}`, quote: 'Shown first.', sortOrder: -9001 })
        .expect(201);
      testimonialIds.push(first.body.id);
      expect(first.body).toMatchObject({ rating: 5, active: true, location: null });
      const hidden = await http()
        .post('/api/admin/testimonials')
        .set(auth(marketing))
        .send({ name: `E2E Hidden ${runId}`, quote: 'Never public.', active: false })
        .expect(201);
      testimonialIds.push(hidden.body.id);

      const pub = await http().get('/api/testimonials').expect(200);
      const ids = (pub.body as { id: string }[]).map((t) => t.id);
      expect(ids).not.toContain(hidden.body.id);
      expect(ids.indexOf(first.body.id)).toBeGreaterThanOrEqual(0);
      expect(ids.indexOf(first.body.id)).toBeLessThan(ids.indexOf(second.body.id));
      const shown = pub.body.find((t: { id: string }) => t.id === second.body.id);
      expect(shown).toEqual({
        id: second.body.id,
        name: `E2E Second ${runId}`,
        location: 'Nairobi',
        quote: 'Shown second.',
        rating: 4,
        photoUrl: '/testimonials/e2e.webp',
      });

      const edited = await http()
        .patch(`/api/admin/testimonials/${second.body.id}`)
        .set(auth(marketing))
        .send({ active: false, location: null })
        .expect(200);
      expect(edited.body).toMatchObject({ active: false, location: null });
      const after = await http().get('/api/testimonials').expect(200);
      expect((after.body as { id: string }[]).map((t) => t.id)).not.toContain(second.body.id);

      await http()
        .delete(`/api/admin/testimonials/${hidden.body.id}`)
        .set(auth(marketing))
        .expect(204);
      await http()
        .patch(`/api/admin/testimonials/${hidden.body.id}`)
        .set(auth(marketing))
        .send({ active: true })
        .expect(404);

      const { data: audit } = await db
        .from('audit_log')
        .select('action')
        .eq('resource_type', 'testimonials')
        .in('resource_id', [second.body.id, hidden.body.id]);
      const actions = (audit ?? []).map((a) => a.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'testimonials.create',
          'testimonials.update',
          'testimonials.delete',
        ]),
      );
    });
  });

  // ── Newsletter ─────────────────────────────────────────────────────────────

  describe('newsletter', () => {
    const subscribe = (body: object, ip = randomIp()) =>
      http().post('/api/newsletter').set('X-Forwarded-For', ip).send(body);

    it('gives the same answer for a new and an existing address, and keeps one row', async () => {
      const email = `${emailPrefix}-a@optex-test.local`;
      const first = await subscribe({ email }).expect(200);
      const again = await subscribe({ email: `  ${email.toUpperCase()} ` }).expect(200);
      expect(first.body).toEqual({ ok: true });
      expect(again.body).toEqual(first.body);
      const rows = await subscriberRows(email);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ email, unsubscribed_at: null, source: 'web_footer' });
      expect(rows[0].unsubscribe_token).toMatch(/^[0-9a-f]{64}$/);
    });

    it('rejects an invalid email or source', async () => {
      await subscribe({ email: 'not-an-email' }).expect(400);
      await subscribe({ email: `${emailPrefix}-x@optex-test.local`, source: 'spam' }).expect(400);
    });

    it('unsubscribes by token, idempotently, and re-subscribing re-activates', async () => {
      const email = `${emailPrefix}-b@optex-test.local`;
      await subscribe({ email, source: 'mobile_app' }).expect(200);
      const [row] = await subscriberRows(email);

      await http()
        .get('/api/newsletter/unsubscribe')
        .query({ token: row.unsubscribe_token })
        .expect(200, { ok: true });
      const [unsub] = await subscriberRows(email);
      expect(unsub.unsubscribed_at).not.toBeNull();
      await http()
        .get('/api/newsletter/unsubscribe')
        .query({ token: row.unsubscribe_token })
        .expect(200, { ok: true });

      await http()
        .get('/api/newsletter/unsubscribe')
        .query({ token: 'f'.repeat(64) })
        .expect(404);
      await http().get('/api/newsletter/unsubscribe').query({ token: 'nope' }).expect(404);
      await http().get('/api/newsletter/unsubscribe').expect(400);

      await subscribe({ email }).expect(200, { ok: true });
      const [back] = await subscriberRows(email);
      expect(back.unsubscribed_at).toBeNull();
      expect(new Date(back.consent_at).getTime()).toBeGreaterThan(
        new Date(row.consent_at).getTime(),
      );
    });

    it('allows 5 sign-ups per hour per caller', async () => {
      const ip = randomIp();
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const res = await subscribe({ email: `${emailPrefix}-rl${i}@optex-test.local` }, ip);
        statuses.push(res.status);
      }
      expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    });

    it('lists and exports subscribers for newsletter.read only', async () => {
      await http().get('/api/admin/newsletter-subscribers').set(auth(branchStaff)).expect(403);
      await http().get('/api/admin/newsletter-subscribers/export').set(auth(customer)).expect(403);

      const active = await http()
        .get('/api/admin/newsletter-subscribers')
        .query({ search: emailPrefix, status: 'all', pageSize: 100 })
        .set(auth(marketing))
        .expect(200);
      expect(active.body.total).toBeGreaterThanOrEqual(7);
      expect(active.body.data[0]).not.toHaveProperty('unsubscribeToken');
      expect(Object.keys(active.body.data[0]).sort()).toEqual(
        ['consentAt', 'createdAt', 'email', 'id', 'source', 'unsubscribedAt'].sort(),
      );

      const unsubscribed = await http()
        .get('/api/admin/newsletter-subscribers')
        .query({ search: emailPrefix, status: 'unsubscribed' })
        .set(auth(marketing))
        .expect(200);
      expect(unsubscribed.body.total).toBe(0);

      const csv = await http()
        .get('/api/admin/newsletter-subscribers/export')
        .query({ search: `${emailPrefix}-a` })
        .set(auth(marketing))
        .expect(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text.charCodeAt(0)).toBe(0xfeff);
      const lines = csv.text.slice(1).trim().split('\r\n');
      expect(lines[0]).toBe('email,status,source,consent_at,unsubscribed_at,created_at');
      expect(lines).toHaveLength(2);
      expect(lines[1]).toContain(`${emailPrefix}-a@optex-test.local,active,web_footer`);
      const [row] = await subscriberRows(`${emailPrefix}-a@optex-test.local`);
      expect(csv.text).not.toContain(row.unsubscribe_token);
    });
  });

  // ── Support contact ────────────────────────────────────────────────────────

  describe('support contact (WhatsApp)', () => {
    it('normalises, publishes and clears the number; content.write only', async () => {
      await http()
        .put('/api/admin/support/contact')
        .set(auth(branchStaff))
        .send({ whatsappNumber: '0712345678' })
        .expect(403);
      const bad = await http()
        .put('/api/admin/support/contact')
        .set(auth(marketing))
        .send({ whatsappNumber: 'call me' });
      expect(bad.status).toBe(400);
      expect(bad.body.message).toMatch(/valid phone number/);

      const set = await http()
        .put('/api/admin/support/contact')
        .set(auth(marketing))
        .send({ whatsappNumber: '0712 345 678' })
        .expect(200);
      expect(set.body).toEqual({ whatsappNumber: '254712345678' });
      await http().get('/api/support/contact').expect(200, { whatsappNumber: '254712345678' });

      await http()
        .put('/api/admin/support/contact')
        .set(auth(marketing))
        .send({ whatsappNumber: null })
        .expect(200, { whatsappNumber: null });
      await http().get('/api/support/contact').expect(200, { whatsappNumber: null });

      const { data: audit } = await db
        .from('audit_log')
        .select('action')
        .eq('action', 'support_contact.update')
        .limit(1);
      expect(audit?.length).toBe(1);
    });
  });
});
