import { test, expect, type Page } from '@playwright/test';
import { getTestDb } from './lib/test-db';
import { openPurchasableProduct } from './lib/catalogue';
import { API_URL, createCustomer, signInThroughUi } from './lib/customer';

/**
 * SPEC-12 F: pickup stations and delivery zones at checkout (migrations
 * 0106–0107), against the real API.
 *
 * One active zone (a county name no address can have) and one station in it
 * are seeded with the service-role client and always removed afterwards, so
 * the database ends with no zones and every other spec keeps the flat fee.
 * No order is placed with the station: `orders.pickup_station_id` is ON
 * DELETE RESTRICT, so an order would pin the station and the zone.
 *
 * Another suite may add zones of its own while this runs, so the home-delivery
 * case picks a county that no active zone lists at that moment, and reads the
 * flat fee and free-delivery threshold from the API rather than assuming them.
 */

const db = () => getTestDb();
const stamp = Date.now();
const ZONE_COUNTY = `E2E County ${stamp}`;
const ZONE_NAME = `E2E Zone ${stamp}`;
const STATION_NAME = `E2E Station ${stamp}`;
const STATION_FEE = 450;

let zoneId: string | undefined;
let stationId: string | undefined;

test.beforeAll(async () => {
  const { data: zone, error } = await db()
    .from('delivery_zones')
    .insert({
      name: ZONE_NAME,
      counties: [ZONE_COUNTY],
      fee_kes: STATION_FEE,
      free_from_kes: null,
      active: true,
    })
    .select('id')
    .single();
  if (error) throw error;
  zoneId = zone.id as string;

  const { data: station, error: stationError } = await db()
    .from('pickup_stations')
    .insert({
      zone_id: zoneId,
      name: STATION_NAME,
      address: '1 E2E Street, Test Town',
      provider: 'Wells Fargo',
      active: true,
    })
    .select('id')
    .single();
  if (stationError) throw stationError;
  stationId = station.id as string;
});

test.afterAll(async () => {
  // A stray order from a failed run would block the deletes (ON DELETE
  // RESTRICT); detach it first. This spec never places one on purpose.
  if (stationId) {
    await db()
      .from('orders')
      .update({ pickup_station_id: null })
      .eq('pickup_station_id', stationId);
    const { error } = await db().from('pickup_stations').delete().eq('id', stationId);
    if (error) throw error;
  }
  if (zoneId) {
    await db().from('orders').update({ delivery_zone_id: null }).eq('delivery_zone_id', zoneId);
    const { error } = await db().from('delivery_zones').delete().eq('id', zoneId);
    if (error) throw error;
  }
});

/**
 * The amount on the summary's Delivery line, as the page prints it. A span, so
 * the footer's "Delivery" link (an anchor) is not matched.
 */
function summaryShipping(page: Page) {
  return page
    .locator('span')
    .filter({ hasText: /^Delivery$/ })
    .locator('xpath=following-sibling::span');
}

function kesText(amount: number): RegExp {
  return new RegExp(`^KES ${amount.toLocaleString('en-US')}(\\.00)?$`);
}

test('a pickup station charges its zone fee; home delivery outside every zone keeps the flat fee', async ({
  page,
}) => {
  const customer = await createCustomer('delivery-zones', 'Zone');
  await signInThroughUi(page, customer);
  await openPurchasableProduct(page);
  await page
    .getByRole('button', { name: /add to cart/i })
    .first()
    .click();
  await page.waitForURL('**/cart');

  // What the API offers right now: our station, the flat-fee rule, and any
  // zones another suite may have added.
  const options = await (await fetch(`${API_URL}/api/delivery/options`)).json();
  expect(options.stations.map((s: { id: string }) => s.id)).toContain(stationId);
  const zoned = new Set<string>(
    options.zones.flatMap((z: { counties: string[] }) =>
      z.counties.map((c) =>
        c
          .trim()
          .toLowerCase()
          .replace(/ county$/, ''),
      ),
    ),
  );
  const county = ['Nairobi', 'Mombasa', 'Kisumu', 'Nakuru', 'Kiambu', 'Machakos'].find(
    (c) => !zoned.has(c.toLowerCase()),
  );
  expect(county, 'some county is outside every active zone').toBeTruthy();

  await page.goto('/checkout');
  await expect(page.getByPlaceholder('Jane')).toHaveValue(customer.firstName);

  // ── Pickup station ──
  const stationRadio = page.getByRole('radio', { name: /collect at a pickup station/i });
  await expect(stationRadio).toBeVisible();
  await stationRadio.check();
  const stationSelect = page.locator('#pickup-station');
  await expect(stationSelect).toBeVisible();
  await stationSelect.selectOption(stationId!);
  await expect(summaryShipping(page)).toHaveText(kesText(STATION_FEE));
  await expect(page.getByText(new RegExp(`· ${ZONE_NAME}\\.`))).toBeVisible();

  // ── Back to home delivery, county outside every zone ──
  await page.getByRole('radio', { name: /deliver to me/i }).check();
  await page.locator('#checkout-county').selectOption(county!);

  const subtotalText = await page
    .getByText('Subtotal', { exact: true })
    .locator('xpath=following-sibling::span')
    .textContent();
  const subtotal = Number(subtotalText!.replace(/[^0-9.]/g, ''));
  expect(subtotal).toBeGreaterThan(0);
  const free = options.freeOverKes !== null && subtotal >= options.freeOverKes;
  await expect(summaryShipping(page)).toHaveText(free ? 'FREE' : kesText(options.flatFeeKes));
  // The station's fee is not what home delivery charges.
  if (!free) expect(options.flatFeeKes).not.toBe(STATION_FEE);
});
