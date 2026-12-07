import { expect, type Page } from '@playwright/test';

/**
 * Open the first product on /shop that can actually be bought, and wait until
 * its Add to Cart button is enabled.
 *
 * "The first card" is not enough on its own: /shop still lists a frame whose
 * stock has run out, and its PDP renders Add to Cart disabled. CI starts from
 * a freshly seeded database, but a local stack keeps every order the suite
 * places, and the launch catalogue holds 2 units per frame (migration 0055),
 * so the first card goes out of stock after a couple of local runs. The specs
 * using this are about cart and checkout, not about which frame they buy.
 *
 * Add to Cart is also disabled while the PDP is still loading the product, so
 * a candidate is skipped only once the page says "Currently out of stock".
 */
export async function openPurchasableProduct(page: Page): Promise<void> {
  await page.goto('/shop');
  const cards = page.locator('a[href^="/product/"]');
  await expect(cards.first()).toBeVisible();
  const hrefs = [
    ...new Set(
      (await cards.evaluateAll((els) => els.map((el) => el.getAttribute('href')))).filter(
        (h): h is string => !!h,
      ),
    ),
  ];

  for (const href of hrefs) {
    await page.goto(href);
    const addToCart = page.getByRole('button', { name: /add to cart/i }).first();
    // The notice renders twice (page body and sticky purchase bar); either one will do.
    const outOfStock = page.getByText(/currently out of stock/i).first();
    let state = 'loading';
    await expect
      .poll(
        async () => {
          if (await addToCart.isEnabled()) state = 'ready';
          else if (await outOfStock.isVisible()) state = 'out-of-stock';
          return state;
        },
        { message: `${href} never became purchasable or out of stock` },
      )
      .not.toBe('loading');
    if (state === 'ready') return;
  }
  throw new Error(
    `none of the ${hrefs.length} products on the first /shop page can be added to the cart`,
  );
}
