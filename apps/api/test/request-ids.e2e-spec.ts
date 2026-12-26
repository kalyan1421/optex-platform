import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppModule } from '../src/app.module';

/**
 * Requests that are sent twice (migrations 0110 and 0111).
 *
 * The server does the work, the answer is lost, and the client sends the same
 * thing again. With the same `requestId` both sends together must do it once,
 * whether the second comes after the first has finished or while it is running.
 */
describe('Request ids (e2e)', () => {
  let app: INestApplication;
  let db: SupabaseClient;
  let anon: SupabaseClient;
  let token: string;
  let otherToken: string;
  let customerId: string;
  let cartId: string;
  let categoryId: string;
  let frameId: string;
  let secondId: string;
  let orderId: string;
  const userIds: string[] = [];

  const PASSWORD = 'TestPassword123!';
  const CATEGORY_SLUG = 'e2e-request-ids';
  const SKUS = ['E2E-REQID-A', 'E2E-REQID-B'];
  const PDF_BYTES = Buffer.from('%PDF-1.4 e2e fixture, not a real PDF');
  const AT_ONCE = 6;

  let made = 0;
  const newId = () => `e2e-${Date.now()}-${(made += 1)}`;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  async function newAccount(): Promise<{ token: string; userId: string }> {
    const email = `reqid-e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;
    const { data, error } = await anon.auth.signUp({ email, password: PASSWORD });
    if (error) throw error;
    userIds.push(data.user!.id);
    return { token: data.session!.access_token, userId: data.user!.id };
  }

  const add = (body: Record<string, unknown>, requestId?: string, as = token) =>
    http()
      .post(`/api/cart/items${requestId ? `?requestId=${requestId}` : ''}`)
      .set(auth(as))
      .send(body);

  async function lines(): Promise<{ product_id: string; quantity: number }[]> {
    const { data, error } = await db
      .from('cart_items')
      .select('product_id, quantity')
      .eq('cart_id', cartId);
    if (error) throw error;
    return data!;
  }

  async function prescriptionFiles(): Promise<string[]> {
    const { data, error } = await db.storage.from('prescriptions').list(customerId);
    if (error) throw error;
    return data!.map((f) => f.name);
  }

  async function prescriptionRows(requestId: string): Promise<{ id: string }[]> {
    const { data, error } = await db
      .from('prescriptions')
      .select('id')
      .eq('customer_id', customerId)
      .eq('request_id', requestId);
    if (error) throw error;
    return data!;
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    await app.init();

    const options = { auth: { persistSession: false } };
    db = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_SERVICE_ROLE_KEY as string,
      options,
    );
    anon = createClient(
      process.env.SUPABASE_URL as string,
      process.env.SUPABASE_ANON_KEY as string,
      options,
    );

    const primary = await newAccount();
    token = primary.token;
    otherToken = (await newAccount()).token;

    await db.from('products').delete().in('sku', SKUS);
    await db.from('categories').delete().eq('slug', CATEGORY_SLUG);
    const { data: category, error: categoryError } = await db
      .from('categories')
      .insert({ slug: CATEGORY_SLUG, name: 'E2E Request Ids' })
      .select('id')
      .single();
    if (categoryError) throw categoryError;
    categoryId = category!.id;

    const { data: products, error: productError } = await db
      .from('products')
      .insert(
        SKUS.map((sku) => ({
          sku,
          slug: sku.toLowerCase(),
          name: sku,
          category_id: categoryId,
          price_kes: 3500,
          is_active: true,
        })),
      )
      .select('id, sku');
    if (productError) throw productError;
    frameId = products!.find((p) => p.sku === SKUS[0])!.id;
    secondId = products!.find((p) => p.sku === SKUS[1])!.id;
    // No stock rows means "not counted yet", which "Buy again" treats as
    // available. The rows made for a new product say zero.
    await db.from('inventory').delete().in('product_id', [frameId, secondId]);

    cartId = (await http().get('/api/cart').set(auth(token)).expect(200)).body.cartId;
    const { data: customer } = await db
      .from('customers')
      .select('id')
      .eq('auth_user_id', primary.userId)
      .single();
    customerId = customer!.id;

    const { data: order, error: orderError } = await db
      .from('orders')
      .insert({
        customer_id: customerId,
        subtotal_kes: 10500,
        total_kes: 10500,
        payment_method: 'cod',
        shipping: {},
      })
      .select('id')
      .single();
    if (orderError) throw orderError;
    orderId = order!.id;
    const { error: itemsError } = await db.from('order_items').insert([
      { order_id: orderId, product_id: frameId, quantity: 2, unit_price_kes: 3500 },
      { order_id: orderId, product_id: secondId, quantity: 1, unit_price_kes: 3500 },
    ]);
    if (itemsError) throw itemsError;
  });

  beforeEach(async () => {
    await db.from('cart_items').delete().eq('cart_id', cartId);
  });

  afterAll(async () => {
    const files = await prescriptionFiles();
    if (files.length > 0) {
      await db.storage.from('prescriptions').remove(files.map((f) => `${customerId}/${f}`));
    }
    // Neither cascades from the customer, so both go before the accounts.
    await db.from('prescriptions').delete().eq('customer_id', customerId);
    await db.from('orders').delete().eq('id', orderId);
    for (const id of userIds) await db.auth.admin.deleteUser(id);
    await db.from('products').delete().in('sku', SKUS);
    await db.from('categories').delete().eq('id', categoryId);
    await app.close();
  });

  describe('adding to the cart', () => {
    it('adds once when the same id comes again, and answers with the cart', async () => {
      const id = newId();
      await add({ productId: frameId, quantity: 2 }, id).expect(201);
      const again = await add({ productId: frameId, quantity: 2 }, id).expect(201);
      expect(again.body.itemCount).toBe(2);
      expect(again.body.repeat).toEqual({ inCart: true });
      expect(await lines()).toEqual([{ product_id: frameId, quantity: 2 }]);
    });

    it('adds once when the same id comes several times at the same moment', async () => {
      const id = newId();
      const answers = await Promise.all(
        Array.from({ length: AT_ONCE }, () => add({ productId: frameId }, id)),
      );
      expect(answers.map((r) => r.status)).toEqual(Array(AT_ONCE).fill(201));
      expect(await lines()).toEqual([{ product_id: frameId, quantity: 1 }]);
      // One of them added it; the others say that it had been done.
      const repeats = answers.map((r) => r.body.repeat).filter(Boolean);
      expect(repeats).toEqual(Array(AT_ONCE - 1).fill({ inCart: true }));
    });

    it('adds every time for different ids, and into one line', async () => {
      const answers = await Promise.all(
        Array.from({ length: AT_ONCE }, () => add({ productId: frameId }, newId())),
      );
      expect(answers.map((r) => r.status)).toEqual(Array(AT_ONCE).fill(201));
      expect(await lines()).toEqual([{ product_id: frameId, quantity: AT_ONCE }]);
    });

    it('works as before without an id', async () => {
      await add({ productId: frameId }).expect(201);
      await add({ productId: frameId }).expect(201);
      expect(await lines()).toEqual([{ product_id: frameId, quantity: 2 }]);
    });

    it('does not add again what the customer has since taken out', async () => {
      const id = newId();
      const first = await add({ productId: frameId }, id).expect(201);
      await http().delete(`/api/cart/items/${first.body.items[0].id}`).set(auth(token)).expect(200);
      const again = await add({ productId: frameId }, id).expect(201);
      expect(again.body.items).toEqual([]);
      expect(again.body.repeat).toEqual({ inCart: false });
    });

    it('does not take the same frame in another configuration for the one that has gone', async () => {
      const black = { productId: frameId, lensOption: { frameColor: 'black', tint: 'grey' } };
      const id = newId();
      const first = await add(black, id).expect(201);
      expect(first.body.repeat).toBeUndefined();
      const lineId = first.body.items[0].id;
      await add({ productId: frameId, lensOption: { frameColor: 'gold' } }).expect(201);
      await add({ productId: frameId }).expect(201);
      expect((await add(black, id).expect(201)).body.repeat).toEqual({ inCart: true });

      await http().delete(`/api/cart/items/${lineId}`).set(auth(token)).expect(200);
      const again = await add(black, id).expect(201);
      expect(again.body.repeat).toEqual({ inCart: false });
      expect(again.body.items).toHaveLength(2);
    });

    it('says nothing about an add from before it was noted what went in (0111)', async () => {
      const id = newId();
      const { error } = await db
        .from('cart_add_requests')
        .insert({ cart_id: cartId, request_id: id });
      if (error) throw error;
      const again = await add({ productId: frameId }, id).expect(201);
      expect(again.body.items).toEqual([]);
      expect(again.body).not.toHaveProperty('repeat');
    });

    it('confirms an earlier add although the frame was retired in between', async () => {
      const id = newId();
      await add({ productId: secondId }, id).expect(201);
      await db.from('products').update({ is_active: false }).eq('id', secondId);
      try {
        await add({ productId: secondId }, id).expect(201);
        await add({ productId: secondId }, newId()).expect(404);
      } finally {
        await db.from('products').update({ is_active: true }).eq('id', secondId);
      }
    });

    it('does not use an id up on a refused add', async () => {
      const id = newId();
      await add({ productId: frameId, quantity: 60 }).expect(201);
      const refused = await add({ productId: frameId, quantity: 60 }, id).expect(400);
      expect(refused.body.message).toBe('Cart quantity cannot exceed 100 items.');
      await db.from('cart_items').delete().eq('cart_id', cartId);
      await add({ productId: frameId, quantity: 60 }, id).expect(201);
      expect(await lines()).toEqual([{ product_id: frameId, quantity: 60 }]);
    });

    it('keeps the ids of two customers apart', async () => {
      const id = newId();
      await add({ productId: frameId }, id).expect(201);
      const theirs = await add({ productId: frameId }, id, otherToken).expect(201);
      expect(theirs.body.itemCount).toBe(1);
    });

    it('finds the line again when its options come in another order', async () => {
      await add({ productId: frameId, lensOption: { frameColor: 'black', tint: 'grey' } }).expect(
        201,
      );
      await add({ productId: frameId, lensOption: { tint: 'grey', frameColor: 'black' } }).expect(
        201,
      );
      expect(await lines()).toEqual([{ product_id: frameId, quantity: 2 }]);
    });

    it.each(['short', 'has%20a%20space', `x${'y'.repeat(64)}`])(
      'refuses the malformed id "%s"',
      async (id) => {
        await add({ productId: frameId }, id).expect(400);
        expect(await lines()).toEqual([]);
      },
    );

    it('forgets ids after 90 days', async () => {
      const old = newId();
      const { error } = await db.from('cart_add_requests').insert({
        cart_id: cartId,
        request_id: old,
        created_at: new Date(Date.now() - 91 * 86_400_000).toISOString(),
      });
      if (error) throw error;
      await add({ productId: frameId }, newId()).expect(201);
      const { data } = await db
        .from('cart_add_requests')
        .select('request_id')
        .eq('cart_id', cartId)
        .eq('request_id', old);
      expect(data).toEqual([]);
    });

    it('is closed to customers talking to the database directly', async () => {
      const mine = createClient(
        process.env.SUPABASE_URL as string,
        process.env.SUPABASE_ANON_KEY as string,
        { auth: { persistSession: false }, global: { headers: auth(token) } },
      );
      const read = await mine.from('cart_add_requests').select('request_id');
      expect(read.error?.code).toBe('42501');
      const call = await mine.rpc('add_cart_item', {
        p_cart_id: cartId,
        p_product_id: frameId,
        p_quantity: 1,
        p_lens_option: null,
        p_request_id: newId(),
      });
      expect(call.error?.code).toBe('42501');
      expect(await lines()).toEqual([]);
    });
  });

  describe('Buy again', () => {
    const again = (id: string) =>
      http().post(`/api/orders/${orderId}/reorder?requestId=${id}`).set(auth(token));
    const bought = () =>
      expect.arrayContaining([
        { product_id: frameId, quantity: 2 },
        { product_id: secondId, quantity: 1 },
      ]);

    it('adds the order once when the same id comes again', async () => {
      const id = newId();
      await again(id).expect(200);
      const second = await again(id).expect(200);
      expect(second.body).toMatchObject({
        added: 2,
        unavailable: [],
        repeat: { inCart: true },
      });
      expect(await lines()).toEqual(bought());
      const more = await again(newId()).expect(200);
      expect(more.body).not.toHaveProperty('repeat');
      expect((await lines()).reduce((sum, l) => sum + l.quantity, 0)).toBe(6);
    });

    it('adds the order once when the same id comes twice at the same moment', async () => {
      const id = newId();
      await Promise.all([again(id).expect(200), again(id).expect(200)]);
      const after = await lines();
      expect(after).toHaveLength(2);
      expect(after).toEqual(bought());
    });

    it('says when nothing of an earlier try is left in the cart', async () => {
      const id = newId();
      await again(id).expect(200);
      const remove = (productId: string) =>
        db.from('cart_items').delete().eq('cart_id', cartId).eq('product_id', productId);
      await remove(frameId);
      expect((await again(id).expect(200)).body.repeat).toEqual({ inCart: true });
      await remove(secondId);
      expect((await again(id).expect(200)).body.repeat).toEqual({ inCart: false });
      expect(await lines()).toEqual([]);
    });

    it('is no repeat when it completes a try that failed half-way', async () => {
      const id = newId();
      await db.from('products').update({ is_active: false }).eq('id', secondId);
      try {
        await again(id).expect(200);
      } finally {
        await db.from('products').update({ is_active: true }).eq('id', secondId);
      }
      const completed = await again(id).expect(200);
      expect(completed.body).toMatchObject({ added: 2 });
      expect(completed.body).not.toHaveProperty('repeat');
      expect(await lines()).toEqual(bought());
    });
  });

  describe('sending a prescription', () => {
    // 20 a minute per caller, which one run of this block nearly uses up.
    const limit = process.env.UPLOAD_RATE_LIMIT;
    beforeAll(() => {
      process.env.UPLOAD_RATE_LIMIT = '1000';
    });
    afterAll(() => {
      if (limit === undefined) delete process.env.UPLOAD_RATE_LIMIT;
      else process.env.UPLOAD_RATE_LIMIT = limit;
    });

    const upload = (requestId?: string) =>
      http()
        .post(`/api/prescriptions/upload${requestId ? `?requestId=${requestId}` : ''}`)
        .set(auth(token))
        .field('pd', '62')
        .attach('file', PDF_BYTES, 'rx.pdf');
    const manual = (requestId?: string, as = token) =>
      http()
        .post(`/api/prescriptions/manual${requestId ? `?requestId=${requestId}` : ''}`)
        .set(auth(as))
        .send({ sphere_od: -1.25, sphere_os: -1.5, pd: 62 });

    it('stores an upload once when the same id comes again', async () => {
      const id = newId();
      const before = (await prescriptionFiles()).length;
      const first = await upload(id).expect(201);
      const again = await upload(id).expect(201);
      expect(again.body).toEqual(first.body);
      expect(await prescriptionRows(id)).toEqual([{ id: first.body.id }]);
      expect(await prescriptionFiles()).toHaveLength(before + 1);
    });

    it('stores an upload once, file included, when copies arrive together', async () => {
      const id = newId();
      const before = (await prescriptionFiles()).length;
      const answers = await Promise.all([upload(id), upload(id), upload(id)]);
      expect(answers.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(new Set(answers.map((r) => r.body.id)).size).toBe(1);
      expect(await prescriptionRows(id)).toHaveLength(1);
      expect(await prescriptionFiles()).toHaveLength(before + 1);
      // The file left behind is the one the row names.
      await http()
        .get(`/api/prescriptions/${answers[0].body.id}/download`)
        .set(auth(token))
        .expect(200);
    });

    it('stores typed-in values once, one after the other and together', async () => {
      const id = newId();
      const first = await manual(id).expect(201);
      const again = await manual(id).expect(201);
      expect(again.body).toEqual(first.body);

      const other = newId();
      const answers = await Promise.all(Array.from({ length: AT_ONCE }, () => manual(other)));
      expect(answers.map((r) => r.status)).toEqual(Array(AT_ONCE).fill(201));
      expect(new Set(answers.map((r) => r.body.id)).size).toBe(1);
      expect(await prescriptionRows(other)).toHaveLength(1);
    });

    it('stores two without an id, and keeps the ids of two customers apart', async () => {
      const [a, b] = [await upload().expect(201), await upload().expect(201)];
      expect(a.body.id).not.toBe(b.body.id);

      const id = newId();
      const mine = await manual(id).expect(201);
      const theirs = await manual(id, otherToken).expect(201);
      expect(theirs.body.id).not.toBe(mine.body.id);
      expect(theirs.body.customer_id).not.toBe(customerId);
      await db.from('prescriptions').delete().eq('id', theirs.body.id);
    });

    it('refuses a malformed id before storing anything', async () => {
      const before = await prescriptionFiles();
      await upload('short').expect(400);
      expect(await prescriptionFiles()).toEqual(before);
    });
  });
});
