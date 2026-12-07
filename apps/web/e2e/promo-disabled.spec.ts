import { test, expect } from '@playwright/test';
import { createSignedInSession, mockApi, signIn, type TestSession } from './lib/mock-api';

/**
 * Promo codes are off at launch (`PROMO_CODES_ENABLED`, surfaced as
 * `promoCodes` on `GET /payments/config`). With every OPTEX API call mocked
 * (lib/mock-api.ts), the cart must show no promo box when the flag is false,
 * and show it when it is true — so the box is driven by the flag, not gone.
 */

let session: TestSession;
test.beforeAll(async () => {
  session = await createSignedInSession();
});

const CART_WITH_LINE = {
  cartId: 'cart-e2e',
  items: [
    {
      id: 'line-1',
      productId: 'p-1',
      quantity: 1,
      lensOption: null,
      lens: null,
      lensPriceKes: 0,
      unitPriceKes: 3500,
      product: {
        id: 'p-1',
        slug: 'classic-aviator',
        name: 'Classic Aviator',
        brand: 'Optex',
        priceKes: 3500,
        image: null,
      },
      lineTotalKes: 3500,
    },
  ],
  itemCount: 1,
  subtotalKes: 3500,
  lensesKes: 0,
  delivery: {
    deliveryFeeKes: 300,
    flatFeeKes: 300,
    freeOverKes: 5000,
    freeDelivery: false,
    remainingForFreeKes: 1500,
    pickupInStore: true,
    nairobiSameDay: false,
  },
  promo: null,
  discountKes: 0,
  vatKes: 560,
  totalKes: 4060,
};

function config(promoCodes: boolean) {
  return () => ({ mode: 'mock', methods: ['cod', 'mpesa', 'pesapal'], promoCodes });
}

test('the cart shows no promo-code box when promo codes are disabled', async ({ page }) => {
  const calls = await mockApi(page, session, {
    'GET /payments/config': config(false),
    'GET /cart': () => CART_WITH_LINE,
  });
  await signIn(page, '/cart');
  await expect(page.getByText('Classic Aviator').first()).toBeVisible();
  await expect(
    page.getByRole('button', { name: /change lenses for classic aviator/i }),
  ).toBeVisible();
  // The flag has been read, so the box would be on its way if it were coming.
  await expect.poll(() => calls.includes('GET /payments/config')).toBe(true);
  await page.waitForTimeout(500);
  await expect(page.getByTestId('promo-box')).toHaveCount(0);
  await expect(page.getByText(/have a promo code/i)).toHaveCount(0);
  await expect(page.getByPlaceholder('Enter code')).toHaveCount(0);
  expect(calls).toContain('GET /payments/config');
  expect(calls.some((c) => c.includes('apply-promo'))).toBe(false);
});

test('the promo-code box comes back when promo codes are enabled', async ({ page }) => {
  await mockApi(page, session, {
    'GET /payments/config': config(true),
    'GET /cart': () => CART_WITH_LINE,
  });
  await signIn(page, '/cart');
  await expect(page.getByTestId('promo-box')).toBeVisible();
  await expect(page.getByPlaceholder('Enter code')).toBeVisible();
});
