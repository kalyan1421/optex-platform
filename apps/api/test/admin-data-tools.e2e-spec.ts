import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import sharp from 'sharp';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';
import { parseCsv } from '../src/common/csv';

/**
 * SPEC-12 B — admin data tools: CSV exports (customers, appointments,
 * analytics, audit log) with the list endpoints' branch scoping, the product
 * CSV import (dry run, all-or-nothing commit, upsert by sku, opening stock),
 * WebP image sizes on upload, and the dashboard's custom from/to range.
 *
 * Fixtures are namespaced by a per-run suffix; imported SKUs start with E2E-
 * and the 24 owner frames are never touched.
 */
describe('Admin data tools (e2e)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  const userIds: string[] = [];
  const PASSWORD = 'TestPassword123!';
  const SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const SKU_PREFIX = `E2E-IMP-${SUFFIX}`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  let superToken: string;
  let managerToken: string;
  let branchA: string;
  let branchB: string;
  let branchASlug: string;
  const customerIds: string[] = [];
  const uploadedPaths: string[] = [];

  function anon(): SupabaseClient {
    return createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      {
        auth: { persistSession: false },
      },
    );
  }

  async function signUp(label: string): Promise<{ id: string; token: string }> {
    const client = anon();
    const email = `data-tools-${label}-${SUFFIX}@optex-test.local`;
    const { data, error } = await client.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    return { id: data.user!.id, token: data.session!.access_token };
  }

  async function staff(label: string, appMetadata: Record<string, unknown>): Promise<string> {
    const client = anon();
    const email = `data-tools-${label}-${SUFFIX}@optex-test.local`;
    const { data, error } = await client.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    await db.auth.admin.updateUserById(data.user!.id, { app_metadata: appMetadata });
    const { data: s, error: e } = await client.auth.signInWithPassword({
      email,
      password: PASSWORD,
    });
    if (e) throw e;
    return s.session!.access_token;
  }

  /** A customer named `name` with one appointment at `branchId`. */
  async function customerWithAppointment(label: string, name: string, branchId: string) {
    const { id: authId } = await signUp(label);
    const { data: c, error } = await db
      .from('customers')
      .select('id')
      .eq('auth_user_id', authId)
      .single();
    if (error) throw error;
    customerIds.push(c!.id);
    await db.from('customers').update({ full_name: name }).eq('id', c!.id);
    const { error: apptError } = await db.from('appointments').insert({
      customer_id: c!.id,
      branch_id: branchId,
      type: 'eye_test',
      scheduled_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      contact_name: name,
      contact_phone: '+254700000000',
    });
    if (apptError) throw apptError;
  }

  /** Parses a CSV response, asserting the BOM and the header first. */
  function csvRows(res: request.Response, header0: string): string[][] {
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    const rows = parseCsv(res.text);
    expect(rows[0][0]).toBe(header0);
    return rows;
  }

  function importCsv(rows: string[][]): Buffer {
    return Buffer.from(rows.map((r) => r.join(',')).join('\r\n'), 'utf8');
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

    branchASlug = `e2e-data-tools-a-${SUFFIX}`;
    const { data: branches, error } = await db
      .from('branches')
      .insert([
        { slug: branchASlug, name: 'E2E Data Tools A', is_active: true },
        { slug: `e2e-data-tools-b-${SUFFIX}`, name: 'E2E Data Tools B', is_active: true },
      ])
      .select('id');
    if (error) throw error;
    branchA = branches![0].id;
    branchB = branches![1].id;

    superToken = await staff('sa', { role: 'super_admin' });
    managerToken = await staff('bm', { role: 'branch_manager', branch_id: branchA });

    await customerWithAppointment('cust-a', `=DataToolsA ${SUFFIX}`, branchA);
    await customerWithAppointment('cust-b', `DataToolsB ${SUFFIX}`, branchB);
  });

  afterAll(async () => {
    if (uploadedPaths.length) await db.storage.from('product-images').remove(uploadedPaths);
    await db.from('appointments').delete().in('customer_id', customerIds);
    // Imported products that received opening stock are referenced by the
    // append-only ledger, so they are deactivated; the rest are deleted.
    const { data: imported } = await db
      .from('products')
      .select('id')
      .like('sku', `${SKU_PREFIX}-%`);
    const ids = ((imported ?? []) as { id: string }[]).map((p) => p.id);
    const { data: stocked } = await db
      .from('stock_ledger')
      .select('product_id')
      .in('product_id', ids);
    const keep = new Set(((stocked ?? []) as { product_id: string }[]).map((r) => r.product_id));
    const drop = ids.filter((id) => !keep.has(id));
    if (drop.length) await db.from('products').delete().in('id', drop);
    if (keep.size)
      await db
        .from('products')
        .update({ is_active: false })
        .in('id', [...keep]);
    for (const id of userIds) await db.auth.admin.deleteUser(id);
    // Branch A holds ledger rows (opening stock), so it is retired, not deleted.
    await db.from('branches').update({ is_active: false }).eq('id', branchA);
    await db.from('branches').delete().eq('id', branchB);
    await app.close();
  });

  describe('CSV exports', () => {
    it('customers: BOM + header, formula guard, and the branch scope of the list', async () => {
      const all = await request(app.getHttpServer())
        .get(`/api/admin/customers/export?search=${encodeURIComponent(SUFFIX)}`)
        .set(auth(superToken))
        .expect(200);
      const rows = csvRows(all, 'full_name');
      const names = rows.slice(1).map((r) => r[0]);
      expect(names).toEqual(
        expect.arrayContaining([`'=DataToolsA ${SUFFIX}`, `DataToolsB ${SUFFIX}`]),
      );
      expect(all.headers['content-disposition']).toMatch(/optex-customers\.csv/);

      const scoped = await request(app.getHttpServer())
        .get(`/api/admin/customers/export?search=${encodeURIComponent(SUFFIX)}`)
        .set(auth(managerToken))
        .expect(200);
      const scopedNames = csvRows(scoped, 'full_name')
        .slice(1)
        .map((r) => r[0]);
      expect(scopedNames).toEqual([`'=DataToolsA ${SUFFIX}`]);
    });

    it('appointments: a branch manager cannot widen the export with ?branchId', async () => {
      const res = await request(app.getHttpServer())
        .get(
          `/api/admin/appointments/export?branchId=${branchB}&search=${encodeURIComponent(SUFFIX)}`,
        )
        .set(auth(managerToken))
        .expect(200);
      const rows = csvRows(res, 'scheduled_at');
      expect(rows.length).toBe(2);
      expect(rows[1][3]).toBe('E2E Data Tools A');

      const sa = await request(app.getHttpServer())
        .get(`/api/admin/appointments/export?search=${encodeURIComponent(SUFFIX)}`)
        .set(auth(superToken))
        .expect(200);
      expect(csvRows(sa, 'scheduled_at').length).toBe(3);
    });

    it('analytics: the selected range as long-format CSV; branch roles are refused', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/admin/analytics/export?from=2026-01-01&to=2026-12-31')
        .set(auth(superToken))
        .expect(200);
      const rows = csvRows(res, 'section');
      expect(rows[0]).toEqual([
        'section',
        'key',
        'name',
        'sku',
        'orders',
        'units',
        'revenue_kes',
        'growth_pct',
      ]);
      expect(rows[1].slice(0, 2)).toEqual(['range', 'from']);
      expect(rows.some((r) => r[0] === 'summary' && r[1] === 'total')).toBe(true);

      await request(app.getHttpServer())
        .get('/api/admin/analytics/export')
        .set(auth(managerToken))
        .expect(403);
    });

    it('audit log: Super Admin only, same filters as the viewer', async () => {
      await request(app.getHttpServer())
        .get('/api/admin/audit-log/export')
        .set(auth(managerToken))
        .expect(403);
      const res = await request(app.getHttpServer())
        .get('/api/admin/audit-log/export?resourceType=products')
        .set(auth(superToken))
        .expect(200);
      const rows = csvRows(res, 'created_at');
      expect(rows.slice(1).every((r) => r[2] === 'products')).toBe(true);
    });
  });

  describe('dashboard custom range', () => {
    it('from/to override the preset and report range "custom"', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/admin/dashboard?range=7d&from=2026-11-01&to=2026-11-30')
        .set(auth(superToken))
        .expect(200);
      expect(res.body.range).toBe('custom');
      expect(res.body.from).toBe('2026-11-01T00:00:00.000Z');
      expect(res.body.to).toBe('2026-11-30T23:59:59.999Z');

      await request(app.getHttpServer())
        .get('/api/admin/dashboard?from=2026-11-30&to=2026-11-01')
        .set(auth(superToken))
        .expect(400);
    });
  });

  describe('product CSV import', () => {
    const header = [
      'sku',
      'name',
      'slug',
      'category',
      'gender',
      'shape',
      'material',
      'colour',
      'price_kes',
      'active',
    ];
    const sku = (n: number) => `${SKU_PREFIX}-${String(n).padStart(3, '0')}`;
    const goodRow = (n: number) => [
      sku(n),
      `E2E Import Frame ${SUFFIX} ${n}`,
      '',
      'eyeglasses',
      'unisex',
      'Round',
      'Acetate',
      'Black',
      '2500',
      'false',
    ];

    function file(bad: boolean): string[][] {
      const rows = Array.from({ length: 120 }, (_, i) => goodRow(i + 1));
      if (bad) {
        rows[4][8] = 'abc'; // line 6
        rows[59][3] = 'no-such-category'; // line 61
        rows[119][4] = 'robots'; // line 121
      }
      return [header, ...rows];
    }

    it('serves a template with one stock column per active branch', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/admin/products/import/template')
        .set(auth(superToken))
        .expect(200);
      const [cols] = csvRows(res, 'sku');
      expect(cols.slice(0, 10)).toEqual(header);
      expect(cols).toContain(`stock_${branchASlug}`);
    });

    it('is gated by products.write', async () => {
      await request(app.getHttpServer())
        .post('/api/admin/products/import?dryRun=true')
        .set(auth(managerToken))
        .attach('file', importCsv(file(false)), 'products.csv')
        .expect(403);
    });

    it('120 rows with 3 bad: the dry run lists those 3, and a commit writes nothing', async () => {
      const dry = await request(app.getHttpServer())
        .post('/api/admin/products/import?dryRun=true')
        .set(auth(superToken))
        .attach('file', importCsv(file(true)), 'products.csv')
        .expect(200);
      expect(dry.body.dryRun).toBe(true);
      expect(dry.body.committed).toBe(false);
      expect(dry.body.summary).toMatchObject({ totalRows: 120, invalidRows: 3, validRows: 117 });
      expect(dry.body.errors.map((e: { row: number }) => e.row)).toEqual([6, 61, 121]);
      expect(dry.body.errors[0].messages[0]).toMatch(/price_kes/);

      const commit = await request(app.getHttpServer())
        .post('/api/admin/products/import?dryRun=false')
        .set(auth(superToken))
        .attach('file', importCsv(file(true)), 'products.csv')
        .expect(422);
      expect(commit.body.code).toBe('IMPORT_HAS_ERRORS');

      const { count } = await db
        .from('products')
        .select('id', { count: 'exact', head: true })
        .like('sku', `${SKU_PREFIX}-%`);
      expect(count).toBe(0);
    });

    it('after fixing them, commit creates 120; a second file updates them by sku', async () => {
      const commit = await request(app.getHttpServer())
        .post('/api/admin/products/import?dryRun=false')
        .set(auth(superToken))
        .attach('file', importCsv(file(false)), 'products.csv')
        .expect(200);
      expect(commit.body.committed).toBe(true);
      expect(commit.body.result).toEqual({ created: 120, updated: 0, stockUnits: 0 });

      const { data: one } = await db
        .from('products')
        .select('slug, price_kes, colour, is_active, frame_shape')
        .eq('sku', sku(1))
        .single();
      expect(one).toMatchObject({
        slug: `e2e-import-frame-${SUFFIX.toLowerCase()}-1`,
        price_kes: 2500,
        colour: 'Black',
        is_active: false,
        frame_shape: 'Round',
      });

      // Price-only update: other columns are left as they are.
      const update = [
        ['sku', 'price_kes'],
        ...Array.from({ length: 120 }, (_, i) => [sku(i + 1), '2750']),
      ];
      const res = await request(app.getHttpServer())
        .post('/api/admin/products/import?dryRun=false')
        .set(auth(superToken))
        .attach('file', importCsv(update), 'prices.csv')
        .expect(200);
      expect(res.body.result).toEqual({ created: 0, updated: 120, stockUnits: 0 });
      const { data: after } = await db
        .from('products')
        .select('price_kes, colour, frame_shape')
        .eq('sku', sku(1))
        .single();
      expect(after).toMatchObject({ price_kes: 2750, colour: 'Black', frame_shape: 'Round' });

      const { data: audit } = await db
        .from('audit_log')
        .select('action, metadata')
        .eq('action', 'products.import')
        .order('created_at', { ascending: false })
        .limit(1)
        .single();
      expect((audit!.metadata as { updated: number }).updated).toBe(120);
    });

    it('pages through the 120 imported products without repeats or gaps', async () => {
      // One import is one transaction, so all 120 share a created_at. Ordered
      // by created_at alone, offset pages came back in no fixed order and
      // repeated some products while skipping others (duplicate React keys in
      // the admin list). `id` now breaks the tie.
      const seen: string[] = [];
      let total = 0;
      for (let page = 1; page <= 30; page += 1) {
        const res = await request(app.getHttpServer())
          .get(`/api/products/admin/all?search=${SKU_PREFIX}&page=${page}&limit=7`)
          .set(auth(superToken))
          .expect(200);
        total = res.body.total;
        seen.push(...(res.body.items as { id: string }[]).map((p) => p.id));
        if (res.body.items.length < 7) break;
      }
      expect(total).toBe(120);
      expect(seen).toHaveLength(120);
      expect(new Set(seen).size).toBe(120);
    });

    it('gives every product on a 100-row page a stock figure', async () => {
      // Each product has a stock row per branch, so 100 products are several
      // thousand rows: more than one PostgREST response holds. Products whose
      // rows fell past the cap used to come back with no stock figure.
      const res = await request(app.getHttpServer())
        .get(`/api/products/admin/all?search=${SKU_PREFIX}&page=1&limit=100`)
        .set(auth(superToken))
        .expect(200);
      const items = res.body.items as { sku: string; available_stock: number | null }[];
      expect(items).toHaveLength(100);
      expect(items.filter((p) => p.available_stock === null).map((p) => p.sku)).toEqual([]);
    });

    it('opening stock for a new product goes through serials and the ledger', async () => {
      const rows = [
        [...header, `stock_${branchASlug}`],
        [sku(900), `E2E Stocked ${SUFFIX}`, '', 'eyeglasses', '', '', '', '', '1000', 'false', '3'],
      ];
      const res = await request(app.getHttpServer())
        .post('/api/admin/products/import?dryRun=false')
        .set(auth(superToken))
        .attach('file', importCsv(rows), 'stock.csv')
        .expect(200);
      expect(res.body.result).toEqual({ created: 1, updated: 0, stockUnits: 3 });

      const { data: p } = await db.from('products').select('id').eq('sku', sku(900)).single();
      const { data: inv } = await db
        .from('inventory')
        .select('stock')
        .eq('product_id', p!.id)
        .eq('branch_id', branchA)
        .single();
      expect(inv!.stock).toBe(3);
      const { count: ledger } = await db
        .from('stock_ledger')
        .select('id', { count: 'exact', head: true })
        .eq('product_id', p!.id)
        .eq('movement_type', 'received')
        .eq('reference_type', 'opening_stock');
      expect(ledger).toBe(3);

      // Re-importing with stock on the now-existing product only warns.
      const again = await request(app.getHttpServer())
        .post('/api/admin/products/import?dryRun=true')
        .set(auth(superToken))
        .attach('file', importCsv(rows), 'stock.csv')
        .expect(200);
      expect(again.body.summary.toUpdate).toBe(1);
      expect(again.body.warnings).toHaveLength(1);
    });
  });

  describe('product image sizes', () => {
    it('stores WebP 1200/800/400/200 plus the original; the 1200 is the main image', async () => {
      const { data: p } = await db
        .from('products')
        .select('id')
        .eq('sku', `${SKU_PREFIX}-001`)
        .single();
      const png = await sharp({
        create: { width: 1500, height: 900, channels: 3, background: '#E53935' },
      })
        .png()
        .toBuffer();

      const res = await request(app.getHttpServer())
        .post(`/api/products/${p!.id}/images`)
        .set(auth(superToken))
        .attach('file', png, { filename: 'frame.png', contentType: 'image/png' })
        .expect(201);

      const url: string = res.body.url;
      expect(url).toMatch(/-1200\.webp$/);
      expect(res.body.product.images).toContain(url);
      const sizes = res.body.product.image_variants[url] as Record<string, string>;
      expect(Object.keys(sizes).sort()).toEqual(['1200', '200', '400', '800', 'original']);
      expect(sizes.original).toMatch(/\.png$/);
      for (const u of Object.values(sizes)) {
        uploadedPaths.push(u.split('/product-images/')[1]);
      }

      const small = await fetch(sizes['400']);
      expect(small.status).toBe(200);
      const meta = await sharp(Buffer.from(await small.arrayBuffer())).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.width).toBe(400);
    });
  });
});
