import { expect, test, type Page } from '@playwright/test';
import { interactive } from './lib/interactive';
import { mockApi, type TestSession } from './lib/mock-api';
import { signUpSession, useSession } from './lib/signed-in';

/**
 * Opening the link from a password-reset email. The link carries a session in
 * the part after `#`; here it is the session of a throwaway customer.
 */

let session: TestSession;
test.beforeAll(async () => {
  session = await signUpSession();
});

function linkFor({ accessToken, refreshToken }: TestSession) {
  return `/reset-password#access_token=${accessToken}&expires_in=3600&refresh_token=${refreshToken}&token_type=bearer&type=recovery`;
}

const submit = (page: Page) => page.getByRole('button', { name: 'Set New Password' });
const problem = (page: Page) => page.locator('form').getByRole('alert');

async function fill(page: Page, password: string) {
  await page.getByLabel('New Password').fill(password);
  await page.getByLabel('Confirm Password').fill(password);
}

test('a good link sets the new password and leaves the address', async ({ page }) => {
  let sent: unknown;
  let bearer: string | undefined;
  await mockApi(page, session, {
    'POST /auth/reset-password': (req) => {
      sent = req.postDataJSON();
      bearer = req.headers().authorization;
      return { message: 'ok' };
    },
  });
  await page.goto(linkFor(session));
  await expect(submit(page)).toBeEnabled();
  await expect(problem(page)).toBeHidden();
  expect(new URL(page.url()).hash).toBe('');

  await fill(page, 'Seven77');
  await submit(page).click();
  expect(sent).toBeUndefined();

  await fill(page, 'NewPassword1!');
  await submit(page).click();
  await expect(page.getByText('Password updated!')).toBeVisible();
  expect(sent).toEqual({ password: 'NewPassword1!' });
  expect(bearer === `Bearer ${session.accessToken}`).toBe(true);
});

test('a used or expired link says so and offers a new one', async ({ page }) => {
  await mockApi(page, session);
  await page.goto(
    '/reset-password#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
  );
  await expect(problem(page)).toContainText('This link has expired or was already used.');
  await expect(page.getByRole('link', { name: 'Request new link' })).toHaveAttribute(
    'href',
    '/forgot-password',
  );
  await expect(submit(page)).toBeDisabled();
});

test('a link with a forged key is refused', async ({ page }) => {
  await mockApi(page, session);
  const forged = { ...session, accessToken: `${session.accessToken.slice(0, -6)}AAAAAA` };
  await page.goto(linkFor(forged));
  await expect(problem(page)).toContainText('This link has expired or was already used.');
  await expect(submit(page)).toBeDisabled();
});

test('a lost connection is not an expired link', async ({ page }) => {
  await mockApi(page, session);
  await page.route('**/auth/v1/user', (route) => route.abort('connectionrefused'));
  await page.goto(linkFor(session));
  await expect(problem(page)).toContainText('We could not check your reset link.');
  await expect(problem(page)).not.toContainText('expired');

  await page.unroute('**/auth/v1/user');
  await (await interactive(page.getByRole('button', { name: 'Try again' }))).click();
  await expect(submit(page)).toBeEnabled();
  await expect(problem(page)).toBeHidden();
});

test('a signed-in visitor without a link is not told that it is broken', async ({
  page,
  baseURL,
}) => {
  await useSession(page, session, baseURL!);
  await mockApi(page, session);
  await page.goto('/reset-password');
  await expect(submit(page)).toBeEnabled();
  await expect(problem(page)).toBeHidden();
});
