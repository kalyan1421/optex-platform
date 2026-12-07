import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { getTestDb, loadEnvLocal } from './lib/test-db';

/**
 * Day-2 acceptance: the launch-sprint order flows end to end against the REAL
 * local stack — storefront, API and database, with no `page.route` mocks.
 *
 * Requires the API to run with `PAYMENTS_MODE=mock` and `COD_ENABLED=true`
 * (contracts C3, C8, C9): no payment provider is contacted, but every order,
 * stock movement, transaction row and credit goes through the same code path
 * a real payment uses. The suite checks that mode first and fails loudly if
 * the API is in any other mode, rather than reporting confusing timeouts.
 *
 * Each case asserts what the customer sees AND what the database/API holds
 * afterwards. Customers are throwaway `@optex-test.local` users created with
 * the service-role key and removed by `global-teardown.ts` (along with their
 * orders and payment rows).
 *
 * Phone numbers end in `111`, which the mock never settles on its own (C3), so
 * every outcome here comes from the test-payment screen's buttons, not from
 * the ~8 s auto-success fallback racing the test.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:1111';
const PASSWORD = 'TestPassword123!';
const NEVER_SETTLES_PHONE = '0712000111';
const SCREENSHOT_DIR = process.env.DAY2_SCREENSHOT_DIR;

test.describe.configure({ mode: 'serial' });

interface Customer {
  email: string;
  authUserId: string;
  accessToken: string;
}

const db = () => getTestDb();

async function createCustomer(label: string): Promise<Customer> {
  loadEnvLocal();
  const email = `day2-${label}-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;
  const { data, error } = await db().auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: `Day2 ${label}` },
  });
  if (error || !data.user) throw error ?? new Error('createUser returned no user');
  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );
  const { data: s, error: e } = await anon.auth.signInWithPassword({ email, password: PASSWORD });
  if (e || !s.session) throw e ?? new Error('no session');
  return { email, authUserId: data.user.id, accessToken: s.session.access_token };
}

/** Throwaway Branch Manager (holds `orders.write`, needs no TOTP step-up). */
async function createBranchManager(branchId: string): Promise<string> {
  const email = `day2-staff-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;
  const { error } = await db().auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    app_metadata: { role: 'branch_manager', branch_id: branchId },
  });
  if (error) throw error;
  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );
  const { data, error: e } = await anon.auth.signInWithPassword({ email, password: PASSWORD });
  if (e || !data.session) throw e ?? new Error('no staff session');
  return data.session.access_token;
}

async function signInThroughUi(page: Page, c: Customer, redirect = '/profile') {
  await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`);
  await page.getByPlaceholder('Enter your email').fill(c.email);
  await page.getByPlaceholder('Enter your password').fill(PASSWORD);
  await page.getByRole('button', { name: /^(sign in|log in|login)$/i }).click();
  await page.waitForURL((u) => u.pathname.startsWith(redirect), { timeout: 20_000 });
}

/** The 24 owner-photographed frames (migration 0055): relative `/products/` images. */
async function photoProducts() {
  const { data, error } = await db().from('products').select('id, slug, name, images, is_active');
  if (error) throw error;
  return (data ?? []).filter((p) => String(p.images?.[0] ?? '').startsWith('/products/'));
}

async function totalStock(productId: string): Promise<number> {
  const { data, error } = await db().from('inventory').select('stock').eq('product_id', productId);
  if (error) throw error;
  return (data ?? []).reduce((n, r) => n + (r.stock as number), 0);
}

async function orderRow(orderId: string) {
  const { data, error } = await db()
    .from('orders')
    .select(
      'id, order_number, status, payment_status, payment_method, payment_reference, total_kes, branch_id',
    )
    .eq('id', orderId)
    .single();
  if (error) throw error;
  return data as {
    id: string;
    order_number: string;
    status: string;
    payment_status: string;
    payment_method: string;
    payment_reference: string | null;
    total_kes: number;
    branch_id: string | null;
  };
}

async function apiGet(pathname: string, token: string) {
  const res = await fetch(`${API_URL}/api${pathname}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function addToCart(page: Page, slug: string) {
  await page.goto(`/product/${slug}`);
  const add = page.getByRole('button', { name: /add to cart/i }).first();
  await expect(add).toBeEnabled();
  await add.click();
  await page.waitForURL('**/cart');
}

/** Fill the checkout form, choose a method, place the order. */
async function placeOrder(page: Page, method: 'cod' | 'mpesa' | 'pesapal') {
  await page.goto('/checkout');
  // The form prefills from the profile (full_name "Day2 <label>") after it
  // loads; typing before that lands mid-prefill, so wait for it first.
  await expect(page.getByPlaceholder('Jane')).toHaveValue('Day2');
  await page.getByPlaceholder('Jane').fill('Day2');
  await page.getByPlaceholder('Doe').fill('Acceptance');
  await page.getByPlaceholder('123 Vision Avenue').fill('1 Acceptance Road');
  await page.getByPlaceholder('London').fill('Nairobi');
  await page.getByPlaceholder('0712 345 678').fill(NEVER_SETTLES_PHONE);
  await page.locator('select').first().selectOption('Nairobi');

  await page.getByRole('heading', { name: /payment information/i }).click();
  const radio = {
    cod: page.getByRole('radio', { name: /^cash on delivery/i }),
    mpesa: page.getByRole('radio', { name: /^m-pesa/i }),
    pesapal: page.getByRole('radio', { name: /^pesapal/i }),
  }[method];
  if (method === 'cod') {
    // C8: COD is offered first and preselected.
    await expect(page.getByRole('radio').first()).toHaveAccessibleName(/^cash on delivery/i);
    await expect(radio).toBeChecked();
  } else {
    await radio.check();
  }
  await page.getByRole('button', { name: /^place order$/i }).click();
}

/** Newest order for a customer (the one just placed). */
async function latestOrderId(authUserId: string): Promise<string> {
  const { data: cust, error } = await db()
    .from('customers')
    .select('id')
    .eq('auth_user_id', authUserId)
    .single();
  if (error) throw error;
  const { data, error: e } = await db()
    .from('orders')
    .select('id')
    .eq('customer_id', cust.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .single();
  if (e) throw e;
  return data.id as string;
}

async function screenshot(page: Page, name: string) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, name), fullPage: true });
}

/** All 24 photographed frames (case e checks every one is listed). */
let products: Awaited<ReturnType<typeof photoProducts>> = [];
/**
 * Cases a-d pick a different frame each so stock checks never overlap, and
 * only frames with stock left: a local stack keeps the orders earlier runs
 * placed and each frame starts with 2 units (migration 0055), so the first
 * few frames run out after a couple of local runs. CI starts fresh.
 */
const inStock: typeof products = [];

test.beforeAll(async () => {
  const res = await fetch(`${API_URL}/api/payments/config`);
  const cfg = await res.json();
  expect(cfg, 'API must run with PAYMENTS_MODE=mock and COD_ENABLED=true').toMatchObject({
    mode: 'mock',
    methods: ['cod', 'mpesa', 'pesapal'],
  });
  products = (await photoProducts()).filter((p) => p.is_active);
  expect(products).toHaveLength(24);
  for (const p of products) {
    if ((await totalStock(p.id)) > 0) inStock.push(p);
  }
  expect(inStock.length, 'cases a-d need four photographed frames in stock').toBeGreaterThanOrEqual(
    4,
  );
});

test('a) COD order on a photographed frame: pay-on-delivery confirmation, received/pending, stock deducted, then cash collected', async ({
  page,
}) => {
  const product = inStock[0];
  const customer = await createCustomer('cod');
  const stockBefore = await totalStock(product.id);

  await signInThroughUi(page, customer);
  await addToCart(page, product.slug);
  await placeOrder(page, 'cod');

  await page.waitForURL('**/order-confirmation/**');
  const orderId = page.url().split('/order-confirmation/')[1].split(/[?#]/)[0];
  const row = await orderRow(orderId);
  const totalLabel = `KES ${Number(row.total_kes).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

  // UI: "Order placed — pay KES X on delivery", never "paid" or an error.
  await expect(page.getByTestId('order-heading')).toHaveText(/order placed/i);
  await expect(page.getByText(`Pay ${totalLabel} on delivery`, { exact: false })).toBeVisible();
  await expect(page.getByText(/^pay on delivery$/i)).toBeVisible();
  await expect(page.getByTestId('order-payment-panel')).toHaveCount(0); // no pay-again for COD
  await expect(page.getByTestId('order-heading')).not.toHaveText(
    /confirmed|awaiting|not completed/i,
  );
  await screenshot(page, 'cod-confirmation.png');

  // DB: received (never pending_payment, so it cannot expire), unpaid, stock deducted.
  expect(row.payment_method).toBe('cod');
  expect(row.status).toBe('received');
  expect(row.payment_status).toBe('pending');
  expect(await totalStock(product.id)).toBe(stockBefore - 1);

  // API: the customer's own view agrees, and offers no expiry.
  const mine = await apiGet(`/orders/${orderId}`, customer.accessToken);
  expect(mine.status).toBe(200);
  expect(mine.body).toMatchObject({
    paymentMethod: 'cod',
    status: 'received',
    paymentStatus: 'pending',
    expiresAt: null,
  });

  // Staff mark the cash collected through the real admin endpoint (C8).
  expect(row.branch_id, 'place_order stamps the fulfilling branch').toBeTruthy();
  const staffToken = await createBranchManager(row.branch_id!);
  const res = await fetch(`${API_URL}/api/admin/orders/${orderId}/cod-collected`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ note: 'Day-2 acceptance' }),
  });
  expect(res.status, await res.clone().text()).toBeLessThan(300);

  const after = await orderRow(orderId);
  expect(after.payment_status).toBe('paid');
  expect(after.payment_reference).toBe(`COD-${row.order_number}`);
  const { data: audit, error } = await db()
    .from('audit_log')
    .select('action, resource_type, resource_id')
    .eq('resource_id', orderId)
    .eq('action', 'orders.cod_collected');
  if (error) throw error;
  expect(audit).toHaveLength(1);

  // A second click is refused, not written twice.
  const again = await fetch(`${API_URL}/api/admin/orders/${orderId}/cod-collected`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  expect(again.status).toBe(409);

  // And the customer now sees it as paid.
  await page.reload();
  await expect(page.getByTestId('order-heading')).toHaveText(/order confirmed/i);
});

test('b) M-Pesa via the test-payment screen: Simulate success pays the order with a MOCK receipt', async ({
  page,
}) => {
  const customer = await createCustomer('mpesa-ok');
  await signInThroughUi(page, customer);
  await addToCart(page, inStock[1].slug);
  await placeOrder(page, 'mpesa');

  await expect(page.getByRole('heading', { name: /complete your payment/i })).toBeVisible();
  await expect(page.getByTestId('test-mode-banner')).toBeVisible();
  await expect(page.getByTestId('mpesa-waiting')).toBeVisible();
  const orderId = await latestOrderId(customer.authUserId);
  expect((await orderRow(orderId)).status).toBe('pending_payment');

  await page.getByRole('link', { name: /open test payment screen/i }).click();
  await page.waitForURL('**/payment/test?**');
  const url = new URL(page.url());
  expect(url.searchParams.get('method')).toBe('mpesa');
  expect(url.searchParams.get('ref')).toMatch(/^ws_MOCK_/);
  await expect(page.getByText(/test payment — no real money/i)).toBeVisible();
  const { order_number } = await orderRow(orderId);
  await expect(page.getByText(order_number)).toBeVisible();
  await screenshot(page, 'test-payment-screen-mpesa.png');

  await page.getByRole('button', { name: /simulate success/i }).click();
  await page.waitForURL(`**/order-confirmation/${orderId}`);
  await expect(page.getByTestId('order-heading')).toHaveText(/order confirmed/i);
  await expect(page.getByTestId('payment-receipt')).toContainText(/MOCK/);

  const row = await orderRow(orderId);
  expect(row.payment_status).toBe('paid');
  expect(row.status).not.toBe('pending_payment');
  expect(row.payment_reference).toMatch(/^MOCK/);
  const mine = await apiGet(`/orders/${orderId}`, customer.accessToken);
  expect(mine.body.paymentStatus).toBe('paid');
  expect(mine.body.paymentReference).toMatch(/^MOCK/);
});

test('c) M-Pesa failure shows the failed state with Pay again, and paying again succeeds', async ({
  page,
}) => {
  const customer = await createCustomer('mpesa-fail');
  await signInThroughUi(page, customer);
  await addToCart(page, inStock[2].slug);
  await placeOrder(page, 'mpesa');
  await expect(page.getByTestId('mpesa-waiting')).toBeVisible();
  const orderId = await latestOrderId(customer.authUserId);

  await page.getByRole('link', { name: /open test payment screen/i }).click();
  await page.waitForURL('**/payment/test?**');
  const firstRef = new URL(page.url()).searchParams.get('ref');
  await page.getByRole('button', { name: /simulate failure/i }).click();

  await page.waitForURL(`**/order-confirmation/${orderId}**`);
  await expect(page.getByTestId('order-heading')).toHaveText(/payment not completed/i);
  await expect(page.getByTestId('payment-error')).toBeVisible();
  const payAgain = page.getByRole('button', { name: /pay again/i });
  await expect(payAgain).toBeVisible();

  // DB: the attempt failed, the order is still awaiting payment and payable.
  const { data: failedTx, error } = await db()
    .from('mpesa_transactions')
    .select('status')
    .eq('mpesa_ref', firstRef) // a failed attempt never swaps in a receipt
    .single();
  if (error) throw error;
  expect(failedTx.status).toBe('failed');
  let row = await orderRow(orderId);
  expect(row.status).toBe('pending_payment');
  expect(row.payment_status).not.toBe('paid');

  // Pay again → a new prompt → succeed on the test screen.
  await payAgain.click();
  await expect(page.getByTestId('mpesa-waiting')).toBeVisible();
  await page.getByRole('link', { name: /open test payment screen/i }).click();
  await page.waitForURL('**/payment/test?**');
  const secondRef = new URL(page.url()).searchParams.get('ref');
  expect(secondRef).toMatch(/^ws_MOCK_/);
  expect(secondRef).not.toBe(firstRef);
  await page.getByRole('button', { name: /simulate success/i }).click();

  await page.waitForURL(`**/order-confirmation/${orderId}`);
  await expect(page.getByTestId('order-heading')).toHaveText(/order confirmed/i);
  row = await orderRow(orderId);
  expect(row.payment_status).toBe('paid');
  expect(row.payment_reference).toMatch(/^MOCK/);
});

test('d) Pesapal via the test screen returns through /payment/pesapal/return and pays the order', async ({
  page,
}) => {
  const customer = await createCustomer('pesapal');
  await signInThroughUi(page, customer);
  await addToCart(page, inStock[3].slug);
  await placeOrder(page, 'pesapal');

  // Mock initiate redirects straight to the test screen (C9).
  await page.waitForURL('**/payment/test?**');
  const url = new URL(page.url());
  expect(url.searchParams.get('method')).toBe('pesapal');
  const ref = url.searchParams.get('ref');
  expect(ref).toMatch(/^MOCK-/);
  const orderId = url.searchParams.get('orderId')!;
  await expect(page.getByText(/pesapal \(simulated\)/i)).toBeVisible();
  await screenshot(page, 'test-payment-screen-pesapal.png');

  const returned = page.waitForURL('**/payment/pesapal/return?**');
  await page.getByRole('button', { name: /simulate success/i }).click();
  await returned;
  expect(new URL(page.url()).searchParams.get('OrderTrackingId')).toBe(ref);

  await page.waitForURL(`**/order-confirmation/${orderId}`);
  await expect(page.getByTestId('order-heading')).toHaveText(/order confirmed/i);

  const row = await orderRow(orderId);
  expect(row.payment_method).toBe('pesapal');
  expect(row.payment_status).toBe('paid');
  const { data: tx, error } = await db()
    .from('pesapal_transactions')
    .select('status')
    .eq('pesapal_order_id', ref)
    .single();
  if (error) throw error;
  expect(tx.status).toBe('matched');
});

test('e) /shop lists the 24 photographed frames, not the retired lens2cart catalogue, and their images load', async ({
  page,
}) => {
  const { data: all, error } = await db().from('products').select('slug, is_active, images');
  if (error) throw error;
  const retired = (all ?? []).filter((p) =>
    String(p.images?.[0] ?? '').startsWith('https://lens2cart.com/'),
  );
  expect(retired).toHaveLength(12);
  expect(retired.every((p) => p.is_active === false)).toBe(true);

  // /shop paginates 12 per page on the client; walk every page.
  const listed = new Set<string>();
  await page.goto('/shop');
  const summary = page.locator('#main-content').getByText(/showing \d+–\d+ of (\d+) products/i);
  await expect(summary).toBeVisible();
  const total = Number((await summary.textContent())!.match(/of (\d+)/)![1]);
  for (let p = 1; p <= Math.ceil(total / 12); p++) {
    if (p > 1) await page.goto(`/shop?page=${p}`);
    await expect(
      page.locator('#main-content').getByText(`Showing ${(p - 1) * 12 + 1}–`),
    ).toBeVisible();
    for (const href of await page
      .locator('a[href^="/product/"]')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href')))) {
      if (href) listed.add(href.replace('/product/', ''));
    }
    // Every product image on the page actually decoded.
    const broken = await page
      .locator('#main-content img[alt]')
      .evaluateAll((imgs) =>
        (imgs as HTMLImageElement[])
          .filter((i) => i.complete && i.naturalWidth === 0)
          .map((i) => i.currentSrc || i.src),
      );
    expect(broken, `broken images on /shop page ${p}`).toEqual([]);
  }

  for (const p of products) expect(listed, `${p.slug} on /shop`).toContain(p.slug);
  for (const r of retired) expect(listed, `${r.slug} must not be on /shop`).not.toContain(r.slug);

  // Each frame's two photos are served by the storefront itself (C10).
  for (const p of products) {
    expect(p.images).toHaveLength(2);
    for (const src of p.images as string[]) {
      expect(src).toMatch(/^\/products\/[^/]+\/(front|angle)\.webp$/);
      const res = await page.request.get(src);
      expect(res.status(), src).toBe(200);
      expect(res.headers()['content-type'], src).toContain('image/webp');
    }
  }
});
