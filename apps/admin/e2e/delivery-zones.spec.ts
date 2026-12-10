import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { getTestDb, loadEnvLocal } from './lib/test-db';
import { expectNoErrorState, shot } from './lib/helpers';

/**
 * SPEC-12 F — delivery zones and pickup stations (CRUD at /settings/delivery),
 * and the order detail's "Delivery Method" line and "Status history" list.
 *
 * The zone uses a made-up county ("E2E Testland") so no real address is
 * priced by it while the test runs, and everything is deleted at the end:
 * the storefront must keep the flat fee, which only holds with zero active
 * zones. `afterAll` re-checks that and cleans up by name if a step failed.
 */
test.describe.serial('Admin Settings — Delivery zones', () => {
  const stamp = Date.now();
  const zoneName = `E2E Zone ${stamp}`;
  const stationName = `E2E Station ${stamp}`;
  const county = `E2E Testland ${stamp}`;
  const orderNumber = `E2E-W5-DLV-${stamp}`;
  const pickupOrderNumber = `E2E-W5-PICKUP-${stamp}`;
  const customerEmail = `admin-e2e-delivery-${stamp}@optex-test.local`;
  let customerId: string;
  let customerAuthId: string;

  test.beforeAll(async () => {
    loadEnvLocal();
    const anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false } },
    );
    const { data, error } = await anon.auth.signUp({
      email: customerEmail,
      password: 'TestPassword123!',
    });
    if (error) throw error;
    customerAuthId = data.user!.id;
    const { data: customer, error: cErr } = await getTestDb()
      .from('customers')
      .select('id')
      .eq('email', customerEmail)
      .single();
    if (cErr) throw cErr;
    customerId = customer!.id;
  });

  test.afterAll(async () => {
    const db = getTestDb();
    await db.from('orders').delete().in('order_number', [orderNumber, pickupOrderNumber]);
    await db.from('pickup_stations').delete().eq('name', stationName);
    await db.from('delivery_zones').delete().eq('name', zoneName);
    if (customerId) await db.from('customers').delete().eq('id', customerId);
    if (customerAuthId) await db.auth.admin.deleteUser(customerAuthId);

    // Shared-state guarantee: the storefront keeps the flat fee.
    const { count } = await db
      .from('delivery_zones')
      .select('id', { count: 'exact', head: true })
      .eq('active', true);
    expect(count).toBe(0);
  });

  async function openPage(page: Page) {
    await page.goto('/settings/delivery');
    await expect(page.getByRole('heading', { name: 'Delivery zones', exact: true })).toBeVisible();
    await expectNoErrorState(page);
  }

  test('creates and edits a zone, then a pickup station in it', async ({ page }) => {
    await openPage(page);

    // Zone — create.
    await page.getByRole('button', { name: 'Add zone' }).click();
    let dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Add zone' })).toBeVisible();
    await dialog.getByLabel('Name').fill(zoneName);
    await dialog.getByLabel('Counties (comma-separated)').fill(county);
    await dialog.getByLabel('Delivery fee (KES)').fill('350');
    await dialog.getByRole('button', { name: 'Save zone' }).click();
    await expect(page.getByText(`${zoneName} added`)).toBeVisible();

    const zoneRow = page.getByRole('row').filter({ hasText: zoneName });
    await expect(zoneRow).toBeVisible();
    await expect(zoneRow.getByText(county)).toBeVisible();
    // The whole fee cell ("Ksh 350"): the zone name is a timestamp, and any
    // digit run can turn up inside it.
    await expect(zoneRow.getByRole('cell', { name: /^\D*350$/ })).toBeVisible();
    await expect(zoneRow.getByText('Active', { exact: true })).toBeVisible();

    // Zone — edit (fee and same-day).
    await zoneRow.getByRole('button', { name: `Edit ${zoneName}` }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Edit zone' })).toBeVisible();
    await dialog.getByLabel('Delivery fee (KES)').fill('450');
    await dialog.getByLabel('Offer same-day delivery').click();
    await dialog.getByLabel('Same-day extra fee (KES)').fill('200');
    await dialog.getByLabel('Order before (Nairobi time)').fill('14:00');
    await dialog.getByRole('button', { name: 'Save zone' }).click();
    await expect(page.getByText(`${zoneName} saved`)).toBeVisible();
    await expect(zoneRow.getByRole('cell', { name: /^\D*450$/ })).toBeVisible();
    await expect(zoneRow.getByText(/before 14:00/)).toBeVisible();

    // Station — create in that zone.
    await page.getByRole('button', { name: 'Add station' }).click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Add pickup station' })).toBeVisible();
    await dialog.getByLabel('Zone').selectOption({ label: zoneName });
    await dialog.getByLabel('Name').fill(stationName);
    await dialog.getByLabel('Address').fill('E2E Plaza, Ground Floor');
    await dialog.getByRole('button', { name: 'Save station' }).click();
    await expect(page.getByText(`${stationName} added`)).toBeVisible();

    const stationRow = page.getByRole('row').filter({ hasText: stationName });
    await expect(stationRow.getByText('E2E Plaza, Ground Floor')).toBeVisible();
    await expect(stationRow.getByText('Wells Fargo')).toBeVisible();
    await expect(stationRow.getByText(zoneName)).toBeVisible();

    // Station — edit.
    await stationRow.getByRole('button', { name: `Edit ${stationName}` }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Address').fill('E2E Plaza, First Floor');
    await dialog.getByRole('button', { name: 'Save station' }).click();
    await expect(page.getByText(`${stationName} saved`)).toBeVisible();
    await expect(stationRow.getByText('E2E Plaza, First Floor')).toBeVisible();
    await shot(page, 'settings-delivery');
  });

  test('order detail shows the delivery method and the status history', async ({ page }) => {
    const db = getTestDb();
    const { data: station } = await db
      .from('pickup_stations')
      .select('id, zone_id')
      .eq('name', stationName)
      .single();

    const base = {
      customer_id: customerId,
      subtotal_kes: 10000,
      vat_kes: 1600,
      shipping_kes: 450,
      total_kes: 12050,
      status: 'received',
      payment_status: 'paid',
      payment_method: 'mpesa',
    };
    const { data: stationOrder, error } = await db
      .from('orders')
      .insert({
        ...base,
        order_number: orderNumber,
        shipping: { name: 'Admin E2E Tester', city: 'Nairobi', deliveryOption: 'station' },
        delivery_zone_id: station!.zone_id,
        pickup_station_id: station!.id,
      })
      .select('id')
      .single();
    if (error) throw error;
    const { error: pickupErr } = await db.from('orders').insert({
      ...base,
      order_number: pickupOrderNumber,
      shipping_kes: 0,
      total_kes: 11600,
      shipping: { name: 'Admin E2E Tester', city: 'Nairobi', deliveryOption: 'pickup' },
    });
    if (pickupErr) throw pickupErr;
    // A second status, so the history has a transition to show.
    const { error: statusErr } = await db
      .from('orders')
      .update({ status: 'processing' })
      .eq('id', stationOrder!.id);
    if (statusErr) throw statusErr;

    await page.goto('/orders');
    await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
    await page.getByPlaceholder('Search orders...').fill(orderNumber);
    await page.getByRole('row').filter({ hasText: orderNumber }).getByRole('button').click();
    await expect(
      page.getByRole('heading', { name: new RegExp(`order ${orderNumber}`, 'i') }),
    ).toBeVisible();

    await expect(page.getByTestId('order-delivery-method')).toHaveText(
      `Pickup station: ${stationName}, E2E Plaza, First Floor (Wells Fargo)`,
    );
    const history = page.getByTestId('order-status-history');
    await expect(history.getByText('Status history')).toBeVisible();
    const entries = history.getByRole('listitem');
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText('Received');
    await expect(entries.nth(1)).toContainText('Processing');
    await expect(entries.nth(1)).toContainText('(from Received)');
    await shot(page, 'orders-detail-delivery-history');
    await page.getByRole('button', { name: 'Close', exact: true }).first().click();

    // Branch pickup is labelled as such.
    await page.getByPlaceholder('Search orders...').fill(pickupOrderNumber);
    await page.getByRole('row').filter({ hasText: pickupOrderNumber }).getByRole('button').click();
    await expect(page.getByTestId('order-delivery-method')).toHaveText('Branch pickup');
  });

  test('deletes the station, then the zone, leaving no active zone', async ({ page }) => {
    // The station is referenced by the test order (on delete restrict).
    await getTestDb().from('orders').delete().in('order_number', [orderNumber, pickupOrderNumber]);

    await openPage(page);
    const stationRow = page.getByRole('row').filter({ hasText: stationName });
    page.once('dialog', (d) => void d.accept());
    await stationRow.getByRole('button', { name: `Delete ${stationName}` }).click();
    await expect(page.getByText(`${stationName} deleted`)).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: stationName })).toHaveCount(0);

    const zoneRow = page.getByRole('row').filter({ hasText: zoneName });
    page.once('dialog', (d) => void d.accept());
    await zoneRow.getByRole('button', { name: `Delete ${zoneName}` }).click();
    await expect(page.getByText(`${zoneName} deleted`)).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: zoneName })).toHaveCount(0);

    const { count } = await getTestDb()
      .from('delivery_zones')
      .select('id', { count: 'exact', head: true })
      .eq('active', true);
    expect(count).toBe(0);
  });
});
