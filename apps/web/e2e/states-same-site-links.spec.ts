import { expect, test, type Page } from '@playwright/test';
import { sameSitePath, signInPath } from '../lib/same-site-path';
import { interactive } from './lib/interactive';
import { mockApi, type TestSession } from './lib/mock-api';
import { signUpSession, useSession } from './lib/signed-in';

/**
 * Links that carry the page to go to next. They must never lead off the site,
 * and must bring the customer back to where they were.
 */

const OTHER_SITE = [
  'https://evil.example',
  'HTTPS://evil.example/profile',
  '//evil.example',
  '///evil.example',
  '/\\evil.example',
  '\\/evil.example',
  '\\\\evil.example',
  '/\t/evil.example',
  '/\n/evil.example',
  '/\r\n//evil.example',
  '\t//evil.example',
  ' //evil.example',
  '/.//evil.example',
  '/..//evil.example',
  '/a/..//evil.example',
  '/%2e%2e//evil.example',
  '//evil.example\\@localhost/profile',
  '//localhost@evil.example/profile',
  '//',
  'javascript:alert(1)',
  'data:text/html,x',
  'evil.example',
  'checkout',
  '',
];

test.describe('an address from the query string', () => {
  for (const value of OTHER_SITE) {
    test(`is refused: ${JSON.stringify(value)}`, () => {
      expect(sameSitePath(value, '/safe')).toBe('/safe');
    });
  }

  test('is refused when it is missing', () => {
    expect(sameSitePath(null, '/safe')).toBe('/safe');
    expect(sameSitePath(undefined, null)).toBeNull();
  });

  test('is kept when it is a page of this site', () => {
    for (const path of [
      '/',
      '/checkout',
      '/appointments?branch=b-1&x=2',
      '/search?q=ray%20ban',
      '/profile#order-history',
      '/product/a-b?next=https://evil.example',
      '/newsletter/unsubscribe?u=//evil.example',
    ]) {
      expect(sameSitePath(path, '/safe')).toBe(path);
    }
  });

  test('is carried to sign-in and refused there when it leaves the site', () => {
    expect(signInPath('/checkout?a=1&b=2')).toBe('/login?redirect=%2Fcheckout%3Fa%3D1%26b%3D2');
    expect(signInPath('/checkout', '/signup')).toBe('/signup?redirect=%2Fcheckout');
    expect(signInPath('//evil.example')).toBe('/login');
  });
});

const ADDRESS = {
  id: 'a-1',
  label: 'Home',
  name: 'Jane Mwangi',
  phone: '0712345678',
  address: '1 Test Road',
  city: 'Nairobi',
  county: 'Nairobi',
  postal: null,
  is_default: true,
};

/** Signs in through the real form and stops at [path], however it is written. */
async function signInTo(page: Page, path: string) {
  await page.goto(`/login?redirect=${encodeURIComponent(path)}`);
  await interactive(page.getByRole('button', { name: 'Sign In', exact: true }));
  await page.getByPlaceholder('Enter your email').fill('mocked@optex-test.local');
  await page.getByPlaceholder('Enter your password').fill('irrelevant-mocked');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
}

test.describe('in the browser', () => {
  let session: TestSession;
  test.beforeAll(async () => {
    session = await signUpSession();
  });
  // Nothing may leave the machine, whatever the page under test does.
  test.beforeEach(async ({ page }) => {
    await page.route(
      (url) => url.hostname === 'evil.example',
      (route) => route.fulfill({ contentType: 'text/html', body: '<h1>another site</h1>' }),
    );
  });

  for (const from of ['https://evil.example/', '//evil.example/', '/\\evil.example/']) {
    test(`saving an address opened with from=${from} stays on the site`, async ({
      page,
      baseURL,
    }) => {
      await mockApi(page, session, {
        'GET /addresses': () => [ADDRESS],
        'PATCH /addresses/a-1': () => ADDRESS,
      });
      await useSession(page, session, baseURL!);
      await page.goto(`/profile/addresses?edit=a-1&from=${encodeURIComponent(from)}`);
      const back = page.getByRole('link', { name: /^Back to/ });
      await expect(back).toHaveAttribute('href', '/profile');
      const save = await interactive(page.getByRole('button', { name: 'Save Changes' }));
      await save.click();
      await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
      expect(new URL(page.url()).hostname).toBe('localhost');
    });
  }

  test('saving an address opened from checkout goes back to checkout', async ({
    page,
    baseURL,
  }) => {
    await mockApi(page, session, {
      'GET /addresses': () => [ADDRESS],
      'PATCH /addresses/a-1': () => ADDRESS,
    });
    await useSession(page, session, baseURL!);
    await page.goto('/profile/addresses?edit=a-1&from=/checkout');
    await expect(page.getByRole('link', { name: 'Back to Checkout' })).toHaveAttribute(
      'href',
      '/checkout',
    );
    await (await interactive(page.getByRole('button', { name: 'Save Changes' }))).click();
    await page.waitForURL('**/checkout');
  });

  test('signing in with a redirect to another site opens the home page', async ({ page }) => {
    await mockApi(page, session);
    await signInTo(page, '/\\evil.example');
    await page.waitForURL((u) => u.pathname !== '/login');
    expect(page.url()).toMatch(/^http:\/\/localhost:\d+\/$/);
  });
});
