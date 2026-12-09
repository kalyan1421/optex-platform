import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { getTestDb, loadEnvLocal } from './lib/test-db';
import {
  createStaffUser,
  deleteStaffUser,
  expectCsvDownload,
  expectNoErrorState,
  loginAs,
  shot,
} from './lib/helpers';

/**
 * SPEC-12 C — branch P&L, branch costs (CRUD) and clinic utilisation, plus
 * the `finance.costs` gate: a role without it sees neither finance page in
 * the sidebar and is blocked on a direct visit.
 */
test.describe('Admin Reports — Branch P&L', () => {
  test('loads with its table and exports a CSV', async ({ page }) => {
    await page.goto('/reports/pnl');
    await expect(page.getByRole('heading', { name: 'Branch P&L', exact: true })).toBeVisible();
    await expect(page.getByText('Profit and loss by branch')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: /operating profit/i })).toBeVisible();
    await expectNoErrorState(page);

    const { header } = await expectCsvDownload(
      page,
      page.getByRole('button', { name: 'Export CSV', exact: true }),
    );
    expect(header.join(',').toLowerCase()).toContain('branch');
    await shot(page, 'reports-pnl');
  });
});

test.describe('Admin Reports — Branch costs', () => {
  const category = `E2E Fit-out ${Date.now()}`;

  test.afterAll(async () => {
    await getTestDb().from('branch_costs').delete().eq('category', category);
  });

  test('adds, edits and deletes a cost', async ({ page }) => {
    await page.goto('/reports/branch-costs');
    await expect(page.getByRole('heading', { name: 'Branch costs', exact: true })).toBeVisible();
    await expectNoErrorState(page);

    // Validation runs before any request.
    await page.getByRole('button', { name: 'Add cost' }).click();
    await expect(page.getByText('Pick a branch.')).toBeVisible();

    // Create: capex for an active branch.
    await page.getByLabel('Branch', { exact: true }).selectOption({ label: 'Highridge' });
    await page.getByLabel('Type').selectOption('capex');
    await page.getByLabel('Category').fill(category);
    await page.getByLabel(/^Amount/).fill('125000');
    await page.getByRole('button', { name: 'Add cost' }).click();
    await expect(page.getByText('Cost added')).toBeVisible();

    const row = page.getByRole('row').filter({ hasText: category });
    await expect(row).toBeVisible();
    await expect(row.getByText('Highridge')).toBeVisible();
    await expect(row.getByText('Capex')).toBeVisible();
    await expect(row.getByText(/125,000/)).toBeVisible();
    await shot(page, 'reports-branch-costs');

    // Edit: becomes a monthly running cost with a new amount.
    await row.getByRole('button', { name: `Edit ${category} cost` }).click();
    await expect(page.getByText('Edit cost', { exact: true })).toBeVisible();
    await page.getByLabel('Type').selectOption('opex');
    await page.getByLabel('Repeats monthly').check();
    await page.getByLabel(/^Amount/).fill('40000');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Cost updated')).toBeVisible();
    await expect(row.getByText('Opex, monthly')).toBeVisible();
    await expect(row.getByText(/40,000/)).toBeVisible();

    // Persisted, not just in React state.
    await page.reload();
    const reloaded = page.getByRole('row').filter({ hasText: category });
    await expect(reloaded.getByText(/40,000/)).toBeVisible();

    // Delete (native confirm).
    page.once('dialog', (d) => void d.accept());
    await reloaded.getByRole('button', { name: `Delete ${category} cost` }).click();
    await expect(page.getByText('Cost deleted')).toBeVisible();
    await expect(page.getByRole('row').filter({ hasText: category })).toHaveCount(0);

    const { data } = await getTestDb().from('branch_costs').select('id').eq('category', category);
    expect(data ?? []).toHaveLength(0);
  });
});

test.describe('Admin Reports — Clinic utilisation', () => {
  test('loads and exports a CSV', async ({ page }) => {
    await page.goto('/reports/clinic-utilisation');
    await expect(
      page.getByRole('heading', { name: 'Clinic Utilisation', exact: true }),
    ).toBeVisible();
    await expectNoErrorState(page);

    const { header } = await expectCsvDownload(
      page,
      page.getByRole('button', { name: 'Export CSV', exact: true }),
    );
    expect(header.join(',').toLowerCase()).toMatch(/utilisation|booked/);
    await shot(page, 'reports-clinic-utilisation');
  });
});

test.describe('finance.costs gate — Marketing role', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  let user: { id: string; email: string; password: string } | undefined;

  test.beforeAll(async () => {
    // Marketing holds content/newsletter/notifications but not finance.costs
    // (migrations 0100, 0104) — and no TOTP step-up, unlike super_admin.
    user = await createStaffUser('marketing');
  });

  test.afterAll(async () => {
    await deleteStaffUser(user?.id);
  });

  test('does not see Branch P&L or Branch Costs, and a direct visit is blocked', async ({
    page,
  }) => {
    await loginAs(page, user!.email, user!.password);

    // Its own permitted pages are in the sidebar…
    const nav = page.getByRole('navigation');
    await expect(nav.getByRole('link', { name: 'Message Templates' })).toBeVisible();
    // …the finance ones are not.
    await expect(nav.getByRole('link', { name: 'Branch P&L' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Branch Costs' })).toHaveCount(0);

    for (const path of ['/reports/pnl', '/reports/branch-costs']) {
      await page.goto(path);
      await expect(
        page.getByRole('heading', { name: /you don't have access to this page/i }),
      ).toBeVisible();
      await expect(page.getByText(/"finance\.costs" permission/)).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Branch P&L', exact: true })).toHaveCount(0);
    }
    await shot(page, 'reports-pnl-marketing-blocked');

    // The API refuses too — the gate is not only cosmetic.
    loadEnvLocal();
    const anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false } },
    );
    const { data: session, error } = await anon.auth.signInWithPassword({
      email: user!.email,
      password: user!.password,
    });
    if (error) throw error;
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:1111';
    const res = await fetch(`${apiUrl}/api/admin/reports/branches/pnl`, {
      headers: { Authorization: `Bearer ${session.session!.access_token}` },
    });
    expect(res.status).toBe(403);
  });
});
