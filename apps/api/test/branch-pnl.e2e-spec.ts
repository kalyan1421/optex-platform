import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';

/**
 * SPEC-12 C — branch costs CRUD, branch P&L (0100–0101) and clinic
 * utilisation, end to end against the real database.
 *
 * Every fixture lives on a throwaway branch created here, so the numbers are
 * exact whatever else the database holds. The P&L case is the spec's own
 * acceptance example: KES 1,200,000 capex and KES 100,000 operating profit in
 * one month → ROI 8.3% and break-even in about 12 months.
 */
jest.setTimeout(90_000);

describe('Branch P&L and clinic utilisation (e2e, SPEC-12 C)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  const runId = `${Date.now()}`;
  const PASSWORD = 'TestPassword123!';
  const userIds: string[] = [];
  const orderIds: string[] = [];
  const appointmentIds: string[] = [];
  let branchId: string;
  let customerId: string;
  let doctorId: string;
  let superAdmin: string;
  let accountant: string;
  let branchManager: string;
  let inventoryManager: string;

  // The month before the current one: a complete month for the P&L.
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const FROM = iso(monthStart);
  const TO = iso(monthEnd);
  // A fixed past Monday (no Kenyan public holiday) for utilisation.
  const MONDAY = '2026-11-16';

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function signUp(tag: string) {
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const email = `pnl-e2e-${runId}-${tag}-${Math.floor(Math.random() * 1e6)}@optex-test.local`;
    const { data, error } = await anon.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    return { anon, email, id: data.user!.id };
  }

  async function staff(roleId: string, branch?: string): Promise<string> {
    const { anon, email, id } = await signUp(roleId);
    await db.auth.admin.updateUserById(id, {
      app_metadata: branch ? { role: roleId, branch_id: branch } : { role: roleId },
    });
    const { data, error } = await anon.auth.signInWithPassword({ email, password: PASSWORD });
    if (error) throw error;
    return data.session!.access_token;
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

    const { data: branch, error: bErr } = await db
      .from('branches')
      .insert({
        slug: `pnl-e2e-${runId}`,
        name: `P&L E2E ${runId}`,
        capacity: 2,
        slot_minutes: 30,
        hours: { mon: ['09:00', '12:00'] },
        breaks: {},
      })
      .select('id')
      .single();
    if (bErr) throw bErr;
    branchId = branch!.id;

    const customer = await signUp('customer');
    const { data: c, error: cErr } = await db
      .from('customers')
      .select('id')
      .eq('auth_user_id', customer.id)
      .single();
    if (cErr) throw cErr;
    customerId = c!.id;

    const doctor = await signUp('doctor');
    doctorId = doctor.id;
    const { error: sErr } = await db.from('staff_users').insert({
      auth_user_id: doctorId,
      role_id: 'doctor',
      branch_id: branchId,
      full_name: `Dr PnL ${runId}`,
      email: doctor.email,
    });
    if (sErr) throw sErr;

    [superAdmin, accountant, branchManager, inventoryManager] = await Promise.all([
      staff('super_admin'),
      staff('accountant'),
      staff('branch_manager', branchId),
      staff('inventory_manager'),
    ]);
  });

  afterAll(async () => {
    if (appointmentIds.length) await db.from('appointments').delete().in('id', appointmentIds);
    if (orderIds.length) await db.from('orders').delete().in('id', orderIds);
    if (branchId) {
      await db.from('branch_costs').delete().eq('branch_id', branchId);
      await db.from('optometrist_schedules').delete().eq('branch_id', branchId);
      await db.from('staff_users').delete().eq('branch_id', branchId);
    }
    for (const id of userIds) await db.auth.admin.deleteUser(id);
    if (branchId) await db.from('branches').delete().eq('id', branchId);
    await app.close();
  });

  // ── permissions ────────────────────────────────────────────────────────────

  describe('permission finance.costs', () => {
    it('lets the accountant read costs and the P&L', async () => {
      await http().get('/api/admin/reports/branch-costs').set(auth(accountant)).expect(200);
      await http()
        .get('/api/admin/reports/branches/pnl')
        .query({ from: FROM, to: TO })
        .set(auth(accountant))
        .expect(200);
    });

    it('refuses roles without it (branch manager, inventory manager)', async () => {
      await http().get('/api/admin/reports/branches/pnl').set(auth(branchManager)).expect(403);
      await http()
        .post('/api/admin/reports/branch-costs')
        .set(auth(inventoryManager))
        .send({ branchId, kind: 'capex', category: 'Fit-out', amountKes: 1, incurredOn: FROM })
        .expect(403);
    });
  });

  // ── branch costs CRUD ──────────────────────────────────────────────────────

  describe('branch costs CRUD', () => {
    let costId: string;

    it('rejects recurring capex and an unknown branch', async () => {
      const bad = await http()
        .post('/api/admin/reports/branch-costs')
        .set(auth(superAdmin))
        .send({
          branchId,
          kind: 'capex',
          category: 'Fit-out',
          amountKes: 10,
          incurredOn: FROM,
          recurringMonthly: true,
        })
        .expect(400);
      expect(bad.body.code ?? bad.body.message).toBeDefined();
      await http()
        .post('/api/admin/reports/branch-costs')
        .set(auth(superAdmin))
        .send({
          branchId: '00000000-0000-4000-8000-000000000000',
          kind: 'capex',
          category: 'Fit-out',
          amountKes: 10,
          incurredOn: FROM,
        })
        .expect(400);
    });

    it('creates, edits, lists and deletes a cost, audit-logging each change', async () => {
      const created = await http()
        .post('/api/admin/reports/branch-costs')
        .set(auth(superAdmin))
        .send({ branchId, kind: 'opex', category: 'Temp', amountKes: 500, incurredOn: FROM })
        .expect(201);
      costId = created.body.id;
      expect(created.body).toMatchObject({
        branchId,
        kind: 'opex',
        amountKes: 500,
        recurringMonthly: false,
      });

      const edited = await http()
        .patch(`/api/admin/reports/branch-costs/${costId}`)
        .set(auth(accountant))
        .send({ amountKes: 750, note: '=cmd' })
        .expect(200);
      expect(edited.body.amountKes).toBe(750);

      const list = await http()
        .get('/api/admin/reports/branch-costs')
        .query({ branchId })
        .set(auth(superAdmin))
        .expect(200);
      expect(list.body.map((c: { id: string }) => c.id)).toContain(costId);

      await http()
        .delete(`/api/admin/reports/branch-costs/${costId}`)
        .set(auth(superAdmin))
        .expect(204);
      await http()
        .delete(`/api/admin/reports/branch-costs/${costId}`)
        .set(auth(superAdmin))
        .expect(404);

      const { data: audit } = await db
        .from('audit_log')
        .select('action')
        .eq('resource_id', costId)
        .eq('resource_type', 'branch_costs');
      expect((audit ?? []).map((a) => a.action).sort()).toEqual([
        'branch_cost.create',
        'branch_cost.delete',
        'branch_cost.update',
      ]);
    });
  });

  // ── P&L ────────────────────────────────────────────────────────────────────

  describe('GET /admin/reports/branches/pnl', () => {
    beforeAll(async () => {
      await http()
        .post('/api/admin/reports/branch-costs')
        .set(auth(superAdmin))
        .send({
          branchId,
          kind: 'capex',
          category: 'Fit-out',
          amountKes: 1_200_000,
          incurredOn: FROM,
        })
        .expect(201);
      await http()
        .post('/api/admin/reports/branch-costs')
        .set(auth(superAdmin))
        .send({
          branchId,
          kind: 'opex',
          category: 'Rent',
          amountKes: 50_000,
          incurredOn: FROM,
          recurringMonthly: true,
        })
        .expect(201);

      // Revenue excl. VAT 150,000 (one paid order) and a refunded order that
      // must not count; operating profit = 150,000 − 50,000 rent = 100,000.
      const placed = new Date(`${FROM}T09:00:00+03:00`).toISOString();
      const base = {
        customer_id: customerId,
        branch_id: branchId,
        payment_method: 'mpesa',
        shipping: {},
        shipping_kes: 0,
        refunded_kes: 0,
        created_at: placed,
      };
      const { data, error } = await db
        .from('orders')
        .insert([
          {
            ...base,
            order_number: `E2E-PNL-${runId}-1`,
            subtotal_kes: 150_000,
            vat_kes: 24_000,
            total_kes: 174_000,
            status: 'delivered',
            payment_status: 'paid',
          },
          {
            ...base,
            order_number: `E2E-PNL-${runId}-2`,
            subtotal_kes: 1000,
            vat_kes: 160,
            total_kes: 1160,
            status: 'cancelled',
            payment_status: 'refunded',
            refunded_kes: 1160,
          },
        ])
        .select('id');
      if (error) throw error;
      orderIds.push(...data!.map((o) => o.id));
    });

    it('returns the spec example: ROI 8.3% after one month, break-even ~12 months', async () => {
      const res = await http()
        .get('/api/admin/reports/branches/pnl')
        .query({ from: FROM, to: TO })
        .set(auth(superAdmin))
        .expect(200);
      expect(res.body.hasCostData).toBe(true);
      const row = res.body.items.find((r: { branchId: string }) => r.branchId === branchId);
      expect(row).toMatchObject({
        hasCostData: true,
        orders: 1,
        revenueInclVatKes: 174_000,
        revenueKes: 150_000,
        cogsKes: 0,
        grossMarginKes: 150_000,
        opexKes: 50_000,
        operatingProfitKes: 100_000,
        capexToDateKes: 1_200_000,
        investmentStart: FROM,
        cumulativeOperatingProfitKes: 100_000,
        roiPct: 8.3,
      });
      expect(row.breakEven).toMatchObject({
        status: 'estimate',
        avgMonthlyOperatingProfitKes: 100_000,
        paybackMonths: 12,
        monthsRemaining: 11,
      });
    });

    it('rejects a reversed range', async () => {
      await http()
        .get('/api/admin/reports/branches/pnl')
        .query({ from: TO, to: FROM })
        .set(auth(superAdmin))
        .expect(400);
    });

    it('exports the P&L as CSV with a BOM and header', async () => {
      const res = await http()
        .get('/api/admin/reports/branches/pnl/export')
        .query({ from: FROM, to: TO })
        .set(auth(accountant))
        .expect(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.text.charCodeAt(0)).toBe(0xfeff);
      expect(res.text).toContain('ROI %');
      expect(res.text).toContain(`P&L E2E ${runId}`);
      expect(res.text).toContain('~12 months (11 to go)');
    });
  });

  // ── clinic utilisation ─────────────────────────────────────────────────────

  describe('GET /admin/reports/clinic-utilisation', () => {
    beforeAll(async () => {
      const { error: shErr } = await db.from('optometrist_schedules').insert({
        optometrist_id: doctorId,
        branch_id: branchId,
        weekday: 'mon',
        start_time: '09:00',
        end_time: '11:00',
      });
      if (shErr) throw shErr;

      const at = (hhmm: string) => new Date(`${MONDAY}T${hhmm}:00+03:00`).toISOString();
      const base = { customer_id: customerId, branch_id: branchId, type: 'eye_test' };
      const { data, error } = await db
        .from('appointments')
        .insert([
          { ...base, scheduled_at: at('09:00'), status: 'completed', optometrist_id: doctorId },
          { ...base, scheduled_at: at('09:30'), status: 'no_show', optometrist_id: doctorId },
          { ...base, scheduled_at: at('10:00'), status: 'pending' },
          { ...base, scheduled_at: at('10:30'), status: 'cancelled' },
        ])
        .select('id');
      if (error) throw error;
      appointmentIds.push(...data!.map((a) => a.id));
    });

    it('reports supply from hours and schedules, and booked / completed / no-show counts', async () => {
      const res = await http()
        .get('/api/admin/reports/clinic-utilisation')
        .query({ from: MONDAY, to: MONDAY, branchId })
        .set(auth(superAdmin))
        .expect(200);
      const rows = res.body.items as Array<Record<string, unknown>>;
      expect(rows.every((r) => r.branchId === branchId)).toBe(true);

      // 09:00–12:00 on a 30-minute grid = 6 slots, but with a schedule only
      // slots an optometrist works are bookable: 09:00–11:00 = 4 × capacity 2.
      expect(rows.find((r) => r.kind === 'branch')).toMatchObject({
        availableSlots: 8,
        booked: 3,
        bookedSlots: 3,
        completed: 1,
        noShow: 1,
        utilisationPct: 37.5,
        noShowPct: 50,
      });
      // The optometrist works 09:00–11:00 = 4 slots.
      expect(rows.find((r) => r.optometristId === doctorId)).toMatchObject({
        kind: 'optometrist',
        optometristName: `Dr PnL ${runId}`,
        availableSlots: 4,
        booked: 2,
        utilisationPct: 50,
        noShowPct: 50,
      });
      expect(rows.find((r) => r.kind === 'unassigned')).toMatchObject({
        availableSlots: null,
        booked: 1,
      });
    });

    it('takes leave off the optometrist supply', async () => {
      const { data: leave, error } = await db
        .from('optometrist_leave')
        .insert({ optometrist_id: doctorId, start_date: MONDAY, end_date: MONDAY })
        .select('id')
        .single();
      if (error) throw error;
      try {
        const res = await http()
          .get('/api/admin/reports/clinic-utilisation')
          .query({ from: MONDAY, to: MONDAY, branchId })
          .set(auth(superAdmin))
          .expect(200);
        const doc = res.body.items.find(
          (r: { optometristId: string }) => r.optometristId === doctorId,
        );
        expect(doc.availableSlots).toBe(0);
        expect(doc.utilisationPct).toBeNull();
      } finally {
        await db.from('optometrist_leave').delete().eq('id', leave!.id);
      }
    });

    it('pins a branch-scoped caller to their own branch', async () => {
      const res = await http()
        .get('/api/admin/reports/clinic-utilisation')
        .query({ from: MONDAY, to: MONDAY })
        .set(auth(branchManager))
        .expect(200);
      expect(res.body.scoped).toBe(true);
      expect(res.body.branchId).toBe(branchId);
      expect(res.body.items.every((r: { branchId: string }) => r.branchId === branchId)).toBe(true);
    });

    it('exports CSV', async () => {
      const res = await http()
        .get('/api/admin/reports/clinic-utilisation/export')
        .query({ from: MONDAY, to: MONDAY, branchId })
        .set(auth(superAdmin))
        .expect(200);
      expect(res.text.charCodeAt(0)).toBe(0xfeff);
      expect(res.text).toContain('Utilisation %');
      expect(res.text).toContain('Branch total');
    });
  });
});
