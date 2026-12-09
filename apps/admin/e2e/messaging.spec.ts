import { test, expect } from '@playwright/test';
import { getTestDb } from './lib/test-db';
import { expectNoErrorState, shot } from './lib/helpers';

/**
 * SPEC-12 E — message templates (edit, preview, validation, restore) and
 * push broadcast. FCM is not configured in local/CI runs, so a broadcast must
 * fail with the API's clear 503 "not configured" message and record nothing.
 */
test.describe('Admin Notifications — Message templates', () => {
  const KEY = 'order.status.dispatched';
  const CHANNEL = 'sms';
  let before: {
    subject: string | null;
    body: string;
    updated_at: string;
    updated_by: string | null;
  } | null = null;

  test.beforeAll(async () => {
    const { data, error } = await getTestDb()
      .from('notification_templates')
      .select('subject, body, updated_at, updated_by')
      .eq('key', KEY)
      .eq('channel', CHANNEL)
      .maybeSingle();
    if (error) throw error;
    before = data;
  });

  test.afterAll(async () => {
    // Put the row back exactly — including updated_at/updated_by, so the
    // panel does not show "Last saved" from a test run.
    if (!before) return;
    await getTestDb()
      .from('notification_templates')
      .update(before)
      .eq('key', KEY)
      .eq('channel', CHANNEL);
  });

  test('edits an SMS with live preview, refuses bad input, then restores the built-in text', async ({
    page,
  }) => {
    await page.goto('/notifications/templates');
    await expect(
      page.getByRole('heading', { name: 'Message templates', exact: true }),
    ).toBeVisible();
    await expectNoErrorState(page);

    const group = page.getByText('Order: dispatched', { exact: true }).locator('xpath=..');
    await group.getByRole('button', { name: /^SMS/ }).click();
    await expect(page.getByText('Order: dispatched — SMS')).toBeVisible();

    const body = page.getByLabel('Message', { exact: true });
    const save = page.getByRole('button', { name: 'Save', exact: true });
    // The problems list (not Next's empty route announcer, also role=alert).
    const problems = page.locator('ul[role="alert"]');
    await expect(body).toHaveValue(before!.body);
    await expect(save).toBeDisabled(); // nothing changed yet

    // An unknown variable: flagged by the preview, and Save stays disabled.
    await body.fill('Optex: {{bogus_variable}} for order {{order_number}}.');
    await expect(problems).toContainText(/unknown variable/i);
    await expect(problems).toContainText('bogus_variable');
    await expect(save).toBeDisabled();

    // Over the 459-character SMS limit.
    await body.fill(`Optex: order {{order_number}} ${'x'.repeat(470)}`);
    await expect(problems).toContainText(/limit is 459/i);
    await expect(save).toBeDisabled();

    // A valid edit: the preview fills the variable with sample data.
    const edited = 'Optex E2E: order {{order_number}} is on the way.';
    await body.fill(edited);
    await expect(problems).toHaveCount(0);
    const preview = page.getByText(/^Optex E2E: order [^{}]+ is on the way\.$/);
    await expect(preview).toBeVisible();
    await expect(preview).not.toContainText('{{');
    await expect(save).toBeEnabled();
    await shot(page, 'notifications-templates');
    await save.click();
    await expect(page.getByText('Order: dispatched (SMS) saved')).toBeVisible();
    await expect(group.getByRole('button', { name: 'SMS •' })).toBeVisible();

    await page.reload();
    await page
      .getByText('Order: dispatched', { exact: true })
      .locator('xpath=..')
      .getByRole('button', { name: /^SMS/ })
      .click();
    await expect(body).toHaveValue(edited);

    // Restore the built-in text through the UI.
    await page.getByRole('button', { name: 'Built-in text' }).click();
    await expect(body).toHaveValue('Optex: your order {{order_number}} has been dispatched.');
    await save.click();
    await expect(page.getByText('Order: dispatched (SMS) saved')).toBeVisible();
    await expect(
      page
        .getByText('Order: dispatched', { exact: true })
        .locator('xpath=..')
        .getByRole('button', { name: 'SMS', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Built-in text' })).toBeDisabled();
  });
});

test.describe('Admin Notifications — Push broadcast', () => {
  const title = `E2E broadcast ${Date.now()}`;

  test.afterAll(async () => {
    // Nothing should have been written; clean up defensively anyway.
    await getTestDb().from('notification_broadcasts').delete().eq('title', title);
  });

  test('without FCM configured, sending shows the clear "not configured" message', async ({
    page,
  }) => {
    await page.goto('/notifications/broadcast');
    await expect(page.getByRole('heading', { name: 'Push broadcast', exact: true })).toBeVisible();
    await expectNoErrorState(page);

    const send = page.getByRole('button', { name: 'Send now' });
    await expect(send).toBeDisabled(); // title and message required

    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Message').fill('E2E: this must never reach a device.');
    // A link outside the allowed shapes blocks sending.
    await page.getByLabel('Opens (optional)').fill('https://example.com');
    await expect(send).toBeDisabled();
    await page.getByLabel('Opens (optional)').fill('/offers');
    await expect(send).toBeEnabled();
    await expect(page.getByText('Optex · preview')).toBeVisible();

    const responsePromise = page.waitForResponse(
      (r) => r.url().includes('/admin/') && r.request().method() === 'POST',
    );
    page.once('dialog', (d) => void d.accept());
    await send.click();
    const response = await responsePromise;
    expect(response.status()).toBe(503);

    await expect(
      page.getByText(/push notifications are not configured on the server/i),
    ).toBeVisible();
    // The form is kept so nothing typed is lost.
    await expect(page.getByLabel('Title')).toHaveValue(title);
    await shot(page, 'notifications-broadcast');

    const { data } = await getTestDb()
      .from('notification_broadcasts')
      .select('id')
      .eq('title', title);
    expect(data ?? []).toHaveLength(0);
  });
});
