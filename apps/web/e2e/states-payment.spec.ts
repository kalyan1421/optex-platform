import { test, expect, type Page } from '@playwright/test';
import { mockApi, pendingOrder, type Handlers, type TestSession } from './lib/mock-api';
import { signUpSession, useSession } from './lib/signed-in';
import { interactive } from './lib/interactive';
import { cartOf, DOWN, fillAddress, SHOP } from './lib/shop-fixtures';

/** Paying, and the order pages, when an answer is late, missing or bad news. */

test.describe.configure({ timeout: 120_000 });

let session: TestSession;
test.beforeAll(async () => {
  session = await signUpSession();
});

const ORDER_ID = 'order-e2e-1';
const ORDER = `GET /orders/${ORDER_ID}`;
const homeDelivery = { option: 'delivery', zone: null, pickupStation: null, sameDay: false };

async function open(page: Page, baseURL: string, path: string, handlers: Handlers) {
  const calls = await mockApi(page, session, { ...SHOP, ...handlers });
  await useSession(page, session, baseURL);
  await page.goto(path);
  return calls;
}

test('back from Pesapal while the API is down: not "not matched", and Try again works', async ({
  page,
  baseURL,
}) => {
  let down = true;
  await open(page, baseURL!, '/payment/pesapal/return?OrderTrackingId=t-1', {
    'GET /payments/pesapal/status': (req, url) =>
      down
        ? DOWN(req, url)
        : { orderTrackingId: 't-1', orderId: ORDER_ID, status: 'matched', paid: true },
    [ORDER]: () => pendingOrder({ paymentStatus: 'paid', status: 'processing' }),
  });
  await expect(page.getByText('We could not check your payment yet')).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText(/could not match/i)).toHaveCount(0);
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.waitForURL(`**/order-confirmation/${ORDER_ID}`, { timeout: 60_000 });
});

test('a declined Pesapal payment is said on the order page', async ({ page, baseURL }) => {
  await open(page, baseURL!, '/payment/pesapal/return?OrderTrackingId=t-1', {
    'GET /payments/pesapal/status': () => ({
      orderTrackingId: 't-1',
      orderId: ORDER_ID,
      status: 'failed',
      paid: false,
    }),
    [ORDER]: () => pendingOrder({ paymentMethod: 'pesapal' }),
  });
  await expect(page.getByRole('heading', { name: 'Payment not completed' })).toBeVisible({
    timeout: 60_000,
  });
});

test('the M-Pesa screen keeps looking after 90 seconds, and offers Check again', async ({
  page,
  baseURL,
}) => {
  let paid = false;
  let checks = 0;
  await page.clock.install();
  await open(page, baseURL!, '/checkout', {
    'GET /payments/config': () => ({ mode: 'mock', methods: ['mpesa'], promoCodes: false }),
    'GET /cart': () => cartOf(1),
    'POST /checkout': () => ({ order: pendingOrder() }),
    'POST /payments/mpesa/stk-push': () => ({ checkoutRequestId: 'ws_1' }),
    'POST /payments/mpesa/query': () => {
      checks += 1;
      return { checkoutRequestId: 'ws_1', status: 'pending', paid: false };
    },
    [ORDER]: () => {
      checks += 1;
      return pendingOrder(paid ? { paymentStatus: 'paid', status: 'processing' } : {});
    },
  });
  const first = page.getByPlaceholder('Jane');
  await expect(first).toBeVisible({ timeout: 45_000 });
  await interactive(first);
  await fillAddress(page);
  await page.getByRole('button', { name: /^place order$/i }).click();
  await expect(page.getByTestId('mpesa-waiting')).toBeVisible();

  await page.clock.runFor(100_000);
  await expect(page.getByText(/haven.t received confirmation yet/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check again' })).toBeVisible();

  checks = 0;
  await page.clock.runFor(35_000);
  await expect.poll(() => checks).toBeGreaterThan(0);

  paid = true;
  await page.clock.runFor(20_000);
  await page.waitForURL(`**/order-confirmation/${ORDER_ID}`, { timeout: 45_000 });
});

test('when the time to pay runs out the page says so and offers to order again', async ({
  page,
  baseURL,
}) => {
  const expiresAt = new Date(Date.now() + 25_000).toISOString();
  await open(page, baseURL!, `/order-confirmation/${ORDER_ID}`, {
    [ORDER]: () => pendingOrder({ expiresAt }),
  });
  await expect(page.getByTestId('order-payment-panel')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Payment window expired' })).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByRole('button', { name: /buy again/i })).toBeVisible();
  await expect(page.getByText(/nothing has been charged/i)).toHaveCount(0);
});

test('an order collected at a branch is not described as a delivery', async ({ page, baseURL }) => {
  const pickup = pendingOrder({
    paymentMethod: 'cod',
    status: 'processing',
    expiresAt: null,
    delivery: { ...homeDelivery, option: 'pickup' },
    shipping: {
      name: 'Mocked E2E Tester',
      phone: '0712345678',
      address: 'Collect at Optex Kimathi Street',
      city: 'Kimathi Street',
      county: 'Kimathi Street',
    },
  });
  await open(page, baseURL!, `/order-confirmation/${ORDER_ID}`, { [ORDER]: () => pickup });
  await expect(page.getByText(/at the branch\. We.ll contact you when it.s ready/i)).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByText(/on its way/i)).toHaveCount(0);

  await page.goto(`/orders/${ORDER_ID}/tracking`);
  await expect(page.getByText('Collect at Optex Kimathi Street').first()).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByText(/2-3 business days/)).toHaveCount(0);
});

test('an unpaid order can be paid from its tracking page', async ({ page, baseURL }) => {
  await open(page, baseURL!, `/orders/${ORDER_ID}/tracking`, {
    [ORDER]: () => pendingOrder({ delivery: homeDelivery }),
  });
  await expect(page.getByRole('link', { name: 'Pay now' })).toHaveAttribute(
    'href',
    `/order-confirmation/${ORDER_ID}`,
    { timeout: 45_000 },
  );
  await expect(page.getByText('1 Test Road').first()).toBeVisible();
});

test('tracking an unknown order offers a way out, not "Try again"', async ({ page, baseURL }) => {
  await open(page, baseURL!, `/orders/${ORDER_ID}/tracking`, {});
  await expect(page.getByText(/order not found/i).first()).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole('button', { name: /try again/i })).toHaveCount(0);
  await expect(
    page
      .locator('main')
      .getByRole('link', { name: /profile/i })
      .first(),
  ).toBeVisible();
});

test('a receipt that did not load can be tried again', async ({ page, baseURL }) => {
  let down = true;
  await open(page, baseURL!, `/orders/${ORDER_ID}/receipt`, {
    [ORDER]: (req, url) => (down ? DOWN(req, url) : pendingOrder({ delivery: homeDelivery })),
  });
  await expect(page.getByText(/could not load this receipt/i)).toBeVisible({ timeout: 45_000 });
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('OPX-E2E-0001').first()).toBeVisible();
});
