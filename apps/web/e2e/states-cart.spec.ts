import { test, expect } from '@playwright/test';
import { mockApi, type TestSession } from './lib/mock-api';
import { signUpSession, useSession } from './lib/signed-in';
import { interactive } from './lib/interactive';
import { cartOf, cartServer, DOWN, SHOP } from './lib/shop-fixtures';

/** The cart when the API is slow, down, or its answer gets lost. */

test.describe.configure({ timeout: 120_000 });

let session: TestSession;
test.beforeAll(async () => {
  session = await signUpSession();
});

const GUEST_KEY = 'optex.guest-cart.v1';
const guestLine = {
  id: 'p-1',
  productId: 'p-1',
  title: 'Classic Aviator',
  price: '4000',
  image: '',
  quantity: 2,
  brand: 'Optex',
  variant: '',
};

test('a cart that did not load is not called empty, and Try again loads it', async ({
  page,
  baseURL,
}) => {
  let down = true;
  await mockApi(page, session, {
    ...SHOP,
    'GET /cart': (req, url) => (down ? DOWN(req, url) : cartOf(1)),
  });
  await useSession(page, session, baseURL!);
  await page.goto('/cart');

  await expect(page.getByText('We could not load your cart')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/your cart is empty/i)).toHaveCount(0);

  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Classic Aviator' })).toBeVisible();
});

test('checkout says the cart did not load instead of "nothing to check out"', async ({
  page,
  baseURL,
}) => {
  await mockApi(page, session, { ...SHOP, 'GET /cart': DOWN });
  await useSession(page, session, baseURL!);
  await page.goto('/checkout');
  await expect(page.getByText('We could not load your cart')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/nothing to check out/i)).toHaveCount(0);
});

test('a guest cart that cannot be moved at sign-in is kept and can be sent again', async ({
  page,
  baseURL,
}) => {
  let down = true;
  let inAccount = 0;
  await mockApi(page, session, {
    ...SHOP,
    'GET /cart': () => cartOf(inAccount),
    'POST /cart/items': (req, url) => {
      if (down) return DOWN(req, url);
      inAccount += (req.postDataJSON() as { quantity: number }).quantity;
      return cartOf(inAccount);
    },
  });
  await useSession(page, session, baseURL!);
  await page.addInitScript(
    ([key, line]) => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem(key as string, JSON.stringify([line]));
        sessionStorage.setItem('seeded', '1');
      }
    },
    [GUEST_KEY, guestLine] as const,
  );
  await page.goto('/cart');

  await expect(page.getByText(/Not in your account cart yet: Classic Aviator/)).toBeVisible({
    timeout: 45_000,
  });
  const kept = await page.evaluate((key) => localStorage.getItem(key), GUEST_KEY);
  expect(kept).toContain('Classic Aviator');

  down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Classic Aviator' })).toBeVisible();
  await expect(page.getByText(/Not in your account cart yet/)).toHaveCount(0);
  expect(inAccount).toBe(2);
  expect(await page.evaluate((key) => localStorage.getItem(key), GUEST_KEY)).toBeNull();
});

test('a guest line whose answer was lost is not added twice', async ({ page, baseURL }) => {
  const server = cartServer();
  server.lose(1);
  await mockApi(page, session, { ...SHOP, ...server.handlers });
  await useSession(page, session, baseURL!);
  await page.addInitScript(
    ([key, line]) => localStorage.setItem(key as string, JSON.stringify([line])),
    [GUEST_KEY, guestLine] as const,
  );
  await page.goto('/cart');
  await expect(page.getByRole('heading', { name: 'Classic Aviator' })).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByText(/Not in your account cart yet/)).toHaveCount(0);
  expect(server.sent).toHaveLength(2);
  expect(server.sent[0].requestId).toBeTruthy();
  expect(server.sent[1].requestId).toBe(server.sent[0].requestId);
  expect(server.units()).toBe(2);
  expect(await page.evaluate((key) => localStorage.getItem(key), GUEST_KEY)).toBeNull();
});

test('a guest line is sent under the same id after the page is opened again', async ({
  page,
  baseURL,
}) => {
  const server = cartServer();
  server.lose(2); // the add, and its second try
  await mockApi(page, session, { ...SHOP, ...server.handlers });
  await useSession(page, session, baseURL!);
  await page.addInitScript(
    ([key, line]) => {
      if (sessionStorage.getItem('seeded')) return;
      localStorage.setItem(key as string, JSON.stringify([line]));
      sessionStorage.setItem('seeded', '1');
    },
    // As an older version of the page left it: marked, and without an id.
    [GUEST_KEY, { ...guestLine, unitsBefore: 0 }] as const,
  );
  await page.goto('/cart');
  await expect(page.getByText(/Not in your account cart yet: Classic Aviator/)).toBeVisible({
    timeout: 45_000,
  });

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Classic Aviator' })).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByText(/Not in your account cart yet/)).toHaveCount(0);
  expect(server.sent).toHaveLength(3);
  expect(new Set(server.sent.map((s) => s.requestId)).size).toBe(1);
  expect(server.units()).toBe(2);
});

test('while the cart loads, the page shows no zeros and no "empty"', async ({ page, baseURL }) => {
  await mockApi(page, session, SHOP);
  await page.route('**/api/cart', async (route) => {
    await new Promise((done) => setTimeout(done, 6000));
    await route
      .fulfill({ contentType: 'application/json', body: JSON.stringify(cartOf(1)) })
      .catch(() => {});
  });
  await useSession(page, session, baseURL!);
  await page.goto('/cart');
  const main = page.locator('main').first();
  await expect(main.getByRole('status', { name: /loading/i })).toBeVisible({ timeout: 45_000 });
  await expect(main.getByText(/0 items|KES 0|is empty/i)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Classic Aviator' })).toBeVisible({
    timeout: 45_000,
  });
});

test('Remove is busy until the server has answered', async ({ page, baseURL }) => {
  let quantity = 1;
  await mockApi(page, session, { ...SHOP, 'GET /cart': () => cartOf(quantity) });
  await page.route('**/api/cart/items/line-1', async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    quantity = 0;
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(cartOf(0)) });
  });
  await useSession(page, session, baseURL!);
  await page.goto('/cart');
  const remove = page.getByRole('button', { name: /^remove/i }).first();
  await expect(remove).toBeVisible({ timeout: 45_000 });
  await interactive(remove);
  await remove.click();
  await expect(page.getByRole('button', { name: /removing/i }).first()).toBeDisabled();
  await expect(page.getByText(/your cart is empty/i).first()).toBeVisible();
});

test('fast taps on + all count', async ({ page, baseURL }) => {
  let quantity = 2;
  await mockApi(page, session, { ...SHOP, 'GET /cart': () => cartOf(quantity) });
  await page.route('**/api/cart/items/line-1', async (route) => {
    await new Promise((done) => setTimeout(done, 900));
    quantity = (route.request().postDataJSON() as { quantity: number }).quantity;
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(cartOf(quantity)),
    });
  });
  await useSession(page, session, baseURL!);
  await page.goto('/cart');
  const plus = page.getByRole('button', { name: 'Increase quantity for Classic Aviator' });
  await expect(plus).toBeVisible({ timeout: 45_000 });
  await interactive(plus);
  for (let i = 0; i < 4; i++) await plus.click();
  await expect.poll(() => quantity, { timeout: 15_000 }).toBe(6);
  await expect(page.getByRole('link', { name: /proceed to checkout/i })).toBeVisible();
});
