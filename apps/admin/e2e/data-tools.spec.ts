import { test, expect } from '@playwright/test';
import { getTestDb } from './lib/test-db';
import { expectCsvDownload, expectNoErrorState, shot } from './lib/helpers';

/**
 * SPEC-12 B — admin data tools: CSV export buttons on four list pages, the
 * product CSV import dialog (template, dry run, commit), and the dashboard's
 * custom date range.
 */

const EXPORT_PAGES = [
  { path: '/customers', heading: 'Customers', stem: 'optex-customers', shotName: 'customers' },
  {
    path: '/appointments',
    heading: 'Appointments',
    stem: 'optex-appointments',
    shotName: 'appointments',
  },
  { path: '/analytics', heading: 'Analytics', stem: 'optex-analytics', shotName: 'analytics' },
  { path: '/audit-log', heading: 'Audit Log', stem: 'optex-audit-log', shotName: 'audit-log' },
] as const;

test.describe('Admin CSV exports', () => {
  for (const p of EXPORT_PAGES) {
    test(`${p.heading}: Export CSV downloads a .csv with a header row`, async ({ page }) => {
      await page.goto(p.path);
      await expect(page.getByRole('heading', { name: p.heading, exact: true })).toBeVisible();
      await expectNoErrorState(page);

      const button = page.getByRole('button', { name: 'Export CSV', exact: true });
      await expect(button).toBeEnabled();
      const { filename } = await expectCsvDownload(page, button);
      expect(filename.startsWith(p.stem)).toBe(true);
      await shot(page, p.shotName);
    });
  }
});

test.describe('Admin Products — CSV import', () => {
  const stamp = Date.now();
  const goodSkus = [`E2E-IMP-${stamp}-A`, `E2E-IMP-${stamp}-B`];
  const badSkus = [`E2E-IMP-${stamp}-X`, `E2E-IMP-${stamp}-Y`];
  let categorySlug: string;
  let categoryId: string;

  test.beforeAll(async () => {
    const db = getTestDb();
    categorySlug = `e2e-import-${stamp}`;
    const { data, error } = await db
      .from('categories')
      .insert({ slug: categorySlug, name: `E2E Import Category ${stamp}` })
      .select('id')
      .single();
    if (error) throw error;
    categoryId = data!.id;
  });

  test.afterAll(async () => {
    const db = getTestDb();
    await db
      .from('products')
      .delete()
      .in('sku', [...goodSkus, ...badSkus]);
    if (categoryId) await db.from('categories').delete().eq('id', categoryId);
  });

  async function openDialog(page: import('@playwright/test').Page) {
    await page.goto('/products');
    await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /import csv/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: /import products from csv/i })).toBeVisible();
    return dialog;
  }

  function csvFile(name: string, rows: string[]) {
    return { name, mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n') + '\n', 'utf-8') };
  }

  test('the template download is a .csv with the import columns', async ({ page }) => {
    const dialog = await openDialog(page);
    const { header } = await expectCsvDownload(
      page,
      dialog.getByRole('button', { name: 'Template', exact: true }),
    );
    for (const column of ['sku', 'name', 'category', 'price_kes', 'active']) {
      expect(header).toContain(column);
    }
  });

  test('a bad CSV: the dry run lists per-row errors and Commit stays disabled', async ({
    page,
  }) => {
    const dialog = await openDialog(page);
    const commit = dialog.getByRole('button', { name: /^commit/i });
    await expect(commit).toBeDisabled();

    await dialog.getByLabel('CSV file').setInputFiles(
      csvFile('bad.csv', [
        'sku,name,category,gender,price_kes,active',
        // Line 2: no price for a new product.
        `${badSkus[0]},E2E Bad Frame One,${categorySlug},unisex,,false`,
        // Line 3: unknown category and an invalid gender.
        `${badSkus[1]},E2E Bad Frame Two,no-such-category-${stamp},robot,1500,false`,
      ]),
    );
    await dialog.getByRole('button', { name: 'Dry run', exact: true }).click();

    const report = dialog.getByTestId('import-report');
    await expect(report.getByText('Rows with errors (2)')).toBeVisible();
    await expect(report.getByText(`Line 2 (${badSkus[0]}):`)).toBeVisible();
    await expect(report.getByText(/price_kes is required/i)).toBeVisible();
    await expect(report.getByText(`Line 3 (${badSkus[1]}):`)).toBeVisible();
    await expect(report.getByText(/does not exist/i)).toBeVisible();
    await expect(report.getByText(/gender must be one of/i)).toBeVisible();
    await expect(commit).toBeDisabled();
    await shot(page, 'products-import-dry-run-errors');

    // A dry run writes nothing.
    const { data } = await getTestDb().from('products').select('id').in('sku', badSkus);
    expect(data ?? []).toHaveLength(0);
  });

  test('a good 2-row CSV dry-runs clean, then commits both products', async ({ page }) => {
    const dialog = await openDialog(page);
    await dialog
      .getByLabel('CSV file')
      .setInputFiles(
        csvFile('good.csv', [
          'sku,name,category,gender,shape,material,colour,price_kes,active',
          `${goodSkus[0]},E2E Import Frame A ${stamp},${categorySlug},unisex,round,acetate,black,2500,false`,
          `${goodSkus[1]},E2E Import Frame B ${stamp},${categorySlug},women,cat-eye,metal,gold,3200,false`,
        ]),
      );
    await dialog.getByRole('button', { name: 'Dry run', exact: true }).click();

    await expect(dialog.getByText(/no errors\. ready to commit/i)).toBeVisible();
    const commit = dialog.getByRole('button', { name: 'Commit 2 rows' });
    await expect(commit).toBeEnabled();
    await shot(page, 'products-import');
    await commit.click();

    await expect(page.getByText(/imported: 2 created, 0 updated/i)).toBeVisible();
    await expect(page.getByRole('dialog')).not.toBeVisible();

    const { data } = await getTestDb()
      .from('products')
      .select('sku, price_kes, is_active, category_id')
      .in('sku', goodSkus)
      .order('sku');
    expect(data).toHaveLength(2);
    expect(data!.map((r) => Number(r.price_kes))).toEqual([2500, 3200]);
    expect(data!.every((r) => r.is_active === false && r.category_id === categoryId)).toBe(true);
  });
});

test.describe('Admin Dashboard — custom date range', () => {
  test('Custom shows from/to inputs and reloads the metrics for that range', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await expectNoErrorState(page);

    const range = page.getByRole('group', { name: 'Date range' });
    await range.getByRole('button', { name: 'Custom' }).click();
    await expect(range.getByRole('button', { name: 'Custom' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const from = page.getByLabel('From date');
    const to = page.getByLabel('To date');
    await expect(from).toBeVisible();
    await expect(to).toBeVisible();

    const responsePromise = page.waitForResponse(
      (r) =>
        r.url().includes('/admin/dashboard') &&
        r.url().includes('from=2026-11-01') &&
        r.url().includes('to=2026-11-30'),
    );
    await to.fill('2026-11-30');
    await from.fill('2026-11-01');
    const response = await responsePromise;
    expect(response.status()).toBe(200);
    await expect(page.getByText(/pick a start date on or before the end date/i)).toHaveCount(0);
    await expectNoErrorState(page);
    await shot(page, 'dashboard-custom-range');

    // An inverted range is caught client-side, with no request.
    await from.fill('2026-12-05');
    await to.fill('2026-12-01');
    await expect(page.getByText(/pick a start date on or before the end date/i)).toBeVisible();
  });
});
