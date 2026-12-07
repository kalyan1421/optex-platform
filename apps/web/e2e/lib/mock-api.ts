import { expect, type Page, type Route, type Request } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { getTestDb, loadEnvLocal } from './test-db';

/**
 * Helpers for the mocked-API specs (payments, account deletion, prescription
 * upload).
 *
 * These specs never touch the OPTEX API: every browser call to `/api/**` is
 * answered by `page.route`. Only Supabase Auth has to be running, because the
 * middleware validates the session cookie server-side and that cannot be
 * faked from the browser. The user is created directly with the service-role
 * client and signed in through the real /login page, with `/api/auth/login`
 * mocked to hand back the real Supabase tokens.
 *
 * Emails end in `@optex-test.local` so `global-teardown.ts` removes them.
 */

export type Json = Record<string, unknown> | unknown[] | null;
export type Handler = (req: Request, url: URL) => Json | { status: number; body: Json } | undefined;
export type Handlers = Record<string, Handler>;

export interface TestSession {
  email: string;
  userId: string;
  accessToken: string;
  refreshToken: string;
}

export async function createSignedInSession(): Promise<TestSession> {
  loadEnvLocal();
  const email = `mocked-e2e-${Date.now()}-${Math.floor(Math.random() * 10000)}@optex-test.local`;
  const password = 'TestPassword123!';
  const admin = getTestDb();
  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: 'Mocked E2E Tester' },
  });
  if (error || !created.user) throw error ?? new Error('createUser returned no user');

  const anon = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );
  const { data, error: signInError } = await anon.auth.signInWithPassword({ email, password });
  if (signInError || !data.session) throw signInError ?? new Error('no session');
  return {
    email,
    userId: created.user.id,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
  };
}

const EMPTY_CART = {
  cartId: 'cart-e2e',
  items: [],
  itemCount: 0,
  subtotalKes: 0,
  promo: null,
  discountKes: 0,
  vatKes: 0,
  totalKes: 0,
};

/**
 * Route every `/api/**` call. Keys are `"METHOD /path"` (path without the
 * `/api` prefix), e.g. `"GET /orders/o-1"`. Unmatched calls get harmless
 * defaults so pages render; anything else is a 404 the UI already tolerates.
 */
export async function mockApi(page: Page, session: TestSession, handlers: Handlers = {}) {
  const calls: string[] = [];
  await page.route('**/api/**', async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/api/, '');
    const key = `${req.method()} ${path}`;
    calls.push(key);

    const handler = handlers[key];
    let result = handler ? handler(req, url) : undefined;
    if (result === undefined) result = defaultResponse(req.method(), path, session);
    const { status, body } =
      result && typeof result === 'object' && 'status' in result && 'body' in result
        ? (result as { status: number; body: Json })
        : { status: 200, body: result as Json };
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return calls;
}

function defaultResponse(method: string, path: string, session: TestSession) {
  if (method === 'POST' && path === '/auth/login') {
    return {
      user: { id: session.userId, email: session.email },
      session: { accessToken: session.accessToken, refreshToken: session.refreshToken },
    };
  }
  if (method === 'GET' && path === '/payments/config')
    return { mode: 'mock', methods: ['cod', 'mpesa', 'pesapal'], promoCodes: false };
  if (method === 'GET' && path === '/cart') return EMPTY_CART;
  if (method === 'GET' && path === '/me') {
    return {
      id: session.userId,
      email: session.email,
      full_name: 'Mocked E2E Tester',
      phone: null,
    };
  }
  // R5 follow-ups: the mocked customer has already accepted the health-data
  // consent, so the consent dialog never interrupts unrelated specs.
  if (method === 'GET' && path === '/consents/health-data') {
    return {
      type: 'health_data',
      version: 'e2e',
      title: 'Your eye-health information',
      body: [],
      acceptLabel: 'I agree',
      accepted: true,
      acceptedAt: '2026-12-07T00:00:00.000Z',
    };
  }
  if (method === 'GET' && ['/appointments/consultation-types'].includes(path)) return [];
  if (method === 'GET' && path === '/orders')
    return { data: [], page: 1, pageSize: 20, total: 0, totalPages: 0 };
  if (
    method === 'GET' &&
    [
      '/wishlist',
      '/prescriptions',
      '/addresses',
      '/eye-records',
      '/appointments',
      '/notifications',
    ].includes(path)
  ) {
    return [];
  }
  return {
    status: 404,
    body: { statusCode: 404, code: 'NOT_MOCKED', message: `Not mocked: ${method} ${path}` },
  };
}

/** Sign in through the real login form; `/api/auth/login` is mocked by `mockApi`. */
export async function signIn(page: Page, redirect: string) {
  await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`);
  await page.getByPlaceholder('Enter your email').fill('mocked@optex-test.local');
  await page.getByPlaceholder('Enter your password').fill('irrelevant-mocked');
  await page.getByRole('button', { name: /^(sign in|log in|login)$/i }).click();
  await page.waitForURL((u) => u.pathname.startsWith(redirect.split('?')[0]), { timeout: 20_000 });
  await expect(page).not.toHaveURL(/\/login/);
}

/** A pending M-Pesa/Pesapal order as `GET /orders/:id` returns it. */
export function pendingOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-e2e-1',
    orderNumber: 'OPX-E2E-0001',
    status: 'pending_payment',
    paymentStatus: 'pending',
    paymentMethod: 'mpesa',
    totalKes: 5100,
    discountKes: 0,
    itemCount: 1,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    subtotalKes: 4137.93,
    vatKes: 662.07,
    shippingKes: 300,
    promoCode: null,
    shipping: {
      name: 'Mocked E2E Tester',
      phone: '0712345678',
      address: '1 Test Road',
      city: 'Nairobi',
      county: 'Nairobi',
    },
    notes: null,
    items: [
      {
        id: 'item-1',
        productId: 'p-1',
        quantity: 1,
        unitPriceKes: 4137.93,
        lineTotalKes: 4137.93,
        lensOption: null,
        product: {
          id: 'p-1',
          slug: 'classic-aviator',
          name: 'Classic Aviator',
          brand: 'Optex',
          image: null,
        },
      },
    ],
    ...overrides,
  };
}
