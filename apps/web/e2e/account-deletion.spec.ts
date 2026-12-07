import { test, expect } from '@playwright/test';
import { createSignedInSession, mockApi, signIn, type TestSession } from './lib/mock-api';

/** Profile → Security → Delete account, with the API mocked (Supabase Auth only). */

let session: TestSession;
test.beforeEach(async () => {
  session = await createSignedInSession();
});

test('open orders block deletion with a clear explanation', async ({ page }) => {
  await mockApi(page, session, {
    'POST /me/delete': () => ({
      status: 409,
      body: { statusCode: 409, code: 'OPEN_ORDERS', message: 'You have open orders' },
    }),
  });
  await signIn(page, '/profile/security');

  await page.getByRole('button', { name: /delete my account/i }).click();
  const confirm = page.getByRole('button', { name: /permanently delete account/i });
  await expect(confirm).toBeDisabled();
  await page.getByLabel(/type delete to confirm/i).fill('DELETE');
  await confirm.click();
  // Scoped to the form: Next's route announcer also has role=alert.
  await expect(page.locator('form [role="alert"]')).toContainText(/order/i);
  await expect(page).toHaveURL(/\/profile\/security/);
});

test('typed confirmation deletes the account, signs out and lands on the notice', async ({
  page,
}) => {
  let deleted = false;
  await mockApi(page, session, {
    'POST /me/delete': () => {
      deleted = true;
      return { status: 200, body: { deleted: true } };
    },
  });
  await signIn(page, '/profile/security');

  await page.getByRole('button', { name: /delete my account/i }).click();
  await page.getByLabel(/type delete to confirm/i).fill('delete');
  await page.getByRole('button', { name: /permanently delete account/i }).click();

  await page.waitForURL('**/account-deletion?deleted=1');
  expect(deleted).toBe(true);
  await expect(page.getByText(/your account has been deleted/i)).toBeVisible();
});
