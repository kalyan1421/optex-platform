import { test, expect, type Page } from '@playwright/test';
import manifest from '../lib/tryon-manifest.json' with { type: 'json' };

/**
 * Virtual try-on (/try-on) and its entry point on the PDP.
 *
 * The camera is never real here: `getUserMedia` is replaced before any page
 * script runs so it rejects the way a browser does when the shopper (or a
 * policy) blocks the camera. What is asserted is the fallback a shopper then
 * gets: an explanation and the upload-a-photo path. Browser `/api/**` calls
 * are not needed by these pages; the frame list is rendered on the server and
 * still renders (without prices) if the API is down.
 */

const SLUG = Object.keys(manifest)[0];

async function denyCamera(page: Page) {
  await page.addInitScript(() => {
    const deny = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    if (navigator.mediaDevices) {
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: deny });
    }
  });
}

test.describe('Virtual try-on', () => {
  test('camera denied falls back to uploading a photo', async ({ page }) => {
    await denyCamera(page);
    await page.goto('/try-on');

    await expect(page.getByRole('heading', { level: 1, name: /virtual try-on/i })).toBeVisible();
    // Privacy copy is shown before the camera is ever requested.
    await expect(page.getByText(/nothing is uploaded/i).first()).toBeVisible();

    await page.getByRole('button', { name: /use my camera/i }).click();

    // Next's route announcer is also role=alert, hence the filter.
    const alert = page.getByRole('alert').filter({ hasText: /camera/i });
    await expect(alert).toContainText(/camera access is blocked/i);
    await expect(page.getByRole('button', { name: /^upload a photo$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /try the camera again/i })).toBeVisible();
    await expect(page.getByLabel(/upload a photo of your face/i)).toHaveAttribute(
      'accept',
      'image/*',
    );
  });

  test('?product= preselects that frame in the carousel', async ({ page }) => {
    await page.goto(`/try-on?product=${SLUG}`);
    const carousel = page.getByRole('list', { name: /frames to try on/i });
    await expect(carousel.getByRole('button')).toHaveCount(Object.keys(manifest).length);
    await expect(carousel.locator('button[aria-pressed="true"]')).toHaveCount(1);
    await expect(page.getByRole('link', { name: /view frame details/i })).toHaveAttribute(
      'href',
      `/product/${SLUG}`,
    );
  });

  test('a frame with an overlay shows Try on on its product page', async ({ page }) => {
    const res = await page.goto(`/product/${SLUG}`);
    test.skip(res?.status() === 404, `catalogue has no ${SLUG} (migration 0055 not applied)`);

    const tryOn = page.getByRole('link', { name: /try on .* with your camera/i });
    await expect(tryOn).toBeVisible();
    await expect(tryOn).toHaveAttribute('href', `/try-on?product=${SLUG}`);
  });
});
