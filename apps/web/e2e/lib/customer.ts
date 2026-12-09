import { expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { getTestDb, loadEnvLocal } from './test-db';

/**
 * Real-API customer fixtures for the SPEC-12 storefront specs.
 *
 * The customer is created with the service-role client (email confirmed) and
 * signed in through the real /login form, so every browser call reaches the
 * real API with a real token. Emails end in `@optex-test.local`, so
 * `global-teardown.ts` removes the user and its orders and appointments.
 */

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:1111';
export const PASSWORD = 'TestPassword123!';

export interface Customer {
  email: string;
  authUserId: string;
  accessToken: string;
  /** First word of the profile's full name; checkout prefills it. */
  firstName: string;
}

export async function createCustomer(label: string, firstName = 'Spec'): Promise<Customer> {
  loadEnvLocal();
  const email = `${label}-e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;
  const { data, error } = await getTestDb().auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: `${firstName} Tester` },
  });
  if (error || !data.user) throw error ?? new Error('createUser returned no user');
  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );
  const { data: s, error: e } = await anon.auth.signInWithPassword({ email, password: PASSWORD });
  if (e || !s.session) throw e ?? new Error('no session');
  return { email, authUserId: data.user.id, accessToken: s.session.access_token, firstName };
}

/** Sign in through the real /login form and wait for the redirect. */
export async function signInThroughUi(page: Page, c: Customer, redirect = '/profile') {
  await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`);
  await page.getByPlaceholder('Enter your email').fill(c.email);
  await page.getByPlaceholder('Enter your password').fill(PASSWORD);
  await page.getByRole('button', { name: /^(sign in|log in|login)$/i }).click();
  await page.waitForURL((u) => u.pathname.startsWith(redirect), { timeout: 20_000 });
  await expect(page).not.toHaveURL(/\/login/);
}

/** `YYYY-MM-DD` in Nairobi, `daysAhead` days from now. */
export function nairobiDate(daysAhead = 0): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(Date.now() + daysAhead * 86_400_000));
  const v = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${v.year}-${v.month}-${v.day}`;
}
