import fs from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { getTestDb, loadEnvLocal } from './test-db';

/**
 * Shared helpers for the SPEC-12 (wave 5) admin specs.
 */

/**
 * Full-page screenshot of a page under test, for a human to eyeball later.
 * Only taken when `ADMIN_E2E_SHOTS_DIR` is set, so CI and ordinary runs write
 * nothing outside Playwright's own `test-results/`.
 */
export async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.ADMIN_E2E_SHOTS_DIR;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
}

/**
 * Clicks an export button and checks that it produced a `.csv` download with
 * a header row. Returns the header cells and the data lines.
 */
export async function expectCsvDownload(
  page: Page,
  button: Locator,
): Promise<{ filename: string; header: string[]; lines: string[] }> {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const filename = download.suggestedFilename();
  expect(filename).toMatch(/\.csv$/);
  const file = await download.path();
  // UTF-8 with BOM (SPEC-12 shared conventions) — strip it before parsing.
  const text = fs.readFileSync(file, 'utf-8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  expect(lines.length).toBeGreaterThan(0);
  const header = lines[0].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
  expect(header.length).toBeGreaterThan(1);
  for (const cell of header) expect(cell).not.toBe('');
  return { filename, header, lines };
}

/**
 * A throwaway staff account with a non-super role (no TOTP step-up needed).
 * Deleted by the caller's `afterAll` via {@link deleteStaffUser}, and in any
 * case by `global-teardown.ts` (every `@optex-test.local` user).
 */
export async function createStaffUser(
  role: string,
): Promise<{ id: string; email: string; password: string }> {
  loadEnvLocal();
  const password = 'TestPassword123!';
  const email = `admin-e2e-${role.replace(/_/g, '-')}-${Date.now()}@optex-test.local`;
  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );
  const { data, error } = await anon.auth.signUp({ email, password });
  if (error) throw error;
  const id = data.user!.id;
  const { error: roleError } = await getTestDb().auth.admin.updateUserById(id, {
    app_metadata: { role },
  });
  if (roleError) throw roleError;
  return { id, email, password };
}

export async function deleteStaffUser(id: string | undefined): Promise<void> {
  if (!id) return;
  const db = getTestDb();
  await db.from('customers').delete().eq('auth_user_id', id);
  await db.auth.admin.deleteUser(id);
}

/** Signs in through the real `/login` form (non-super roles only). */
export async function loginAs(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.getByPlaceholder('admin@gmail.com').fill(email);
  await page.getByPlaceholder('Enter password').fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 });
}

/** Asserts the page shows no inline load error and no access-denied state. */
export async function expectNoErrorState(page: Page): Promise<void> {
  await expect(page.getByText(/you don't have access to this page/i)).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: /could not|failed/i })).toHaveCount(0);
}
