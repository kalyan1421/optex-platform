import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';
import { createServerClient } from '@supabase/ssr';
import { checkSignedIn } from '../lib/auth-session';
import { interactive } from './lib/interactive';
import { mockApi, type TestSession } from './lib/mock-api';
import { sessionCookies, signUpSession, useSession } from './lib/signed-in';

/** Signing in, staying signed in and signing out when something goes wrong. */

let session: TestSession;
test.beforeAll(async () => {
  session = await signUpSession();
});

const refusal = (status: number, message: string) => ({
  status,
  body: { statusCode: status, message },
});

async function changePassword(page: Page) {
  const save = await interactive(page.getByRole('button', { name: 'Update Password' }));
  await page.getByLabel('Current Password', { exact: true }).fill('wrong-one');
  await page.getByLabel('New Password', { exact: true }).fill('NewPassword1!');
  await page.getByLabel('Confirm New Password', { exact: true }).fill('NewPassword1!');
  await save.click();
}

test('a wrong current password is said so, and nobody is signed out', async ({ page, baseURL }) => {
  await useSession(page, session, baseURL!);
  await mockApi(page, session, {
    'POST /auth/login': () => refusal(401, 'Invalid login credentials'),
  });
  await page.goto('/profile/security');
  await changePassword(page);
  await expect(page.getByText('Current password is incorrect.')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(new URL(page.url()).pathname).toBe('/profile/security');
});

test('an outage is not a wrong password', async ({ page, baseURL }) => {
  await useSession(page, session, baseURL!);
  await mockApi(page, session, {
    'POST /auth/login': () => refusal(500, 'Internal server error'),
  });
  await page.goto('/profile/security');
  await changePassword(page);
  await expect(page.getByText('We could not check your password. Please try again.')).toBeVisible();
  await expect(page.getByText('Current password is incorrect.')).toBeHidden();
});

test('an expired session comes back to the same page after signing in', async ({
  page,
  baseURL,
}) => {
  await useSession(page, session, baseURL!);
  await mockApi(page, session, {
    'GET /addresses': () => refusal(401, 'Invalid or expired access token'),
  });
  await page.goto('/profile/addresses?from=/checkout');
  // The page itself sends them there too, without the reason: wait for the last word.
  await page.waitForURL('**/login?**expired=1**');
  const url = new URL(page.url());
  expect(url.searchParams.get('expired')).toBe('1');
  expect(url.searchParams.get('redirect')).toBe('/profile/addresses?from=/checkout');
  await expect(page.getByText('Your session has expired. Please sign in again.')).toBeVisible();
});

test('signing up from checkout goes on to checkout', async ({ page }) => {
  await mockApi(page, session, {
    'POST /auth/signup': () => ({
      user: { id: session.userId, email: session.email },
      session: { accessToken: session.accessToken, refreshToken: session.refreshToken },
    }),
  });
  await page.goto('/login?redirect=%2Fcheckout');
  await expect(page.getByRole('heading', { name: 'Sign in to check out.' })).toBeVisible();
  await (await interactive(page.getByRole('link', { name: 'Sign Up' }))).click();
  await page.waitForURL('**/signup**');
  await expect(page.getByRole('link', { name: 'Sign In' })).toHaveAttribute(
    'href',
    '/login?redirect=%2Fcheckout',
  );
  const create = await interactive(page.getByRole('button', { name: 'Create Account' }));
  await page.getByPlaceholder('John Doe').fill('States Tester');
  await page.getByPlaceholder('john@example.com').fill(session.email);
  await page.getByPlaceholder('••••••••').nth(0).fill('TestPassword123!');
  await page.getByPlaceholder('••••••••').nth(1).fill('TestPassword123!');
  await page.locator('input[type="checkbox"]').first().check();
  await create.click();
  await page.waitForURL('**/checkout');
});

for (const [name, answer] of [
  ['down', 'drop'],
  ['broken', 'error'],
] as const) {
  test(`sign out works while the sign-in service is ${name}`, async ({ page, baseURL }) => {
    await useSession(page, session, baseURL!);
    await mockApi(page, session);
    await page.route('**/auth/v1/logout**', (route) =>
      answer === 'drop'
        ? route.abort('connectionrefused')
        : route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }),
    );
    await page.goto('/profile');
    const signOut = await interactive(page.getByRole('button', { name: 'Sign out' }));
    // Eye-care answers left behind by a sign-in that was not finished.
    await page.evaluate(() => sessionStorage.setItem('optex_eye_care_draft', '{"age":"40"}'));
    await signOut.click();
    await page.waitForURL((u) => u.pathname === '/');
    expect(await page.evaluate(() => sessionStorage.getItem('optex_eye_care_draft'))).toBeNull();
    // Really out: a private page asks to sign in again.
    await page.goto('/profile');
    await page.waitForURL('**/login**');
  });
}

test.describe('when the sign-in service cannot say who is asking', () => {
  /** What the middleware makes of a Supabase Auth that answers [status]. */
  async function ask(status: number | 'hang', visitor: TestSession | null) {
    const server = http.createServer((_, res) => {
      if (status === 'hang') return;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: status, msg: 'no' }));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    try {
      const jar = visitor ? await sessionCookies(visitor, `http://localhost:${port}`) : [];
      return await checkSignedIn(
        createServerClient(`http://localhost:${port}`, 'anon', {
          cookies: { getAll: () => jar, setAll: () => {} },
        }),
      );
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }

  test('nobody is called signed out', async () => {
    expect(await ask(503, session)).toBeNull();
    expect(await ask(500, session)).toBeNull();
    expect(await ask(429, session)).toBeNull();
  });

  test('nobody waits for ever', async () => {
    const started = Date.now();
    expect(await ask('hang', session)).toBeNull();
    expect(Date.now() - started).toBeLessThan(8000);
  });

  test('a visitor and a refused session are still signed out', async () => {
    expect(await ask(503, null)).toBe(false);
    expect(await ask(403, session)).toBe(false);
  });
});
