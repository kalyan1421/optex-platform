import { test, expect } from '@playwright/test';
import { getTestDb } from './lib/test-db';
import { expectCsvDownload, expectNoErrorState, shot } from './lib/helpers';

/**
 * SPEC-12 D — testimonials (CRUD), newsletter subscribers (list + CSV) and
 * the WhatsApp support number. Shared state is put back afterwards: created
 * rows are deleted and the WhatsApp setting is restored to the exact row it
 * was before the run (value, updated_at, updated_by).
 */
test.describe('Admin Content — Testimonials', () => {
  const name = `E2E Wanjiru ${Date.now()}`;

  test.afterAll(async () => {
    await getTestDb().from('testimonials').delete().eq('name', name);
  });

  test('adds a hidden testimonial, edits it, then deletes it', async ({ page }) => {
    await page.goto('/content/testimonials');
    await expect(page.getByRole('heading', { name: 'Testimonials', exact: true })).toBeVisible();
    await expectNoErrorState(page);

    // Name and quote are required — checked before any request.
    await page.getByRole('button', { name: 'Add testimonial' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Add testimonial' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Name and quote are required')).toBeVisible();

    // Created hidden, so the storefront home never shows test text.
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByLabel('Location (optional)').fill('Westlands, Nairobi');
    await dialog.getByLabel('Quote').fill('E2E: quick eye test and great frames.');
    await dialog.getByLabel('Rating').selectOption('4');
    await dialog.getByLabel('Active').uncheck();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Testimonial added')).toBeVisible();
    await expect(page.getByRole('dialog')).not.toBeVisible();

    const item = page.getByRole('listitem').filter({ hasText: name });
    await expect(item).toBeVisible();
    await expect(item.getByText('Hidden')).toBeVisible();
    await expect(item.getByLabel('4 out of 5')).toBeVisible();
    await shot(page, 'content-testimonials');

    // Edit.
    await item.getByRole('button', { name: `Edit testimonial from ${name}` }).click();
    await expect(dialog.getByRole('heading', { name: 'Edit testimonial' })).toBeVisible();
    await dialog.getByLabel('Quote').fill('E2E: edited quote.');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Testimonial saved')).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('listitem').filter({ hasText: name }).getByText('E2E: edited quote.'),
    ).toBeVisible();

    const { data: row } = await getTestDb()
      .from('testimonials')
      .select('active, rating')
      .eq('name', name)
      .single();
    expect(row).toEqual({ active: false, rating: 4 });

    // Delete (native confirm).
    page.once('dialog', (d) => void d.accept());
    await page
      .getByRole('listitem')
      .filter({ hasText: name })
      .getByRole('button', { name: `Delete testimonial from ${name}` })
      .click();
    await expect(page.getByText('Testimonial deleted')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: name })).toHaveCount(0);
  });
});

test.describe('Admin Newsletter', () => {
  const email = `e2e-newsletter-${Date.now()}@optex-test.local`;

  test.beforeAll(async () => {
    const { error } = await getTestDb()
      .from('newsletter_subscribers')
      .insert({ email, source: 'other' });
    if (error) throw error;
  });

  test.afterAll(async () => {
    await getTestDb().from('newsletter_subscribers').delete().eq('email', email);
  });

  test('lists subscribers, filters by email, and exports a CSV', async ({ page }) => {
    await page.goto('/newsletter');
    await expect(page.getByRole('heading', { name: 'Newsletter', exact: true })).toBeVisible();
    await expectNoErrorState(page);

    await page.getByLabel('Search by email').fill(email);
    const row = page.getByRole('row').filter({ hasText: email });
    await expect(row).toBeVisible();
    await expect(row.getByText('Subscribed')).toBeVisible();
    await expect(row.getByText('Other')).toBeVisible();
    await expect(page.getByText('1 matching')).toBeVisible();
    await shot(page, 'newsletter');

    const { header, lines } = await expectCsvDownload(
      page,
      page.getByRole('button', { name: 'Export CSV' }),
    );
    expect(header.map((h) => h.toLowerCase())).toContain('email');
    // The export applies the on-screen filter.
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(email);
  });
});

test.describe('Admin Content — Support contact (WhatsApp)', () => {
  const KEY = 'support.whatsapp_number';
  let before: { value: unknown; updated_at: string; updated_by: string | null } | null = null;

  test.beforeAll(async () => {
    const { data, error } = await getTestDb()
      .from('app_settings')
      .select('value, updated_at, updated_by')
      .eq('key', KEY)
      .maybeSingle();
    if (error) throw error;
    before = data;
  });

  test.afterAll(async () => {
    const db = getTestDb();
    if (before) {
      await db
        .from('app_settings')
        .update({
          value: before.value,
          updated_at: before.updated_at,
          updated_by: before.updated_by,
        })
        .eq('key', KEY);
    } else {
      await db.from('app_settings').delete().eq('key', KEY);
    }
  });

  test('rejects an invalid number, saves a valid one, then clears it again', async ({ page }) => {
    await page.goto('/content/support');
    await expect(page.getByRole('heading', { name: 'Support contact', exact: true })).toBeVisible();
    await expectNoErrorState(page);

    const input = page.getByLabel('Number');
    await input.fill('12345');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(/enter a valid phone number/i)).toBeVisible();

    await input.fill('0712 345 678');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('WhatsApp number saved')).toBeVisible();
    await expect(page.getByText('Live: customers chat with +254712345678.')).toBeVisible();
    await expect(input).toHaveValue('+254712345678');
    await shot(page, 'content-support');

    // The public contract the storefront and app read.
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:1111';
    const live = await (await fetch(`${apiUrl}/api/support/contact`)).json();
    expect(live.whatsappNumber).toBe('254712345678');

    await page.getByRole('button', { name: 'Hide button' }).click();
    await expect(page.getByText('WhatsApp button hidden')).toBeVisible();
    await expect(page.getByText('Not set: the WhatsApp button is hidden.')).toBeVisible();
    await expect(input).toHaveValue('');
  });
});
