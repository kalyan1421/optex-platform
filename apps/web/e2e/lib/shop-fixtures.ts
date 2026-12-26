import type { Page } from '@playwright/test';
import type { Handler, Handlers, Json } from './mock-api';

/** Cart, delivery and branch answers for the `states-*` specs. */

export const FRAME = {
  id: 'p-1',
  slug: 'classic-aviator',
  name: 'Classic Aviator',
  brand: 'Optex',
  priceKes: 4000,
  image: null,
};

export function cartOf(quantity: number, frame = FRAME) {
  const subtotalKes = frame.priceKes * quantity;
  const vatKes = +(subtotalKes * 0.16).toFixed(2);
  return {
    cartId: 'cart-e2e',
    items:
      quantity === 0
        ? []
        : [
            {
              id: 'line-1',
              productId: frame.id,
              quantity,
              lensOption: null,
              lens: null,
              lensPriceKes: 0,
              unitPriceKes: frame.priceKes,
              product: frame,
              lineTotalKes: subtotalKes,
            },
          ],
    itemCount: quantity,
    subtotalKes,
    promo: null,
    discountKes: 0,
    vatKes,
    totalKes: subtotalKes + vatKes,
  };
}

export const DOWN: Handler = () => ({
  status: 500,
  body: { statusCode: 500, message: 'Internal server error' } as Json,
});

/** What the cart and checkout pages ask for besides the cart itself. */
export const SHOP: Handlers = {
  'GET /delivery/settings': () => ({
    flatFeeKes: 300,
    freeOverKes: null,
    nairobiSameDay: false,
    pickupInStore: true,
  }),
  'GET /delivery/options': () => ({ zones: [], stations: [] }),
  'GET /branches': () => [
    {
      id: 'b-1',
      slug: 'kimathi',
      name: 'Kimathi Street',
      address: '1 Kimathi Street',
      hours: null,
    },
  ],
  'GET /lens-options': () => [],
};

export async function fillAddress(page: Page, overrides: { last?: string } = {}) {
  await page.getByPlaceholder('Jane').fill('Checkout');
  await page.getByPlaceholder('Doe').fill(overrides.last ?? 'Tester');
  await page.getByLabel('Address Line 1').fill('456 Test Street');
  await page.getByLabel('City', { exact: true }).fill('Nairobi');
  await page.getByPlaceholder('0712 345 678').fill('0712345678');
  await page.locator('#checkout-county').selectOption('Nairobi');
}
