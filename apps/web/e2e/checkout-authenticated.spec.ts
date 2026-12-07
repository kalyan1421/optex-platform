import { test, expect, Page } from '@playwright/test';
import { openPurchasableProduct } from './lib/catalogue';

/**
 * The authenticated half of checkout — everything `smoke.spec.ts` stops
 * short of, because that suite deliberately ends at "a signed-out shopper is
 * sent to login". Nothing before this file verified that a signed-in shopper
 * can actually get through the form and reach `POST /checkout`.
 *
 * `POST /checkout` genuinely runs here — the order is created, VAT and
 * totals are computed server-side, and `place_order` commits a real row. What
 * this suite does NOT verify is a completed payment; `day2-order-flows.spec.ts`
 * settles payments end to end through the test-payment screen.
 *
 * The online-payment case needs the API to OFFER M-Pesa. Since the launch
 * sprint the checkout only lists the methods `GET /api/payments/config`
 * returns, and an API without M-Pesa credentials offers cash on delivery
 * alone — there is no M-Pesa radio to pick. Local dev and the CI `smoke` job
 * therefore run the API with `PAYMENTS_MODE=mock`, which offers every rail
 * without contacting a provider; the test checks that first so a
 * misconfigured API fails with that reason instead of a 60 s locator timeout.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:1111';

function throwawayEmail(): string {
  return `checkout-e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;
}

async function signUpFreshAccount(page: Page): Promise<void> {
  const email = throwawayEmail();
  await page.goto('/signup');
  await page.getByPlaceholder('John Doe').fill('Checkout E2E Tester');
  await page.getByPlaceholder('john@example.com').fill(email);
  const passwords = page.getByPlaceholder('••••••••');
  await passwords.nth(0).fill('TestPassword123!');
  await passwords.nth(1).fill('TestPassword123!');
  await page.locator('input[type="checkbox"]').first().check();
  await page.getByRole('button', { name: /create account/i }).click();
  await page.waitForURL('**/profile', { timeout: 20_000 });
}

async function addFirstProductToCart(page: Page): Promise<void> {
  await openPurchasableProduct(page);
  await page
    .getByRole('button', { name: /add to cart/i })
    .first()
    .click();
  await page.waitForURL('**/cart');
}

async function fillShippingDetails(page: Page): Promise<void> {
  await page.getByPlaceholder('Jane').fill('Checkout');
  await page.getByPlaceholder('Doe').fill('E2E Tester');
  await page.getByPlaceholder('123 Vision Avenue').fill('456 Test Street');
  await page.getByPlaceholder('London').fill('Nairobi');
  await page.getByPlaceholder('0712 345 678').fill('0712345678');
  await page.locator('select').first().selectOption('Nairobi');
}

test.describe('Authenticated checkout', () => {
  test.beforeEach(async ({ page }) => {
    await signUpFreshAccount(page);
    await addFirstProductToCart(page);
  });

  test('a signed-in shopper reaches the checkout form, not a login redirect', async ({ page }) => {
    await page.getByRole('link', { name: /proceed to checkout/i }).click();
    await page.waitForURL('**/checkout');
    await expect(page.getByPlaceholder('Jane')).toBeVisible();
  });

  test('placing an order without shipping details is refused, with a clear reason', async ({
    page,
  }) => {
    await page.goto('/checkout');
    await page.getByRole('button', { name: /^place order$/i }).click();

    await expect(page.getByText(/complete the shipping address fields/i)).toBeVisible();
    // No order should exist to be confused with a real one.
    await expect(page).toHaveURL(/\/checkout$/);
  });

  test('a fully completed order form reaches the payment step — the real local-dev boundary', async ({
    page,
  }) => {
    const cfg = await (await fetch(`${API_URL}/api/payments/config`)).json();
    expect(
      cfg.methods,
      'API must offer M-Pesa (run it with PAYMENTS_MODE=mock, or with M-Pesa credentials)',
    ).toContain('mpesa');

    await page.goto('/checkout');
    await fillShippingDetails(page);

    // Cash on delivery is the default method since the launch sprint (contract
    // C8), and a COD order skips the payment step entirely. This test is about
    // the online-payment hand-off, so it picks M-Pesa explicitly.
    await page.getByRole('heading', { name: /payment information/i }).click();
    const mpesa = page.getByRole('radio', { name: /^m-pesa/i });
    await mpesa.check();
    await expect(mpesa).toBeChecked();

    await page.getByRole('button', { name: /^place order$/i }).click();

    // "Complete your payment" only renders once `POST /checkout` has returned
    // an order — so reaching it is the signal that `place_order` committed a
    // real row. With PAYMENTS_MODE=mock the STK push is accepted and the page
    // waits for the phone; against a real provider it may instead show an
    // M-Pesa-specific error. Either way the page is about M-Pesa, never the
    // shipping-validation error.
    await expect(page.getByRole('heading', { name: /complete your payment/i })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/m-?pesa/i).first()).toBeVisible();
    await expect(page.getByText(/complete the shipping address fields/i)).not.toBeVisible();
  });
});
