import { test, expect, type Page } from '@playwright/test';
import { mockApi, pendingOrder, type Handlers, type TestSession } from './lib/mock-api';
import { signUpSession, useSession } from './lib/signed-in';
import { interactive } from './lib/interactive';
import { cartOf, DOWN, fillAddress, SHOP } from './lib/shop-fixtures';

/** Checkout when an answer is late, lost or refused, and right after Place Order. */

test.describe.configure({ timeout: 120_000 });

let session: TestSession;
test.beforeAll(async () => {
  session = await signUpSession();
});

const ORDER_ID = 'order-e2e-1';
const codOrder = () =>
  pendingOrder({ paymentMethod: 'cod', status: 'processing', expiresAt: null });
const listOf = (order: Record<string, unknown>) => ({
  data: [order],
  page: 1,
  pageSize: 20,
  total: 1,
  totalPages: 1,
});

/** Opens [path] with one item in the cart. */
async function shop(page: Page, baseURL: string, handlers: Handlers, path = '/checkout') {
  const calls = await mockApi(page, session, {
    ...SHOP,
    'GET /cart': () => cartOf(1),
    ...handlers,
  });
  await useSession(page, session, baseURL);
  await page.goto(path);
  return calls;
}

async function openForm(page: Page) {
  const first = page.getByPlaceholder('Jane');
  await expect(first).toBeVisible({ timeout: 45_000 });
  await interactive(first);
}

const placeOrder = (page: Page) => page.getByRole('button', { name: /^place order$/i });

for (const size of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
]) {
  test(`${size.name}: a missing field is shown and focused when Place Order is tapped`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await shop(page, baseURL!, {});
    await openForm(page);
    await placeOrder(page).scrollIntoViewIfNeeded();
    await placeOrder(page).click();

    const message = page.getByText(/complete the shipping address fields/i);
    await expect(message).toBeInViewport();
    await expect(page.getByLabel('Address Line 1')).toBeFocused();
    await expect(page.getByLabel('Address Line 1')).toHaveAttribute('aria-invalid', 'true');
  });
}

test('phone: a refused order says why next to the button', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shop(page, baseURL!, {
    'POST /checkout': () => ({
      status: 409,
      body: { statusCode: 409, message: 'Classic Aviator is out of stock.' },
    }),
  });
  await openForm(page);
  await fillAddress(page);
  await placeOrder(page).click();
  await expect(page.getByText('Classic Aviator is out of stock.')).toBeInViewport();
});

test('an order whose answer was lost is found, not called failed (cash on delivery)', async ({
  page,
  baseURL,
}) => {
  let placed = false;
  const calls = await shop(page, baseURL!, {
    'GET /cart': () => cartOf(placed ? 0 : 1),
    'GET /orders': () => listOf(codOrder()),
    [`GET /orders/${ORDER_ID}`]: codOrder,
    'POST /checkout': () => {
      placed = true;
      return { status: 502, body: { message: 'lost' } };
    },
  });
  await openForm(page);
  await fillAddress(page);
  await placeOrder(page).click();
  await page.waitForURL(`**/order-confirmation/${ORDER_ID}`, { timeout: 60_000 });
  expect(calls.filter((c) => c === 'POST /checkout')).toHaveLength(1);
});

test('a lost answer with the cart still full is an order that was not placed', async ({
  page,
  baseURL,
}) => {
  await shop(page, baseURL!, { 'POST /checkout': DOWN });
  await openForm(page);
  await fillAddress(page);
  await placeOrder(page).click();
  await expect(page.getByText(/your order was not placed/i)).toBeVisible({ timeout: 20_000 });
  await expect(placeOrder(page)).toBeEnabled();
});

test('when nobody can tell, it says so and asks again before a second order', async ({
  page,
  baseURL,
}) => {
  let down = false;
  let orders = 0;
  await shop(page, baseURL!, {
    'GET /cart': (req, url) => (down ? DOWN(req, url) : cartOf(orders ? 0 : 1)),
    'GET /orders': () => listOf(codOrder()),
    [`GET /orders/${ORDER_ID}`]: codOrder,
    'POST /checkout': () => {
      orders += 1;
      down = true;
      return { status: 504, body: { message: 'lost' } };
    },
  });
  await openForm(page);
  await fillAddress(page);
  await placeOrder(page).click();
  await expect(page.getByText(/it may have gone through/i)).toBeInViewport({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: 'View your orders' })).toBeVisible();

  down = false;
  await placeOrder(page).click();
  await page.waitForURL(`**/order-confirmation/${ORDER_ID}`, { timeout: 60_000 });
  expect(orders).toBe(1);
});

test('after Place Order the page never says the cart is empty, and shows the payment', async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let placed = false;
  await shop(page, baseURL!, {
    'GET /payments/config': () => ({ mode: 'mock', methods: ['mpesa'], promoCodes: false }),
    'GET /cart': () => cartOf(placed ? 0 : 1),
    'POST /checkout': () => {
      placed = true;
      return { order: pendingOrder() };
    },
    'POST /payments/mpesa/query': () => ({ checkoutRequestId: 'ws_1', status: 'pending' }),
    [`GET /orders/${ORDER_ID}`]: () => pendingOrder(),
  });
  await page.route('**/api/payments/mpesa/stk-push', async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ checkoutRequestId: 'ws_1' }),
    });
  });
  await openForm(page);
  await page.evaluate(() => {
    const seen = window as unknown as { emptySeen: boolean };
    seen.emptySeen = false;
    new MutationObserver(() => {
      if (/nothing to check out/i.test(document.body.innerText)) seen.emptySeen = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await fillAddress(page);
  await placeOrder(page).click();

  await expect(page.getByTestId('order-sent')).toContainText('OPX-E2E-0001');
  await expect(page.getByTestId('order-sent')).toBeInViewport();
  await expect(page.getByTestId('mpesa-waiting')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Complete your payment' })).toBeInViewport();
  expect(await page.evaluate(() => (window as unknown as { emptySeen: boolean }).emptySeen)).toBe(
    false,
  );
});

test('a reload while paying leads back to the unpaid order', async ({ page, baseURL }) => {
  await shop(page, baseURL!, {
    'GET /cart': () => cartOf(0),
    'GET /orders': () => listOf(pendingOrder()),
  });
  const notice = page.getByTestId('unpaid-order');
  await expect(notice).toContainText('OPX-E2E-0001', { timeout: 45_000 });
  await expect(notice.getByRole('link', { name: 'Pay now' })).toHaveAttribute(
    'href',
    `/order-confirmation/${ORDER_ID}`,
  );
});

const savedAddress = (overrides = {}) => ({
  id: 'a-1',
  name: 'Saved Person',
  phone: '0711000000',
  address: 'Old Road 9',
  city: 'Mombasa',
  county: 'Mombasa',
  postal: null,
  is_default: true,
  ...overrides,
});

test('saved addresses that arrive late do not replace what was typed', async ({
  page,
  baseURL,
}) => {
  await mockApi(page, session, { ...SHOP, 'GET /cart': () => cartOf(1) });
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/api/addresses', async (route) => {
    await held;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([savedAddress()]),
    });
  });
  await useSession(page, session, baseURL!);
  await page.goto('/checkout');
  await openForm(page);
  await page.getByLabel('Address Line 1').fill('456 Test Street');
  release();
  await expect(page.getByText(/Old Road 9/)).toBeVisible();
  await expect(page.getByLabel('Address Line 1')).toHaveValue('456 Test Street');
});

test('one name is enough for a saved address', async ({ page, baseURL }) => {
  let sent: { shippingAddress: { name: string } } | null = null;
  await shop(page, baseURL!, {
    'GET /addresses': () => [savedAddress({ name: 'Wanjiku' })],
    [`GET /orders/${ORDER_ID}`]: codOrder,
    'POST /checkout': (req) => {
      sent = req.postDataJSON();
      return { order: codOrder() };
    },
  });
  await expect(page.getByText(/Old Road 9/)).toBeVisible({ timeout: 45_000 });
  await interactive(placeOrder(page));
  await placeOrder(page).click();
  await page.waitForURL(`**/order-confirmation/${ORDER_ID}`, { timeout: 60_000 });
  expect(sent!.shippingAddress.name).toBe('Wanjiku');
});

test('a saved address with a phone that cannot work opens for correction', async ({
  page,
  baseURL,
}) => {
  await shop(page, baseURL!, {
    'GET /addresses': () => [savedAddress({ phone: 'abcdefghij' })],
  });
  await expect(page.getByText(/Old Road 9/)).toBeVisible({ timeout: 45_000 });
  await interactive(placeOrder(page));
  await placeOrder(page).click();
  const phone = page.getByPlaceholder('0712 345 678');
  await expect(phone).toBeFocused();
  await expect(phone).toHaveValue('abcdefghij');
  await expect(page.getByLabel('Address Line 1')).toHaveValue('Old Road 9');
});

test('an unknown delivery fee is not guessed, and Try again loads it', async ({
  page,
  baseURL,
}) => {
  let down = true;
  await shop(page, baseURL!, {
    'GET /delivery/settings': (req, url) =>
      down ? DOWN(req, url) : SHOP['GET /delivery/settings'](req, url),
  });
  await openForm(page);
  await expect(page.getByText(/could not load the delivery fee/i)).toBeVisible();
  await expect(page.getByText('Total before delivery')).toBeVisible();
  await expect(placeOrder(page)).toBeDisabled();
  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/could not load the delivery fee/i)).toHaveCount(0);
  await expect(placeOrder(page)).toBeEnabled();
});

test('when branches fail to load, checkout says why collecting is missing', async ({
  page,
  baseURL,
}) => {
  await shop(page, baseURL!, { 'GET /branches': DOWN });
  await openForm(page);
  await expect(page.getByText(/could not load our branches/i)).toBeVisible();
});

test('an M-Pesa start with no clear answer does not say nothing was charged', async ({
  page,
  baseURL,
}) => {
  await shop(page, baseURL!, {
    'GET /payments/config': () => ({ mode: 'mock', methods: ['mpesa'], promoCodes: false }),
    'POST /checkout': () => ({ order: pendingOrder() }),
    [`GET /orders/${ORDER_ID}`]: () => pendingOrder(),
    'POST /payments/mpesa/stk-push': () => ({
      status: 503,
      body: { statusCode: 503, code: 'PAYMENT_OUTCOME_UNKNOWN', message: 'unknown' },
    }),
  });
  await openForm(page);
  await fillAddress(page);
  await placeOrder(page).click();
  await expect(page.getByTestId('mpesa-unsure')).toBeVisible();
  await expect(page.getByTestId('mpesa-unsure').getByRole('button')).toHaveText('Check again');
  await expect(page.getByText(/nothing was charged/i)).toHaveCount(0);
});

test('when payment methods fail to load, checkout says one may be missing and tries again', async ({
  page,
  baseURL,
}) => {
  let down = true;
  await shop(page, baseURL!, {
    'GET /payments/config': (req, url) =>
      down
        ? DOWN(req, url)
        : { mode: 'mock', methods: ['cod', 'mpesa', 'pesapal'], promoCodes: false },
  });
  await openForm(page);
  const note = page.getByText(/could not check which payment methods/i);
  await expect(note).toBeVisible();
  const paymentStep = page.getByRole('button', { name: /Payment Information/ });
  await paymentStep.click();
  await expect(page.getByText('M-Pesa', { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/^Cash on delivery/)).toHaveCount(0);

  down = false;
  await page
    .locator('div', { has: note })
    .last()
    .getByRole('button', { name: /try again/i })
    .click();
  await expect(page.getByText(/^Cash on delivery/).first()).toBeVisible();
  await expect(note).toHaveCount(0);
});

for (const method of ['mpesa', 'pesapal']) {
  test(`an unpaid order whose answer was lost goes on to its payment (${method})`, async ({
    page,
    baseURL,
  }) => {
    let placed = false;
    const order = () => pendingOrder({ paymentMethod: method });
    const calls = await shop(page, baseURL!, {
      'GET /payments/config': () => ({ mode: 'mock', methods: [method], promoCodes: false }),
      'GET /cart': () => cartOf(placed ? 0 : 1),
      'GET /orders': () => listOf(order()),
      [`GET /orders/${ORDER_ID}`]: order,
      'POST /checkout': () => {
        placed = true;
        return { status: 502, body: { message: 'lost' } };
      },
      'POST /payments/mpesa/stk-push': DOWN,
      'POST /payments/pesapal/initiate': DOWN,
    });
    await openForm(page);
    await fillAddress(page);
    await placeOrder(page).click();
    await expect(page.getByText(/your order went through/i)).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole('button', {
        name: method === 'mpesa' ? /with M-Pesa/ : /Continue to Pesapal/,
      }),
    ).toBeEnabled();
    expect(calls.filter((c) => c === 'POST /checkout')).toHaveLength(1);
  });
}
