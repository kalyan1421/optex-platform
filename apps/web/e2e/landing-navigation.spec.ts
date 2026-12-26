import { expect, test, type Locator, type Page } from '@playwright/test';
import { interactive } from './lib/interactive';
import { createSignedInSession, mockApi, signIn } from './lib/mock-api';

/**
 * The landing page's links and menus: each one opens what its label says, at
 * the top of the page, and a menu never stays open over the next page.
 */

const PHONE = { width: 390, height: 844 };
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/**
 * Clicks [link] and returns the scroll position of every frame drawn on [path]
 * in the next 1.5 seconds. Recorded inside the page from before the click:
 * asking from outside starts after the page has already slid into place.
 */
async function framesAfterClick(page: Page, link: Locator, path: string) {
  // Before React takes the link over, a click is an ordinary page load.
  await expect
    .poll(() => link.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps'))))
    .toBe(true);
  await page.evaluate(() => {
    const frames: { path: string; y: number }[] = [];
    (window as unknown as { __frames: typeof frames }).__frames = frames;
    const record = () => {
      frames.push({ path: location.pathname, y: Math.round(window.scrollY) });
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  });
  await link.click();
  await page.waitForURL((u) => u.pathname === path);
  await page.waitForTimeout(1500);
  const frames = await page.evaluate(
    () => (window as unknown as { __frames: { path: string; y: number }[] }).__frames,
  );
  const drawn = frames.filter((f) => f.path === path).map((f) => f.y);
  expect(drawn.length).toBeGreaterThan(10);
  return drawn;
}

/** Frames away from the top. The address can change a few frames before the page. */
const slide = (drawn: number[]) => drawn.slice(5).filter((y) => y !== 0);

test.describe('landing page navigation', () => {
  // The slide only shows for visitors who have not asked for less motion.
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('a link near the bottom opens the next page at its top, without sliding', async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    const about = page.getByRole('contentinfo').getByRole('link', { name: 'About Us' });
    await about.scrollIntoViewIfNeeded();
    expect(await scrollY(page)).toBeGreaterThan(1000);

    const drawn = await framesAfterClick(page, about, '/about');
    expect(slide(drawn)).toEqual([]);
  });

  test('a product opens at its very top', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    const card = page.locator('main a[href^="/product/"]:visible').nth(6);
    await card.scrollIntoViewIfNeeded();
    expect(await scrollY(page)).toBeGreaterThan(300);
    const href = (await card.getAttribute('href')) as string;
    const drawn = await framesAfterClick(page, card, href);
    expect(slide(drawn)).toEqual([]);
  });

  test('every link on the page opens a real page', async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    const hrefs = await page
      .locator('a[href^="/"]')
      .evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('href') as string))]);
    expect(hrefs.length).toBeGreaterThan(20);
    const answers = await Promise.all(
      hrefs.map(async (href) => ({ href, status: (await request.get(href)).status() })),
    );
    expect(answers.filter((a) => a.status >= 400)).toEqual([]);
  });

  test('the offer cards open what they advertise', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Shop Sunglasses' })).toHaveAttribute(
      'href',
      '/category/sunglasses',
    );
    // The shop has no sale prices, so the page must not promise a discount.
    await expect(page.locator('main')).not.toContainText(/% off|sale/i);
  });

  test('the menu and footer only list categories with frames in them', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/');
    await page.getByRole('button', { name: 'Open menu' }).click();
    const menu = page.locator('#mobile-menu a[href^="/category/"]');
    await expect(menu.first()).toBeVisible();
    const hrefs = await menu.evaluateAll((els) => els.map((e) => e.getAttribute('href') as string));
    const footer = await page
      .locator('footer a[href^="/category/"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href') as string));
    expect(footer).toEqual(hrefs.slice(0, 5));
    for (const href of hrefs) {
      await page.goto(href);
      await expect(page.locator('main a[href^="/product/"]').first(), href).toBeVisible();
    }
  });

  test('the phone menu closes after a tap beside it, Escape, a link and Back', async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto('/about');
    await page.goto('/');
    const menu = page.locator('#mobile-menu');
    const open = async () => {
      await page.getByRole('button', { name: 'Open menu' }).click();
      await expect(menu).toBeVisible();
    };

    await open();
    await page.mouse.click(195, 820);
    await expect(menu).toBeHidden();

    await open();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();

    await open();
    await menu.getByRole('link', { name: 'Shop', exact: true }).click();
    await page.waitForURL('**/shop');
    await expect(menu).toBeHidden();

    await open();
    await page.goBack();
    await page.waitForURL((u) => u.pathname === '/');
    await expect(menu).toBeHidden();
  });

  test('the footer phone numbers and email can be tapped', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByRole('link', { name: '+254 700 897 007' })).toHaveAttribute(
      'href',
      'tel:+254700897007',
    );
    await expect(footer.getByRole('link', { name: '+254 704 520 201' })).toHaveAttribute(
      'href',
      'tel:+254704520201',
    );
    await expect(footer.getByRole('link', { name: /@/ })).toHaveAttribute('href', /^mailto:/);
  });

  for (const width of [390, 1280, 1440]) {
    test(`the try-on button does not cover its text at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      const text = await page.getByText('See our frames on your face').boundingBox();
      const button = await page.getByRole('link', { name: 'Try On Frames' }).boundingBox();
      expect(text!.y + text!.height).toBeLessThanOrEqual(button!.y);
    });
  }
});

test.describe('the header on the smallest phones', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  /** Everything in the header a finger has to reach is inside the screen. */
  async function expectReachable(page: Page, targets: Locator[]) {
    for (const target of targets) {
      const box = await target.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(Math.round(box!.x + box!.width)).toBeLessThanOrEqual(320);
    }
  }

  test('a signed-in customer can reach the menu button', async ({ page }) => {
    await mockApi(page, await createSignedInSession());
    await signIn(page, '/faq');
    const header = page.getByRole('navigation').first();
    await expect(header.getByRole('link', { name: 'Notifications' })).toBeVisible();
    await expectReachable(page, [
      header.getByRole('link', { name: 'Notifications' }),
      header.getByRole('button', { name: 'Open menu' }),
    ]);
  });

  test('the search button is not cut off', async ({ page }) => {
    await page.goto('/faq');
    await (await interactive(page.getByRole('button', { name: 'Search' }))).click();
    const panel = page.getByRole('navigation').first();
    await expect(panel.getByRole('button', { name: 'Close search' }).last()).toBeVisible();
    await expectReachable(page, [
      panel.getByRole('button', { name: 'Search', exact: true }).last(),
      panel.getByRole('button', { name: 'Close search' }).last(),
    ]);
  });
});

test('a slow page change shows that it is loading', async ({ page }) => {
  // The next page's data waits, as on a weak connection. Held from the start:
  // the footer's links are fetched ahead as soon as they are in view.
  let arrive = () => {};
  const held = new Promise<void>((resolve) => (arrive = resolve));
  await page.route('**/about?**', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/faq');
  const link = page.getByRole('contentinfo').getByRole('link', { name: 'About Us' });
  await interactive(link);
  const bar = page.getByTestId('navigation-progress');
  await expect(bar).toHaveCount(0);
  await link.click();
  await expect(bar).toBeVisible();
  arrive();
  await page.waitForURL('**/about');
  await expect(bar).toHaveCount(0);
});
