import { test, expect, type Page } from '@playwright/test';
import manifest from '../lib/tryon-manifest.json' with { type: 'json' };
import { mockApi, type Handlers, type TestSession } from './lib/mock-api';
import { signUpSession, useSession } from './lib/signed-in';
import { interactive } from './lib/interactive';
import { openPurchasableProduct } from './lib/catalogue';
import { cartOf, DOWN, FRAME, SHOP } from './lib/shop-fixtures';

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

test('a failed Add to Cart stays on the product and says so', async ({ page, baseURL }) => {
  await signedIn(page, baseURL!, { 'GET /cart': () => cartOf(0), 'POST /cart/items': DOWN });
  await openPurchasableProduct(page);
  const product = page.url();
  const add = page.getByRole('button', { name: /add to cart/i }).first();
  await interactive(add);
  await add.click();
  await expect(page.getByText(/was not added to your cart/i).first()).toBeVisible();
  expect(page.url()).toBe(product);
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
  await page.route('**/api/cart/items', async (route) => {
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
