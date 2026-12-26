import { expect, test, type Page } from '@playwright/test';
import { interactive } from './lib/interactive';

/** The shop, search and branch locator: what a second visit to a filter or a search shows. */

// While a page streams in, React keeps a hidden copy of its content for a moment.
const shown = (page: Page) => page.getByText(/^Showing /).filter({ visible: true });
test.describe('shop', () => {
  test('the Shop link clears the filters', async ({ page }) => {
    await page.goto('/shop');
    const all = await shown(page).textContent();
    await page.goto('/shop?shape=Round');
    await expect(shown(page)).not.toHaveText(all!);
    const link = page.getByRole('navigation').getByRole('link', { name: 'Shop', exact: true });
    await (await interactive(link.first())).click();
    await expect(shown(page)).toHaveText(all!);
    await expect(page).toHaveURL(/\/shop$/);
  });

  test('filters chosen quickly all count, and the address follows', async ({ page }) => {
    await page.goto('/shop');
    const round = page.getByRole('button', { name: /^Round \(/ });
    await interactive(round);
    await round.click();
    await expect(page).toHaveURL(/shape=Round/);
    await page.getByRole('combobox').selectOption('price-asc');
    await page.getByRole('button', { name: /^Round \(/ }).focus();
    await expect(page).toHaveURL(/shape=Round.*sort=price-asc|sort=price-asc.*shape=Round/);
    await expect(round).toHaveAttribute('aria-pressed', 'true');
  });

  test('another page starts at its top, and stays after a reload', async ({ page }) => {
    await page.goto('/shop');
    const next = await interactive(page.getByRole('button', { name: 'Next', exact: true }));
    await next.click();
    await expect(shown(page)).toHaveText(/^Showing 13/);
    await expect(shown(page)).toBeInViewport();
    await page.reload();
    await expect(shown(page)).toHaveText(/^Showing 13/);
  });
});

test.describe('search', () => {
  test('a repeated ?q= does not break the page', async ({ page }) => {
    const answer = await page.goto('/search?q=round&q=aviator');
    expect(answer!.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('round');
  });

  test('a search longer than the API takes is cut, not failed', async ({ page }) => {
    await page.goto(`/search?q=${'a'.repeat(200)}`);
    await expect(page.getByText(/^No results for/).filter({ visible: true })).toBeVisible();
    await expect(
      page.getByRole('textbox', { name: 'Search frames, sunglasses and brands' }),
    ).toHaveAttribute('maxlength', '120');
  });

  test('a second search starts without the filters of the first', async ({ page }) => {
    await page.goto('/search?q=classic');
    const filter = await interactive(
      page.getByRole('button', { name: /^Black \(|^Metal \(|^Unisex \(/i }).first(),
    );
    await filter.click();
    await expect(page.getByText(/filtered from/)).toBeVisible();
    // By role, not by label: while the page streams in, a hidden copy of the box
    // is in the document too.
    const box = page.getByRole('textbox', { name: 'Search frames, sunglasses and brands' });
    await box.fill('round');
    await box.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('round');
    await expect(page.getByText(/results? for/i).first()).toBeVisible();
    await expect(page.getByText(/filtered from/)).toBeHidden();
  });

  test('a failed suggestion does not become "No frames match"', async ({ page }) => {
    let asked = 0;
    await page.route('**/api/products/search**', (route) => {
      asked += 1;
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    });
    await page.goto('/about');
    await (await interactive(page.getByRole('button', { name: /search/i }).first())).click();
    const box = page.getByRole('combobox', { name: 'Search products' });
    await box.fill('classic');
    await expect.poll(() => asked).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    await box.blur();
    await box.focus();
    await expect(page.getByText(/^No frames match/)).toBeHidden();
  });
});

test('branches: a search with no match says so for the map too', async ({ page }) => {
  await page.goto('/branch-locator');
  const box = await interactive(page.getByRole('searchbox', { name: /Search branches/ }));
  await box.fill('zzzz');
  await expect(page.getByText('No branch matches that search.')).toBeVisible();
  await expect(page.getByText('Nothing to show on the map for that search.')).toBeVisible();
  await expect(page.getByText('Map pins are coming soon.')).toBeHidden();
});
