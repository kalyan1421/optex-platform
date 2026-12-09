import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';

/**
 * SPEC-12 F: delivery zones, pickup stations and same-day (0106–0107).
 *
 * The hard rule first: with no active zone the fee is exactly today's flat fee
 * (KES 300, free from KES 5,000). Then zones, stations and same-day through
 * the real `POST /checkout` → `place_order`, and the admin CRUD.
 *
 * The local database is shared, so every zone here lists only counties no real
 * address uses (`E2E Zone <run>`), and every zone and station is removed in
 * `afterAll`. Other suites checking out to Nairobi keep seeing the flat fee.
 */
jest.setTimeout(120_000);

describe('Delivery zones (e2e)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  let categoryId: string;
  let branchId: string;
  let adminToken: string;
  let customerToken: string;

  const PASSWORD = 'TestPassword123!';
  const runId = `${Date.now()}`;
  const userIds: string[] = [];
  const productIds: string[] = [];
  const orderIds: string[] = [];
  const zoneIds: string[] = [];
  const stationIds: string[] = [];
  const branchFixtureIds: string[] = [];
  const COUNTY = `E2E Zone ${runId}`;
  const COUNTY_B = `E2E Zone B ${runId}`;
  let serialCounter = 0;

  const http = () => request(app.getHttpServer());
  const asAdmin = () => ({ Authorization: `Bearer ${adminToken}` });

  async function signUp(): Promise<{ email: string; token: string; id: string }> {
    const anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      { auth: { persistSession: false } },
    );
    const email = `delivery-e2e-${runId}-${Math.floor(Math.random() * 1e6)}@optex-test.local`;
    const { data, error } = await anon.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    return { email, token: data.session!.access_token, id: data.user!.id };
  }

  /** A product priced `priceKes` with one unit in stock at the test branch. */
  async function stockedProduct(priceKes: number): Promise<string> {
    const tag = `${runId}-${Math.floor(Math.random() * 1e6)}`;
    const { data, error } = await db
      .from('products')
      .insert({
        slug: `e2e-delivery-${tag}`,
        sku: `E2E-DLV-${tag}`,
        name: 'Delivery fixture',
        category_id: categoryId,
        price_kes: priceKes,
        is_active: true,
      })
      .select('id')
      .single<{ id: string }>();
    if (error) throw error;
    productIds.push(data.id);
    await db.from('inventory').update({ stock: 0 }).eq('product_id', data.id);
    const { error: serialError } = await db.from('product_serials').insert({
      product_id: data.id,
      serial_number: `E2E-DLV-SERIAL-${tag}-${serialCounter++}`,
      status: 'in_stock',
      current_branch_id: branchId,
    });
    if (serialError) throw serialError;
    await db
      .from('inventory')
      .update({ stock: 1 })
      .eq('product_id', data.id)
      .eq('branch_id', branchId);
    return data.id;
  }

  /** Puts one `priceKes` product in a fresh customer's cart and checks out. */
  async function checkout(
    priceKes: number,
    body: Record<string, unknown>,
    expectStatus = 201,
  ): Promise<{ res: request.Response; token: string }> {
    const { token } = await signUp();
    const productId = await stockedProduct(priceKes);
    const auth = { Authorization: `Bearer ${token}` };
    await http().post('/api/cart/items').set(auth).send({ productId, quantity: 1 }).expect(201);
    const res = await http()
      .post('/api/checkout')
      .set(auth)
      .send({
        paymentMethod: 'mpesa',
        shippingAddress: {
          name: 'Delivery Tester',
          phone: '0712345678',
          address: '1 Test Road',
          city: 'Testville',
          county: 'Nairobi',
        },
        ...body,
      });
    if (res.status !== expectStatus) {
      throw new Error(`checkout answered ${res.status}: ${JSON.stringify(res.body)}`);
    }
    if (res.body?.order?.id) orderIds.push(res.body.order.id);
    return { res, token };
  }

  const address = (county: string) => ({
    name: 'Delivery Tester',
    phone: '0712345678',
    address: '1 Test Road',
    city: 'Testville',
    county,
  });

  async function quote(
    subtotal: number,
    option: string,
    county: string | null,
    stationId: string | null = null,
    sameDay = false,
    at?: string,
  ): Promise<{ fee_kes: number; zone_id: string | null; station_id: string | null }> {
    const { data, error } = await db.rpc('delivery_quote', {
      p_subtotal: subtotal,
      p_delivery_option: option,
      p_county: county,
      p_station_id: stationId,
      p_same_day: sameDay,
      ...(at ? { p_at: at } : {}),
    });
    if (error) throw error;
    return data;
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

    const { data: cat } = await db
      .from('categories')
      .select('id')
      .not('slug', 'like', 'e2e-%')
      .not('slug', 'like', 'zz-%')
      .limit(1)
      .single<{ id: string }>();
    categoryId = cat!.id;
    const { data: branch } = await db
      .from('branches')
      .select('id')
      .eq('is_active', true)
      .limit(1)
      .single<{ id: string }>();
    branchId = branch!.id;

    const admin = await signUp();
    await db.auth.admin.updateUserById(admin.id, { app_metadata: { role: 'super_admin' } });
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
    customerToken = (await signUp()).token;
  });

  afterAll(async () => {
    // Orders keep their rows (other suites do the same); only our zone and
    // station references are cleared so the zones can go.
    if (orderIds.length) {
      await db
        .from('orders')
        .update({ delivery_zone_id: null, pickup_station_id: null })
        .in('id', orderIds);
    }
    if (stationIds.length) await db.from('pickup_stations').delete().in('id', stationIds);
    if (zoneIds.length) await db.from('delivery_zones').delete().in('id', zoneIds);
    if (branchFixtureIds.length) await db.from('branches').delete().in('id', branchFixtureIds);
    await db.from('products').update({ is_active: false }).in('id', productIds);
    for (const id of userIds) await db.auth.admin.deleteUser(id);
    await app.close();
  });

  // ─── Hard rule: no active zones = today's flat fee ─────────────────────────

  describe('with no active zone', () => {
    beforeAll(async () => {
      const { count } = await db
        .from('delivery_zones')
        .select('id', { count: 'exact', head: true })
        .eq('active', true);
      // Precondition of the hard rule. Nothing seeds zones; if this fails,
      // something left an active zone in the shared database.
      expect(count).toBe(0);
    });

    it('delivery_quote equals the 0059 flat fee for every subtotal and county', async () => {
      const subtotals = [0.01, 1, 299, 1000, 4999.99, 5000, 5000.01, 12_000];
      const counties = ['Nairobi', 'nairobi county', 'Mombasa', '', null];
      for (const subtotal of subtotals) {
        const { data: flat } = await db.rpc('delivery_fee_kes', {
          p_subtotal: subtotal,
          p_delivery_option: 'delivery',
        });
        expect(Number(flat)).toBe(subtotal >= 5000 ? 0 : 300);
        for (const county of counties) {
          const q = await quote(subtotal, 'delivery', county);
          expect(Number(q.fee_kes)).toBe(Number(flat));
          expect(q.zone_id).toBeNull();
        }
        expect(Number((await quote(subtotal, 'pickup', null)).fee_kes)).toBe(0);
      }
    });

    it('GET /delivery/options lists no zones or stations and the flat fee', async () => {
      const res = await http().get('/api/delivery/options').expect(200);
      expect(res.body).toMatchObject({
        flatFeeKes: 300,
        freeOverKes: 5000,
        pickupInStore: true,
        zones: [],
        stations: [],
      });
    });

    it('checkout charges KES 300 under KES 5,000 and stores no zone', async () => {
      const { res } = await checkout(1000, { deliveryOption: 'delivery' });
      expect(res.body.order.shippingKes).toBe(300);
      expect(res.body.order.delivery).toEqual({
        option: 'delivery',
        zone: null,
        pickupStation: null,
        sameDay: false,
      });
    });

    it('checkout is free from KES 5,000', async () => {
      const { res } = await checkout(5000, {});
      expect(res.body.order.shippingKes).toBe(0);
    });

    it('branch pickup stays free', async () => {
      const { res } = await checkout(1000, { deliveryOption: 'pickup' });
      expect(res.body.order.shippingKes).toBe(0);
      expect(res.body.order.delivery.option).toBe('pickup');
    });

    // Mobile redesign: the branch is sent as an id and stored on the order.
    it('branch pickup records the chosen branch on the order', async () => {
      const { data: branch } = await db
        .from('branches')
        .select('id, name')
        .eq('id', branchId)
        .single<{ id: string; name: string }>();
      const { res } = await checkout(1000, { deliveryOption: 'pickup', pickupBranchId: branchId });
      expect(res.body.order.shippingKes).toBe(0);
      expect(res.body.order.shipping).toMatchObject({
        deliveryOption: 'pickup',
        pickupBranchId: branchId,
        pickupBranchName: branch!.name,
        // The free-text address the older clients read is still there.
        address: '1 Test Road',
      });
    });

    it('refuses a pickup branch that does not exist', async () => {
      const { res } = await checkout(
        1000,
        { deliveryOption: 'pickup', pickupBranchId: '00000000-0000-4000-8000-00000000dead' },
        400,
      );
      expect(res.body.code).toBe('PICKUP_BRANCH_UNAVAILABLE');
    });

    it('refuses a pickup branch that is not active', async () => {
      const { data: closed, error } = await db
        .from('branches')
        .insert({ slug: `e2e-pickup-closed-${runId}`, name: 'E2E closed branch', is_active: false })
        .select('id')
        .single<{ id: string }>();
      if (error) throw error;
      branchFixtureIds.push(closed.id);
      const { res } = await checkout(
        1000,
        { deliveryOption: 'pickup', pickupBranchId: closed.id },
        400,
      );
      expect(res.body.code).toBe('PICKUP_BRANCH_UNAVAILABLE');
    });

    it('refuses a pickup branch id that is not a uuid', async () => {
      await checkout(1000, { deliveryOption: 'pickup', pickupBranchId: 'westlands' }, 400);
    });

    it('refuses same-day when no zone offers it', async () => {
      const { res } = await checkout(1000, { deliveryOption: 'delivery', sameDay: true }, 400);
      expect(res.body.message).toMatch(/same-day/i);
    });
  });

  // ─── Admin CRUD ────────────────────────────────────────────────────────────

  describe('admin /admin/delivery', () => {
    it('is closed to customers (403)', async () => {
      await http()
        .get('/api/admin/delivery/zones')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403);
    });

    it('validates the body', async () => {
      await http()
        .post('/api/admin/delivery/zones')
        .set(asAdmin())
        .send({ name: 'Bad', counties: [COUNTY], feeKes: -1 })
        .expect(400);
      await http()
        .post('/api/admin/delivery/zones')
        .set(asAdmin())
        .send({ name: 'Bad', counties: [COUNTY], feeKes: 100, sameDayCutoff: '25:00' })
        .expect(400);
    });
  });

  // ─── Zones, stations and same-day ──────────────────────────────────────────

  describe('with zones configured', () => {
    let zoneId: string;
    let zoneBId: string;
    let stationId: string;

    beforeAll(async () => {
      const zone = await http()
        .post('/api/admin/delivery/zones')
        .set(asAdmin())
        .send({
          name: `E2E Metro ${runId}`,
          counties: [`${COUNTY} County`, ` ${COUNTY.toUpperCase()} `],
          feeKes: 250,
          freeFromKes: 8000,
          sameDayAvailable: true,
          sameDayFeeKes: 400,
          sameDayCutoff: null,
        })
        .expect(201);
      zoneId = zone.body.id;
      zoneIds.push(zoneId);

      const zoneB = await http()
        .post('/api/admin/delivery/zones')
        .set(asAdmin())
        .send({
          name: `E2E Upcountry ${runId}`,
          counties: [COUNTY_B],
          feeKes: 700,
          sameDayAvailable: true,
          sameDayFeeKes: 100,
          // Midnight: Nairobi time is never before it, so same-day is closed.
          sameDayCutoff: '00:00',
        })
        .expect(201);
      zoneBId = zoneB.body.id;
      zoneIds.push(zoneBId);

      const station = await http()
        .post('/api/admin/delivery/stations')
        .set(asAdmin())
        .send({
          zoneId: zoneBId,
          name: `E2E Station ${runId}`,
          address: '2 Depot Lane',
          lat: -1.28,
          lng: 36.82,
        })
        .expect(201);
      stationId = station.body.id;
      stationIds.push(stationId);
    });

    it('dedupes counties and defaults the provider to Wells Fargo', async () => {
      const res = await http().get('/api/admin/delivery/zones').set(asAdmin()).expect(200);
      const zone = res.body.find((z: { id: string }) => z.id === zoneId);
      expect(zone.counties).toEqual([`${COUNTY} County`]);
      const stations = await http().get('/api/admin/delivery/stations').set(asAdmin()).expect(200);
      expect(stations.body.find((s: { id: string }) => s.id === stationId)).toMatchObject({
        provider: 'Wells Fargo',
        zoneName: `E2E Upcountry ${runId}`,
        active: true,
      });
    });

    it('refuses a county already in another active zone (409)', async () => {
      const res = await http()
        .post('/api/admin/delivery/zones')
        .set(asAdmin())
        .send({ name: `E2E Clash ${runId}`, counties: [COUNTY.toLowerCase()], feeKes: 1 })
        .expect(409);
      expect(res.body.code).toBe('DELIVERY_ZONE_OVERLAP');
    });

    it('GET /delivery/options lists the active zones and stations', async () => {
      const res = await http().get('/api/delivery/options').expect(200);
      const zone = res.body.zones.find((z: { id: string }) => z.id === zoneId);
      expect(zone).toMatchObject({ feeKes: 250, freeFromKes: 8000, sameDayOpenNow: true });
      const zoneB = res.body.zones.find((z: { id: string }) => z.id === zoneBId);
      expect(zoneB).toMatchObject({ sameDayCutoff: '00:00', sameDayOpenNow: false });
      expect(res.body.stations).toContainEqual(
        expect.objectContaining({ id: stationId, zoneId: zoneBId, provider: 'Wells Fargo' }),
      );
    });

    it('a county no zone lists still pays the flat fee', async () => {
      const { res } = await checkout(1000, { shippingAddress: address('Nairobi') });
      expect(res.body.order.shippingKes).toBe(300);
      expect(res.body.order.delivery.zone).toBeNull();
    });

    it('home delivery in a zone county pays the zone fee and stores the zone', async () => {
      const { res } = await checkout(1000, {
        deliveryOption: 'delivery',
        shippingAddress: address(`${COUNTY.toLowerCase()} county`),
      });
      expect(res.body.order.shippingKes).toBe(250);
      expect(res.body.order.delivery).toEqual({
        option: 'delivery',
        zone: { id: zoneId, name: `E2E Metro ${runId}` },
        pickupStation: null,
        sameDay: false,
      });
    });

    it("waives the zone fee from the zone's own threshold", async () => {
      // 5,000 would be free under the flat rule; this zone is free from 8,000.
      const { res: below } = await checkout(5000, { shippingAddress: address(COUNTY) });
      expect(below.body.order.shippingKes).toBe(250);
      const { res: above } = await checkout(8000, { shippingAddress: address(COUNTY) });
      expect(above.body.order.shippingKes).toBe(0);
    });

    it('same-day adds its fee and is stored on the order (customer and admin views)', async () => {
      const { res, token } = await checkout(1000, {
        sameDay: true,
        shippingAddress: address(COUNTY),
      });
      const orderId = res.body.order.id;
      expect(res.body.order.shippingKes).toBe(650);
      expect(res.body.order.delivery.sameDay).toBe(true);

      const detail = await http()
        .get(`/api/orders/${orderId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(detail.body.delivery).toMatchObject({ sameDay: true, zone: { id: zoneId } });

      const admin = await http().get(`/api/admin/orders/${orderId}`).set(asAdmin()).expect(200);
      expect(admin.body.delivery).toMatchObject({ option: 'delivery', sameDay: true });

      const { data } = await db
        .from('orders')
        .select('delivery_zone_id, pickup_station_id, same_day_delivery, total_kes, vat_kes')
        .eq('id', orderId)
        .single();
      expect(data).toMatchObject({
        delivery_zone_id: zoneId,
        pickup_station_id: null,
        same_day_delivery: true,
      });
      // VAT is never charged on delivery: 1000 + 160 + 650.
      expect(Number(data!.total_kes)).toBe(1810);
    });

    it('refuses same-day after the zone cutoff (Nairobi time)', async () => {
      const { res } = await checkout(
        1000,
        { sameDay: true, shippingAddress: address(COUNTY_B) },
        400,
      );
      expect(res.body.message).toMatch(/closed for today/i);
    });

    it('compares the cutoff in Nairobi time', async () => {
      await http()
        .patch(`/api/admin/delivery/zones/${zoneBId}`)
        .set(asAdmin())
        .send({ sameDayCutoff: '14:00' })
        .expect(200);
      // 10:59 UTC = 13:59 in Nairobi: open. 11:00 UTC = 14:00: closed.
      const open = await quote(1000, 'delivery', COUNTY_B, null, true, '2026-12-09T10:59:00Z');
      expect(Number(open.fee_kes)).toBe(800);
      const { error } = await db.rpc('delivery_quote', {
        p_subtotal: 1000,
        p_delivery_option: 'delivery',
        p_county: COUNTY_B,
        p_station_id: null,
        p_same_day: true,
        p_at: '2026-12-09T11:00:00Z',
      });
      expect(error?.message).toMatch(/closed for today \(orders before 14:00\)/);
      await http()
        .patch(`/api/admin/delivery/zones/${zoneBId}`)
        .set(asAdmin())
        .send({ sameDayCutoff: '00:00' })
        .expect(200);
    });

    it("pickup station pays its zone's fee and is stored on the order", async () => {
      const { res } = await checkout(1000, {
        deliveryOption: 'station',
        pickupStationId: stationId,
      });
      expect(res.body.order.shippingKes).toBe(700);
      expect(res.body.order.delivery).toEqual({
        option: 'station',
        zone: { id: zoneBId, name: `E2E Upcountry ${runId}` },
        pickupStation: {
          id: stationId,
          name: `E2E Station ${runId}`,
          address: '2 Depot Lane',
          provider: 'Wells Fargo',
        },
        sameDay: false,
      });
    });

    it('station checkout needs a station id, and never same-day', async () => {
      await checkout(1000, { deliveryOption: 'station' }, 400);
      const { res } = await checkout(
        1000,
        { deliveryOption: 'station', pickupStationId: stationId, sameDay: true },
        400,
      );
      expect(res.body.code).toBe('SAME_DAY_UNAVAILABLE');
    });

    it('a used station cannot be deleted (409) but can be deactivated, and is then refused', async () => {
      const del = await http()
        .delete(`/api/admin/delivery/stations/${stationId}`)
        .set(asAdmin())
        .expect(409);
      expect(del.body.code).toBe('PICKUP_STATION_IN_USE');
      await http()
        .patch(`/api/admin/delivery/stations/${stationId}`)
        .set(asAdmin())
        .send({ active: false })
        .expect(200);
      const opts = await http().get('/api/delivery/options').expect(200);
      expect(opts.body.stations.map((s: { id: string }) => s.id)).not.toContain(stationId);
      const { res } = await checkout(
        1000,
        { deliveryOption: 'station', pickupStationId: stationId },
        400,
      );
      expect(res.body.message).toMatch(/pickup station is not available/i);
    });

    it('a deactivated zone falls back to the flat fee', async () => {
      await http()
        .patch(`/api/admin/delivery/zones/${zoneId}`)
        .set(asAdmin())
        .send({ active: false })
        .expect(200);
      const { res } = await checkout(1000, { shippingAddress: address(COUNTY) });
      expect(res.body.order.shippingKes).toBe(300);
      expect(res.body.order.delivery.zone).toBeNull();
    });

    it('an unused zone can be deleted and the deletion is audited', async () => {
      const created = await http()
        .post('/api/admin/delivery/zones')
        .set(asAdmin())
        .send({ name: `E2E Temp ${runId}`, counties: [`E2E Temp ${runId}`], feeKes: 1 })
        .expect(201);
      await http()
        .delete(`/api/admin/delivery/zones/${created.body.id}`)
        .set(asAdmin())
        .expect(200);
      const { data } = await db
        .from('audit_log')
        .select('action')
        .eq('resource_id', created.body.id);
      expect((data ?? []).map((r) => r.action).sort()).toEqual([
        'delivery_zones.create',
        'delivery_zones.delete',
      ]);
    });

    it('a zone with stations cannot be deleted (409)', async () => {
      const res = await http()
        .delete(`/api/admin/delivery/zones/${zoneBId}`)
        .set(asAdmin())
        .expect(409);
      expect(res.body.code).toBe('DELIVERY_ZONE_IN_USE');
    });
  });
});
