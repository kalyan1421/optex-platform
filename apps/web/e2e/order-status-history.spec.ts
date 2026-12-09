import { test, expect, type Page } from '@playwright/test';
import { getTestDb } from './lib/test-db';
import { openPurchasableProduct } from './lib/catalogue';
import { API_URL, createCustomer, signInThroughUi } from './lib/customer';

/**
 * SPEC-12 A: the tracking page shows the real time each stage was reached
 * (`order_status_history`, migration 0098), and no date for a stage the order
 * has not reached. Before 0098 every stage date was filled from the order's
 * creation time.
 *
 * A real COD order is placed through the storefront and the real API. Staff
 * then move it to `processing` — here directly with the service-role client,
 * which is exactly the path the 0098 trigger exists to catch (no RPC, no
 * actor setting). The order's creation is backdated two days (and so is the
 * history row its insert wrote) so "placed" and "processing" render as
 * different strings: the page shows minutes, and both would otherwise fall in
 * the same minute.
 */

const db = () => getTestDb();
const TWO_DAYS_AGO = new Date(Date.now() - 2 * 86_400_000).toISOString();

let orderId: string | undefined;

test.afterAll(async () => {
  // Give the frame's unit back (the local catalogue holds 2 per frame); the
  // order itself is deleted by global-teardown with its customer.
  if (!orderId) return;
  await db().rpc('cancel_order_and_restock', {
    p_order_id: orderId,
    p_notes: 'e2e order-status-history cleanup',
    p_actor_id: null,
    p_actor_role: 'system',
  });
});

/** The storefront's own stage-date format, evaluated in the browser. */
async function formatLikePage(page: Page, iso: string): Promise<string> {
  return page.evaluate(
    (value) =>
      new Date(value).toLocaleDateString('en-KE', {
        timeZone: 'Africa/Nairobi',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    iso,
  );
}

/** One stage column of the (desktop) timeline: label plus optional date. */
function stage(page: Page, label: string) {
  return page.getByText(label, { exact: true }).filter({ visible: true }).locator('xpath=..');
}

test('tracking shows real per-stage times, and none for stages not reached', async ({ page }) => {
  const customer = await createCustomer('status-history', 'Status');
  await signInThroughUi(page, customer);

  await openPurchasableProduct(page);
  await page
    .getByRole('button', { name: /add to cart/i })
    .first()
    .click();
  await page.waitForURL('**/cart');

  await page.goto('/checkout');
  await expect(page.getByPlaceholder('Jane')).toHaveValue(customer.firstName);
  await page.getByPlaceholder('Doe').fill('Tester');
  await page.getByPlaceholder('123 Vision Avenue').fill('1 History Road');
  await page.getByPlaceholder('London').fill('Nairobi');
  await page.getByPlaceholder('0712 345 678').fill('0712000111');
  await page.locator('#checkout-county').selectOption('Nairobi');
  await page.getByRole('heading', { name: /payment information/i }).click();
  await expect(page.getByRole('radio', { name: /^cash on delivery/i })).toBeChecked();
  await page.getByRole('button', { name: /^place order$/i }).click();

  await page.waitForURL('**/order-confirmation/**');
  orderId = page.url().split('/order-confirmation/')[1].split(/[?#]/)[0];

  // The insert trigger recorded the initial status.
  const { data: initial, error: initialError } = await db()
    .from('order_status_history')
    .select('from_status, to_status, actor_type, actor_id')
    .eq('order_id', orderId);
  if (initialError) throw initialError;
  expect(initial).toEqual([
    {
      from_status: null,
      to_status: 'received',
      actor_type: 'customer',
      actor_id: customer.authUserId,
    },
  ]);

  // Backdate the order's creation (see the header comment).
  for (const [table, column, key] of [
    ['orders', 'created_at', 'id'],
    ['order_status_history', 'changed_at', 'order_id'],
  ] as const) {
    const { error } = await db()
      .from(table)
      .update({ [column]: TWO_DAYS_AGO })
      .eq(key, orderId);
    if (error) throw error;
  }

  // Staff move it on. The update trigger records the change.
  const { error: updateError } = await db()
    .from('orders')
    .update({ status: 'processing' })
    .eq('id', orderId);
  if (updateError) throw updateError;

  const { data: history, error: historyError } = await db()
    .from('order_status_history')
    .select('from_status, to_status, changed_at, actor_type')
    .eq('order_id', orderId)
    .order('changed_at', { ascending: true });
  if (historyError) throw historyError;
  expect(history).toHaveLength(2);
  expect(history![1]).toMatchObject({
    from_status: 'received',
    to_status: 'processing',
    actor_type: 'system',
  });
  const processingAt = history![1].changed_at as string;
  expect(Date.now() - Date.parse(processingAt)).toBeLessThan(5 * 60_000);

  // API: the customer's tracking view carries the same history.
  const res = await fetch(`${API_URL}/api/orders/${orderId}/tracking`, {
    headers: { Authorization: `Bearer ${customer.accessToken}` },
  });
  expect(res.status).toBe(200);
  const tracking = await res.json();
  expect(tracking.history.map((h: { status: string }) => h.status)).toEqual([
    'received',
    'processing',
  ]);

  // UI.
  await page.goto(`/orders/${orderId}/tracking`);
  await expect(page.getByRole('heading', { name: /order #/i })).toBeVisible();

  const placedText = await formatLikePage(page, TWO_DAYS_AGO);
  const processingText = await formatLikePage(page, processingAt);
  expect(processingText).not.toBe(placedText);

  await expect(stage(page, 'Order Placed')).toContainText(placedText);
  await expect(stage(page, 'Processing')).toContainText(processingText);
  // The old behaviour filled every stage from created_at.
  await expect(stage(page, 'Processing')).not.toContainText(placedText);

  // Unreached stages: the step number and label only, no date.
  for (const label of ['Dispatched', 'Delivered']) {
    await expect(stage(page, label)).toHaveText(new RegExp(`^\\d${label}$`));
  }
});
