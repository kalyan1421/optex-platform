import { test, expect, type Page } from '@playwright/test';
import manifest from '../lib/tryon-manifest.json' with { type: 'json' };
import { mockApi, pendingOrder, type Handlers, type TestSession } from './lib/mock-api';
import { signUpSession, useSession } from './lib/signed-in';
import { interactive } from './lib/interactive';
import { openPurchasableProduct } from './lib/catalogue';
import { cartOf, cartServer, DOWN, FRAME, SHOP } from './lib/shop-fixtures';

/** Adding to the cart, lenses, wishlist, compare and try-on when things go wrong. */

test.describe.configure({ timeout: 150_000 });

let session: TestSession;
test.beforeAll(async () => {
  session = await signUpSession();
});

async function signedIn(page: Page, baseURL: string, handlers: Handlers) {
  const calls = await mockApi(page, session, { ...SHOP, ...handlers });
  await useSession(page, session, baseURL);
  return calls;
}

const savedFrame = {
  productId: FRAME.id,
  addedAt: new Date().toISOString(),
  product: { ...FRAME, isActive: true },
};

test('a refused Add to Cart stays on the product and says so', async ({ page, baseURL }) => {
  const calls = await signedIn(page, baseURL!, {
    'POST /cart/items': () => ({ status: 400, body: { statusCode: 400, message: 'Sold out.' } }),
  });
  await openPurchasableProduct(page);
  const product = page.url();
  const add = page.getByRole('button', { name: /add to cart/i }).first();
  await interactive(add);
  await add.click();
  await expect(page.getByText('Sold out.').first()).toBeVisible();
  expect(page.url()).toBe(product);
  // A refusal is an answer, so it is not sent again.
  expect(calls.filter((c) => c === 'POST /cart/items')).toHaveLength(1);
});

test('Add to Cart pressed again after lost answers adds it once', async ({ page, baseURL }) => {
  const server = cartServer();
  server.lose(2); // the add, and the page's own second try
  await signedIn(page, baseURL!, server.handlers);
  await openPurchasableProduct(page);
  const product = page.url();
  const add = page.getByRole('button', { name: /add to cart/i }).first();
  await interactive(add);
  await add.click();
  await expect(page.getByText(/we could not confirm that .* was added/i).first()).toBeVisible();
  await expect(page.getByText(/will not be added twice/i).first()).toBeVisible();
  expect(page.url()).toBe(product);

  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.getByText(/ added to your cart\.$/).first()).toBeVisible();
  expect(server.sent).toHaveLength(3);
  expect(server.sent[0].requestId).toBeTruthy();
  expect(new Set(server.sent.map((s) => s.requestId)).size).toBe(1);
  expect(server.units()).toBe(1);
});

test('a different add after a lost answer counts on its own', async ({ page, baseURL }) => {
  const server = cartServer();
  server.lose(2);
  await signedIn(page, baseURL!, server.handlers);
  await openPurchasableProduct(page);
  const add = page.getByRole('button', { name: /add to cart/i }).first();
  await interactive(add);
  await add.click();
  await expect(page.getByText(/we could not confirm that .* was added/i).first()).toBeVisible();

  // Two instead of one: another request, not a repeat of the lost one.
  await page.getByRole('button', { name: 'Increase quantity' }).first().click();
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.getByText(/ added to your cart\.$/).first()).toBeVisible();
  expect(server.sent.map((s) => s.quantity)).toEqual([1, 1, 2]);
  expect(server.sent[2].requestId).not.toBe(server.sent[0].requestId);
  expect(server.units()).toBe(3);
});

test('adding the same frame again on purpose adds one more', async ({ page, baseURL }) => {
  const server = cartServer();
  await signedIn(page, baseURL!, server.handlers);
  await page.goto('/shop');
  const add = page.getByRole('button', { name: /^add .*to cart/i }).first();
  await expect(add).toBeVisible({ timeout: 45_000 });
  await interactive(add);
  await add.click();
  await expect.poll(() => server.units()).toBe(1);
  await expect(add).toBeEnabled();
  await add.click();
  await expect.poll(() => server.units()).toBe(2);
  expect(server.sent[1].requestId).not.toBe(server.sent[0].requestId);
});

for (const [name, { saysRepeat, otherLenses }] of Object.entries({
  'and nothing is left': { saysRepeat: true, otherLenses: false },
  'and the frame is left with other lenses': { saysRepeat: true, otherLenses: true },
  'and the API is from before 0111': { saysRepeat: false, otherLenses: false },
})) {
  test(`an add is new when the lost one has gone since, ${name}`, async ({ page, baseURL }) => {
    const server = cartServer({ saysRepeat });
    server.lose(2);
    await signedIn(page, baseURL!, server.handlers);
    await openPurchasableProduct(page);
    const add = page.getByRole('button', { name: /add to cart/i }).first();
    await interactive(add);
    await add.click();
    await expect(page.getByText(/we could not confirm that .* was added/i).first()).toBeVisible();

    server.empty(); // it had gone in, and was ordered on another device
    if (otherLenses) server.addOtherLenses();
    await expect(add).toBeEnabled();
    await add.click();
    await expect(page.getByText(/ added to your cart\.$/).first()).toBeVisible();
    expect(server.units()).toBe(1);
  });
}

test('signed out, more than 100 of a frame is refused, not cut to 100', async ({ page }) => {
  const KEY = 'optex.guest-cart.v1';
  const stored = () =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]')[0]?.quantity, KEY);
  await page.goto('/shop');
  const add = page.getByRole('button', { name: /^add .*to cart/i }).first();
  await expect(add).toBeVisible({ timeout: 45_000 });
  await interactive(add);
  await add.click();
  await expect.poll(stored).toBe(1);
  await page.evaluate((key) => {
    const [line] = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify([{ ...line, quantity: 99 }]));
  }, KEY);
  await page.reload();
  await interactive(add);
  await add.click();
  await expect.poll(stored).toBe(100);
  await expect(page.getByText(/ added to your cart\.$/).first()).toBeVisible();
  await add.click();
  await expect(page.getByText('Cart quantity cannot exceed 100 items.').first()).toBeVisible();
  await expect(page.getByText(/ added to your cart\.$/)).toHaveCount(0);
  expect(await stored()).toBe(100);
});

test('"Buy again" is new when nothing of the lost one is left', async ({ page, baseURL }) => {
  const ids: (string | null)[] = [];
  let units = 0;
  await signedIn(page, baseURL!, {
    'GET /cart': () => cartOf(units),
    'GET /orders/order-e2e-1': () =>
      pendingOrder({ status: 'delivered', paymentStatus: 'paid', expiresAt: null }),
    'POST /orders/order-e2e-1/reorder': (_req, url) => {
      const requestId = url.searchParams.get('requestId');
      const again = ids.includes(requestId);
      ids.push(requestId);
      if (!again) units += 1;
      // The press, and the page's own second try.
      if (ids.length <= 2) return { status: 502, body: { message: 'lost' } };
      const answer = { cart: cartOf(units), added: 1, unavailable: [] };
      return again ? { ...answer, repeat: { inCart: units > 0 } } : answer;
    },
  });
  await page.goto('/orders/order-e2e-1/tracking');
  const again = page.getByRole('button', { name: 'Buy again' }).first();
  await expect(again).toBeVisible({ timeout: 45_000 });
  await interactive(again);
  await again.click();
  await expect(page.getByText(/we could not confirm that your order/i).first()).toBeVisible();
  units = 0; // ordered on another device
  await again.click();
  await page.waitForURL('**/cart');
  expect(units).toBe(1);
  expect(ids).toHaveLength(4);
  expect(new Set(ids.slice(0, 3)).size).toBe(1);
  expect(ids[3]).not.toBe(ids[0]);
});

test('"Buy again" after a lost answer adds the order once', async ({ page, baseURL }) => {
  const server = cartServer();
  const ids: (string | null)[] = [];
  const done = new Set<string | null>();
  await signedIn(page, baseURL!, {
    ...server.handlers,
    'GET /orders/order-e2e-1': () =>
      pendingOrder({ status: 'delivered', paymentStatus: 'paid', expiresAt: null }),
    'POST /orders/order-e2e-1/reorder': (_req, url) => {
      const requestId = url.searchParams.get('requestId');
      ids.push(requestId);
      done.add(requestId);
      if (ids.length === 1) return { status: 502, body: { message: 'lost' } };
      return { cart: cartOf(done.size), added: 1, unavailable: [] };
    },
  });
  await page.goto('/orders/order-e2e-1/tracking');
  const again = page.getByRole('button', { name: 'Buy again' }).first();
  await expect(again).toBeVisible({ timeout: 45_000 });
  await interactive(again);
  await again.click();
  await page.waitForURL('**/cart');
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
});

test('lens options that did not load are said, not hidden', async ({ page, baseURL }) => {
  let down = true;
  await signedIn(page, baseURL!, {
    'GET /lens-options': (req, url) => (down ? DOWN(req, url) : []),
  });
  await openPurchasableProduct(page);
  const box = page.getByTestId('lens-options-failed');
  await expect(box).toBeVisible();
  await expect(page.getByRole('button', { name: /without lenses/i }).first()).toBeVisible();
  down = false;
  await box.getByRole('button', { name: 'Try again' }).click();
  await expect(box).toHaveCount(0);
});

test('the product page links to the policies instead of promising a time', async ({ page }) => {
  await openPurchasableProduct(page);
  const main = page.locator('main').first();
  await expect(main.getByRole('link', { name: 'Warranty details' })).toHaveAttribute(
    'href',
    '/warranty',
  );
  await expect(main.getByRole('link', { name: 'Returns policy' })).toHaveAttribute(
    'href',
    '/returns',
  );
  await expect(main.getByText(/2 year warranty|30-day returns/i)).toHaveCount(0);
});

test('Add to Cart on a product card is busy until the answer', async ({ page, baseURL }) => {
  await signedIn(page, baseURL!, { 'GET /cart': () => cartOf(0) });
  let posts = 0;
  const adds = (url: URL) => url.pathname.endsWith('/api/cart/items');
  await page.route(adds, async (route) => {
    posts += 1;
    await new Promise((done) => setTimeout(done, 2500));
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(cartOf(1)) });
  });
  await page.goto('/shop');
  const add = page.getByRole('button', { name: /^add .*to cart$/i }).first();
  await expect(add).toBeVisible({ timeout: 45_000 });
  await interactive(add);
  await add.click();
  const busy = page.getByRole('button', { name: /^adding .*to cart$/i });
  await expect(busy).toBeVisible();
  await expect(busy).toBeDisabled();
  await expect(busy).toHaveCount(0);
  expect(posts).toBe(1);
});

test.describe('first visit, with the cookie notice open', () => {
  test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } });

  test('the "added to your cart" message is not under the notice', async ({ page }) => {
    await page.goto('/shop');
    const add = page.getByRole('button', { name: /^add .*to cart$/i }).first();
    await expect(add).toBeVisible({ timeout: 45_000 });
    await interactive(add);
    await expect(page.getByRole('button', { name: /accept/i }).first()).toBeVisible();
    await add.click();
    const toast = page.getByText(/added to your cart/i).first();
    await expect(toast).toBeVisible();
    const onTop = await toast.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return Boolean(hit && (el === hit || el.contains(hit) || hit.contains(el)));
    });
    expect(onTop).toBe(true);
  });
});

test.describe('wishlist', () => {
  test('a list that did not load is not "0 saved items"', async ({ page, baseURL }) => {
    let down = true;
    await signedIn(page, baseURL!, {
      'GET /wishlist': (req, url) => (down ? DOWN(req, url) : [savedFrame]),
    });
    await page.goto('/wishlist');
    const retry = page.getByRole('button', { name: 'Try again' });
    await expect(retry).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText(/0 saved items/i)).toHaveCount(0);
    down = false;
    await retry.click();
    await expect(page.getByText(FRAME.name).first()).toBeVisible();
  });

  test('Move to Cart keeps the frame when adding fails', async ({ page, baseURL }) => {
    const calls = await signedIn(page, baseURL!, {
      'GET /wishlist': () => [savedFrame],
      'POST /cart/items': DOWN,
    });
    await page.goto('/wishlist');
    const move = page.getByRole('button', { name: /move .*to cart/i }).first();
    await expect(move).toBeVisible({ timeout: 45_000 });
    await interactive(move);
    await move.click();
    await expect.poll(() => calls.includes('POST /cart/items')).toBe(true);
    await expect(move).toBeEnabled();
    await expect(page.getByText(FRAME.name).first()).toBeVisible();
    expect(calls.some((c) => c.startsWith('DELETE /wishlist'))).toBe(false);
    expect(new URL(page.url()).pathname).toBe('/wishlist');
  });
});

test.describe('compare on a small phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(
      (frame) => localStorage.setItem('optex.compare.v1', JSON.stringify([frame])),
      { ...FRAME, image: '/images/Logo.png' },
    );
    await page.goto('/compare');
    const remove = page.getByRole('button', { name: /remove classic aviator/i });
    await expect(remove).toBeVisible({ timeout: 45_000 });
    await interactive(remove);
  });

  test('one frame fits the screen', async ({ page }) => {
    const table = await page.locator('table').evaluate((el) => ({
      needs: el.scrollWidth,
      has: el.parentElement!.clientWidth,
    }));
    expect(table.needs).toBeLessThanOrEqual(table.has);
  });

  test('× removes the frame', async ({ page }) => {
    await page.getByRole('button', { name: /remove classic aviator/i }).click({ timeout: 5000 });
    await expect(page.getByText('Nothing to compare yet')).toBeVisible();
  });
});

test('try-on: a file that is not a photo is refused with a reason', async ({ page }) => {
  await page.goto(`/try-on?product=${Object.keys(manifest)[0]}`);
  const input = page.getByLabel(/upload a photo of your face/i);
  await expect(input).toBeAttached({ timeout: 45_000 });
  await interactive(input);
  await input.setInputFiles({
    name: 'face.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('this is not a picture'),
  });
  await expect(
    page.getByRole('alert').filter({ hasText: /could not open that file/i }),
  ).toBeVisible();
});
