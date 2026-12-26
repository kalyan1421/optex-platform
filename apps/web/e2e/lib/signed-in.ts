import type { Page } from '@playwright/test';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import type { TestSession } from './mock-api';
import { loadEnvLocal } from './test-db';

/**
 * A throwaway customer made with the public sign-up call, so these specs run
 * without the service-role key. The email is one `global-teardown.ts` removes.
 */
export async function signUpSession(): Promise<TestSession> {
  loadEnvLocal();
  const email = `states-e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;
  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );
  const { data, error } = await anon.auth.signUp({
    email,
    password: 'TestPassword123!',
    options: { data: { full_name: 'States Tester' } },
  });
  if (error || !data.session || !data.user) throw error ?? new Error('sign-up gave no session');
  return {
    email,
    userId: data.user.id,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
  };
}

/** The cookies the site keeps [session] in. Their name comes from [supabaseUrl]. */
export async function sessionCookies(
  session: TestSession,
  supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!,
) {
  const cookies: { name: string; value: string }[] = [];
  const supabase = createServerClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => [], setAll: (list) => void cookies.push(...list) },
    // `setSession` asks who the token belongs to; nothing else needs the network.
    global: {
      fetch: async () =>
        Response.json({ id: session.userId, email: session.email, aud: 'authenticated' }),
    },
  });
  const { error } = await supabase.auth.setSession({
    access_token: session.accessToken,
    refresh_token: session.refreshToken,
  });
  if (error) throw error;
  if (cookies.length === 0) throw new Error('the session was not written to a cookie');
  return cookies.map(({ name, value }) => ({ name, value }));
}

/** Puts [session] in the browser as the site itself stores it, without the login page. */
export async function useSession(page: Page, session: TestSession, baseURL: string) {
  const cookies = await sessionCookies(session);
  await page.context().addCookies(cookies.map((cookie) => ({ ...cookie, url: baseURL })));
}
