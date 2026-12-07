import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { getTestDb, loadEnvLocal } from './lib/test-db';

/**
 * Payments page as the Accountant role (payments.read + payments.reconcile,
 * NO orders.read — migration 0025).
 *
 * The page used to load its COD tab from the orders list inside one
 * `Promise.all`, so the Accountant's 403 on `/admin/orders` failed the whole
 * page and they saw nothing but an error — on the one page their role exists
 * for. Now each section loads on its own, and the COD tab is only shown to a
 * role that can read orders.
 *
 * Accountant is not super_admin, so there is no TOTP step-up: the session is
 * created here by signing in through the real `/login` form.
 */
test.describe('Admin Payments — Accountant role', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  const password = 'TestPassword123!';
  const email = `admin-e2e-accountant-${Date.now()}@optex-test.local`;
  const ref = `E2E-ACCT-MPESA-${Date.now()}`;
  let userId: string;

  test.beforeAll(async () => {
    loadEnvLocal();
    const anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false } },
    );
    const { data, error } = await anon.auth.signUp({ email, password });
    if (error) throw error;
    userId = data.user!.id;

    const db = getTestDb();
    const { error: roleError } = await db.auth.admin.updateUserById(userId, {
      app_metadata: { role: 'accountant' },
    });
    if (roleError) throw roleError;

    const { error: txError } = await db
      .from('mpesa_transactions')
      .insert({ mpesa_ref: ref, amount_kes: 4200, customer_phone: '0712345678' });
    if (txError) throw txError;
  });

  test.afterAll(async () => {
    const db = getTestDb();
    await db.from('mpesa_transactions').delete().eq('mpesa_ref', ref);
    if (userId) {
      await db.from('customers').delete().eq('auth_user_id', userId);
      await db.auth.admin.deleteUser(userId);
    }
  });

  test('loads the payment ledger without the COD tab, and offers reconcile actions', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByPlaceholder('admin@gmail.com').fill(email);
    await page.getByPlaceholder('Enter password').fill(password);
    await page.getByRole('button', { name: /sign in/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 });

    await page.goto('/payments');
    await expect(page.getByRole('heading', { name: /payments & reconciliation/i })).toBeVisible();

    // No orders.read → no COD tab, and no page-level failure.
    await expect(page.getByRole('tab', { name: /cod tracking/i })).toHaveCount(0);
    await expect(page.getByText(/failed to load|forbidden/i)).toHaveCount(0);

    await page.getByRole('tab', { name: /m-pesa log/i }).click();
    const row = page.getByRole('row').filter({ hasText: ref });
    await expect(row).toBeVisible();
    // payments.reconcile → the unmatched row offers Reconcile.
    await expect(row.getByRole('button', { name: /reconcile/i })).toBeVisible();

    await expect(page.getByRole('button', { name: /export csv/i })).toBeVisible();
  });
});
