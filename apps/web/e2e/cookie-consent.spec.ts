import { test, expect, type Page } from '@playwright/test';

/**
 * Cookie consent (wave 4). Essential cookies only by default: no Google
 * Analytics request and no gtag script until the visitor opts in. Google is
 * never contacted for real — every Google request is answered by a stub.
 *
 * The post-opt-in assertion that GA actually loads needs a build with
 * NEXT_PUBLIC_GA_ID set (and the same variable in this process); without it
 * the spec checks that nothing loads either way.
 */

// Start with no consent cookie (the config pre-answers the banner for the other specs).
test.use({ storageState: { cookies: [], origins: [] } });

const GA_ID = process.env.NEXT_PUBLIC_GA_ID;
const GOOGLE = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com/;

async function stubGoogle(page: Page): Promise<string[]> {
  const hits: string[] = [];
  await page.route(GOOGLE, (route) => {
    hits.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
  });
  return hits;
}

const gaScripts = (page: Page) => page.locator('script[src*="googletagmanager.com"]');

test('no analytics before opt-in; the choice is remembered for 6 months', async ({
  page,
  context,
}) => {
  const hits = await stubGoogle(page);
  await page.goto('/privacy');

  const banner = page.getByTestId('cookie-consent');
  await expect(banner).toBeVisible();
  await expect(banner.getByRole('link', { name: /privacy policy/i })).toHaveAttribute(
    'href',
    '/privacy',
  );
  await page.waitForLoadState('networkidle');
  await expect(gaScripts(page)).toHaveCount(0);
  expect(hits).toEqual([]);

  await banner.getByRole('button', { name: /essential only/i }).click();
  await expect(banner).toBeHidden();

  const cookie = (await context.cookies()).find((c) => c.name === 'optex_cookie_consent');
  expect(cookie?.value).toBe('essential');
  const days = ((cookie?.expires ?? 0) * 1000 - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(175);
  expect(days).toBeLessThanOrEqual(181);

  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('cookie-consent')).toBeHidden();
  await expect(gaScripts(page)).toHaveCount(0);
  expect(hits).toEqual([]);
});

test('"Cookie settings" in the footer reopens the banner and opting in loads GA', async ({
  page,
  context,
}) => {
  const hits = await stubGoogle(page);
  await page.goto('/privacy');
  await page
    .getByTestId('cookie-consent')
    .getByRole('button', { name: /essential only/i })
    .click();

  await page.getByRole('button', { name: 'Cookie settings' }).click();
  const banner = page.getByTestId('cookie-consent');
  await expect(banner).toBeVisible();
  expect(hits).toEqual([]);

  await banner.getByRole('button', { name: /accept analytics/i }).click();
  await expect(banner).toBeHidden();
  const cookie = (await context.cookies()).find((c) => c.name === 'optex_cookie_consent');
  expect(cookie?.value).toBe('analytics');

  if (GA_ID) {
    await expect(gaScripts(page)).toHaveCount(1);
    await expect.poll(() => hits.some((u) => u.includes('gtag/js'))).toBe(true);
  } else {
    // No GA configured in this build: opting in must still load nothing.
    await page.waitForLoadState('networkidle');
    await expect(gaScripts(page)).toHaveCount(0);
    expect(hits).toEqual([]);
  }
});
