import { test, expect } from '@playwright/test';
import { createSignedInSession, mockApi, signIn, type TestSession } from './lib/mock-api';

/** Upload a prescription card from the profile page, API mocked (Supabase Auth only). */

let session: TestSession;
test.beforeAll(async () => {
  session = await createSignedInSession();
});

// 1x1 transparent PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

test('a PNG prescription uploads as multipart and shows the review notice', async ({ page }) => {
  let contentType = '';
  await mockApi(page, session, {
    'POST /prescriptions/upload': (req) => {
      contentType = req.headers()['content-type'] ?? '';
      // The row shape `PrescriptionsService.upload` returns (PRESCRIPTION_COLUMNS).
      return {
        id: 'rx-1',
        customer_id: session.userId,
        order_id: null,
        file_url: `${session.userId}/rx-1.png`,
        sphere_od: null,
        sphere_os: null,
        cyl_od: null,
        cyl_os: null,
        axis_od: null,
        axis_os: null,
        pd: null,
        status: 'pending',
        processed_at: null,
        created_at: new Date().toISOString(),
      };
    },
  });
  await signIn(page, '/profile');

  await page.getByLabel('Upload your prescription').first().setInputFiles({
    name: 'prescription.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await page
    .getByRole('button', { name: /^upload prescription$/i })
    .first()
    .click();

  // The empty state (and the uploader inside it) is replaced by the record
  // panel as soon as the upload returns; the review notice must survive that.
  await expect(page.getByText(/an optician will review it/i).first()).toBeVisible();
  await expect(page.getByText(/pending review/i).first()).toBeVisible();
  expect(contentType).toMatch(/multipart\/form-data/);
});

test('an unsupported file type is refused before anything is sent', async ({ page }) => {
  const calls = await mockApi(page, session);
  await signIn(page, '/profile');

  await page
    .getByLabel('Upload your prescription')
    .first()
    .setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not a prescription'),
    });
  await expect(page.getByText(/file type is not supported/i).first()).toBeVisible();
  expect(calls.filter((c) => c.startsWith('POST /prescriptions'))).toHaveLength(0);
});
