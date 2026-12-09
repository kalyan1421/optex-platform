import { test, expect, type Page } from '@playwright/test';
import { getTestDb } from './lib/test-db';
import { createCustomer, signInThroughUi } from './lib/customer';

/**
 * SPEC-12 D: the footer newsletter form and the unsubscribe page, against the
 * real API and database.
 *
 * The visitor is signed in on purpose. `POST /api/newsletter` allows 5
 * sign-ups an hour per caller, and an anonymous caller is keyed on the IP —
 * every local run shares 127.0.0.1, so a signed-out spec would start failing
 * with 429 after a couple of runs. A signed-in caller gets their own bucket
 * (`UserAwareThrottlerGuard`), and a fresh customer per run keeps it clean.
 */

const db = () => getTestDb();
const email = `newsletter-e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;

test.describe.configure({ mode: 'serial' });

/** The unsubscribe page's own status line (the footer form has one too). */
const pageStatus = (page: Page) => page.locator('[role="status"]:not(#newsletter-status)');

test.afterAll(async () => {
  const { error } = await db().from('newsletter_subscribers').delete().eq('email', email);
  if (error) throw error;
});

async function subscribeFromFooter(page: Page, address: string) {
  const form = page.getByRole('form', { name: /newsletter sign-up/i });
  await form.scrollIntoViewIfNeeded();
  await form.getByLabel('Email address').fill(address);
  await form.getByRole('button', { name: /^subscribe$/i }).click();
  return form;
}

async function subscriberRow() {
  const { data, error } = await db()
    .from('newsletter_subscribers')
    .select('email, source, unsubscribe_token, unsubscribed_at')
    .eq('email', email)
    .maybeSingle();
  if (error) throw error;
  return data as {
    email: string;
    source: string;
    unsubscribe_token: string;
    unsubscribed_at: string | null;
  } | null;
}

test('subscribing from the footer, twice, gives the same answer and one row', async ({ page }) => {
  const customer = await createCustomer('newsletter', 'Letter');
  await signInThroughUi(page, customer);
  await page.goto('/');

  const status = page.locator('#newsletter-status');
  let form = await subscribeFromFooter(page, email);
  await expect(status).toHaveText(/you are subscribed/i);
  // The input clears on success.
  await expect(form.getByLabel('Email address')).toHaveValue('');

  // Same address again: identical message, so the form cannot be used to
  // find out who is already on the list.
  const firstMessage = await status.textContent();
  form = await subscribeFromFooter(page, email);
  await expect(status).toHaveText(/you are subscribed/i);
  expect(await status.textContent()).toBe(firstMessage);

  const row = await subscriberRow();
  expect(row).not.toBeNull();
  expect(row!.source).toBe('web_footer');
  expect(row!.unsubscribed_at).toBeNull();
  expect(row!.unsubscribe_token).toMatch(/^[0-9a-f]{64}$/);
});

test('the unsubscribe link from the database unsubscribes the address', async ({ page }) => {
  const row = await subscriberRow();
  expect(row, 'the previous test subscribes the address').not.toBeNull();

  await page.goto(`/newsletter/unsubscribe?token=${row!.unsubscribe_token}`);
  await expect(pageStatus(page)).toHaveText(/you have been unsubscribed/i);

  await expect.poll(async () => (await subscriberRow())?.unsubscribed_at ?? null).not.toBeNull();
});

test('an unknown unsubscribe token shows the invalid-link message', async ({ page }) => {
  await page.goto(`/newsletter/unsubscribe?token=${'0'.repeat(64)}`);
  await expect(pageStatus(page)).toHaveText(/link is not valid/i);

  // And no token at all is the same error state.
  await page.goto('/newsletter/unsubscribe');
  await expect(pageStatus(page)).toHaveText(/link is not valid/i);
});
