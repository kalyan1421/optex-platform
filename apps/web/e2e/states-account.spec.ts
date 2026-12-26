import { expect, test, type Page } from '@playwright/test';
import { interactive } from './lib/interactive';
import { mockApi, type Handler, type TestSession } from './lib/mock-api';
import { signUpSession, useSession } from './lib/signed-in';

/** The account pages when a part of them cannot be loaded, and the actions on them. */

let session: TestSession;
test.beforeAll(async () => {
  session = await signUpSession();
});
test.beforeEach(async ({ page, baseURL }) => {
  await useSession(page, session, baseURL!);
});

const down = () => ({ status: 500, body: { statusCode: 500, message: 'Internal server error' } });
const visit = (hours: number, over = {}) => ({
  id: 'appt-1',
  customer_id: 'c-1',
  branch_id: 'b-1',
  type: 'eye_test',
  scheduled_at: new Date(Date.now() + hours * 3_600_000).toISOString(),
  status: 'pending',
  notes: null,
  created_at: new Date().toISOString(),
  ...over,
});
const order = (n: number) => ({
  id: `o-${n}`,
  orderNumber: `OPX-${n}`,
  status: 'delivered',
  paymentStatus: 'paid',
  paymentMethod: 'cod',
  totalKes: 1000,
  createdAt: new Date().toISOString(),
  image: null,
});
const address = {
  id: 'a-1',
  label: 'Home',
  name: 'Jane Mwangi',
  phone: '0712345678',
  address: '1 Test Road',
  city: 'Nairobi',
  county: 'Nairobi',
  postal: null,
  is_default: false,
};
const retry = (page: Page) => page.getByRole('button', { name: 'Try again' });

test('the profile never calls a failed section empty', async ({ page }) => {
  let broken = true;
  const failing =
    (then: Handler): Handler =>
    (req, url) =>
      broken ? down() : then(req, url);
  await mockApi(page, session, {
    'GET /orders': failing(() => ({ data: [], page: 1, pageSize: 20, total: 0, totalPages: 0 })),
    'GET /prescriptions': failing(() => []),
    'GET /eye-records': failing(() => []),
    'GET /appointments': failing(() => []),
  });
  await page.goto('/profile');
  for (const what of ['orders', 'prescription', 'eye-care records', 'appointments']) {
    await expect(page.getByText(`We could not load your ${what}`)).toBeVisible();
  }
  for (const wrong of [
    /^0 /,
    'No prescription on file yet',
    /haven’t submitted/,
    'No orders yet',
  ]) {
    await expect(page.getByText(wrong)).toHaveCount(0);
  }
  await expect(retry(page)).toHaveCount(4);
  broken = false;
  await interactive(retry(page).first());
  for (let left = 4; left > 0; left -= 1) {
    await retry(page).first().click();
    await expect(retry(page)).toHaveCount(left - 1);
  }
  await expect(page.getByText('No orders yet')).toBeVisible();
  await expect(page.getByText('No prescription on file yet')).toBeVisible();
});

test('the profile counts every order and shows the older ones', async ({ page }) => {
  await mockApi(page, session, {
    'GET /orders': (_, url) => {
      const n = Number(url.searchParams.get('page') ?? 1);
      const rows =
        n === 1 ? Array.from({ length: 20 }, (_, i) => order(i + 1)) : [order(20), order(21)];
      return { data: rows, page: n, pageSize: 20, total: 21, totalPages: 2 };
    },
  });
  await page.goto('/profile');
  await expect(page.getByText('21 placed')).toBeVisible();
  await (await interactive(page.getByRole('button', { name: 'Show more orders' }))).click();
  await expect(page.getByTestId('order-thumbnail')).toHaveCount(21);
  await expect(page.getByRole('button', { name: 'Show more orders' })).toBeHidden();
});

test('an unpaid order in the history can be paid; an expired or paid one cannot', async ({
  page,
}) => {
  const unpaid = (n: number, minutes: number) => ({
    ...order(n),
    status: 'pending_payment',
    paymentStatus: 'pending',
    paymentMethod: 'mpesa',
    expiresAt: new Date(Date.now() + minutes * 60_000).toISOString(),
  });
  await mockApi(page, session, {
    'GET /orders': () => ({
      data: [unpaid(1, 30), unpaid(2, -5), order(3)],
      page: 1,
      pageSize: 20,
      total: 3,
      totalPages: 1,
    }),
  });
  await page.goto('/profile');
  await expect(page.getByTestId('order-thumbnail')).toHaveCount(3);
  const pay = page.getByRole('link', { name: 'Pay now' });
  await expect(pay).toHaveCount(1);
  await expect(pay).toHaveAttribute('href', '/order-confirmation/o-1');
});

test('cancelling an appointment asks first, and a lost answer is looked up', async ({ page }) => {
  let status = 'pending';
  const calls = await mockApi(page, session, {
    'GET /appointments': () => [visit(48, { status })],
    'PATCH /appointments/appt-1/cancel': () => {
      status = 'cancelled';
      return down();
    },
    'POST /appointments/appt-1/cancel': () => {
      status = 'cancelled';
      return down();
    },
  });
  const cancels = () => calls.filter((c) => c.endsWith('/appt-1/cancel')).length;
  await page.goto('/profile');
  const cancel = await interactive(page.getByRole('button', { name: 'Cancel', exact: true }));

  page.once('dialog', (d) => void d.dismiss());
  await cancel.click();
  expect(cancels()).toBe(0);

  let question = '';
  page.once('dialog', (d) => {
    question = d.message();
    void d.accept();
  });
  await cancel.click();
  await expect(page.getByText('No upcoming appointments')).toBeVisible();
  expect(question).toMatch(/^Cancel your Eye Test on .+\? This cannot be undone\.$/i);
  expect(cancels()).toBe(1);
  await expect(page.getByText('Your appointment was not cancelled')).toBeHidden();
});

test('the prescription file opens in a tab that was opened by the tap', async ({ page }) => {
  await mockApi(page, session, {
    'GET /prescriptions': () => [
      { id: 'rx-1', status: 'processed', created_at: new Date().toISOString(), file_url: 'x.pdf' },
    ],
    'GET /prescriptions/rx-1/download': () => ({ url: 'http://localhost:9/file.pdf' }),
  });
  // Safari's rule, which Chromium does not have: no new tab once the tap is over.
  await page.addInitScript(() => {
    let tapped = false;
    document.addEventListener(
      'click',
      () => {
        tapped = true;
        setTimeout(() => (tapped = false), 0);
      },
      true,
    );
    const open = window.open.bind(window);
    window.open = (...args) => (tapped ? open(...args) : null);
  });
  await page.goto('/profile');
  const popup = page.waitForEvent('popup');
  await (await interactive(page.getByRole('button', { name: 'Download original' }))).click();
  await popup;
  expect(new URL(page.url()).pathname).toBe('/profile');
});

test('your details: a failed load is not an empty form', async ({ page }) => {
  let broken = true;
  await mockApi(page, session, {
    'GET /me': () =>
      broken
        ? down()
        : { id: 'c-1', email: session.email, full_name: 'Jane', phone: '254712345678' },
    'PATCH /me': (req) => ({ id: 'c-1', email: session.email, phone: null, ...req.postDataJSON() }),
  });
  await page.goto('/profile');
  await expect(page.getByText('We could not load your details')).toBeVisible();
  broken = false;
  await (await interactive(retry(page).first())).click();
  const phone = page.getByLabel('Phone (M-Pesa)');
  await expect(phone).toHaveValue('0712345678');

  // Clearing the number clears it, and the heading follows the saved name.
  const saved = page.waitForRequest((r) => r.method() === 'PATCH');
  await phone.fill('');
  await page.getByLabel('Full name').fill('Jane Wanjiru');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  expect((await saved).postDataJSON()).toEqual({ full_name: 'Jane Wanjiru', phone: null });
  await expect(page.getByRole('heading', { level: 1, name: 'Jane Wanjiru' })).toBeVisible();
});

test('addresses: a failed list is not an empty one, and keeps what was on screen', async ({
  page,
}) => {
  let broken = true;
  await mockApi(page, session, {
    'GET /addresses': () => (broken ? down() : [address]),
    'PATCH /addresses/a-1/default': () => ({ ...address, is_default: true }),
    'POST /addresses/a-1/default': () => ({ ...address, is_default: true }),
  });
  await page.goto('/profile/addresses');
  await expect(page.getByText('We could not load your addresses')).toBeVisible();
  await expect(page.getByText('No saved addresses yet')).toBeHidden();
  broken = false;
  await (await interactive(retry(page))).click();
  // Town and county are both Nairobi: said once.
  await expect(page.getByText('1 Test Road, Nairobi', { exact: true })).toBeVisible();

  broken = true;
  await page.getByRole('button', { name: 'Set default' }).click();
  await expect(page.getByText('We could not refresh this list')).toBeVisible();
  await expect(page.getByText('1 Test Road, Nairobi', { exact: true })).toBeVisible();
});

test('addresses: a phone number that checkout would refuse is not saved', async ({ page }) => {
  const calls = await mockApi(page, session, { 'GET /addresses': () => [address] });
  await page.goto('/profile/addresses?edit=a-1');
  const save = await interactive(page.getByRole('button', { name: 'Save Changes' }));
  await page.getByLabel('Phone Number').fill('abcdefghij');
  await save.click();
  await expect(page.getByText(/^Enter a Kenyan mobile number/)).toBeVisible();
  expect(calls.filter((c) => c.startsWith('PATCH'))).toHaveLength(0);
  await expect(page.getByLabel('Address Line')).toHaveValue('1 Test Road');
});

for (const [path, list, what] of [
  ['/profile/prescriptions', 'GET /prescriptions/issued', 'your prescriptions'],
  ['/profile/prescriptions/p-1', 'GET /prescriptions/issued/p-1', 'this prescription'],
]) {
  test(`${path} can be tried again`, async ({ page }) => {
    let asked = 0;
    await mockApi(page, session, {});
    await page.route(
      (url) => /^\/api\/.*prescriptions/.test(url.pathname),
      (route) => {
        asked += 1;
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: '{"message":"x"}',
        });
      },
    );
    await page.goto(path);
    await expect(page.getByText(`We could not load ${what}`), list).toBeVisible();
    const before = asked;
    await (await interactive(retry(page))).click();
    await expect.poll(() => asked).toBeGreaterThan(before);
    await expect(retry(page)).toBeVisible();
  });
}

test.describe('notifications', () => {
  const item = (id: string, category: string) => ({
    id,
    category,
    title: `Title ${id}`,
    body: 'x',
    link: null,
    readAt: null,
    createdAt: new Date().toISOString(),
  });
  const pageOf = (...data: unknown[]) => ({
    data,
    page: 1,
    pageSize: 20,
    total: data.length,
    totalPages: 1,
  });

  test('a failed tab does not show the other tab’s items', async ({ page }) => {
    let broken = true;
    await mockApi(page, session, {
      'GET /notifications': (_, url) => {
        if (url.searchParams.get('category') !== 'offer') return pageOf(item('order-1', 'order'));
        return broken ? down() : pageOf(item('offer-1', 'offer'));
      },
    });
    await page.goto('/notifications');
    await expect(page.getByText('Title order-1')).toBeVisible();
    await (await interactive(page.getByRole('button', { name: 'Offers' }))).click();
    await expect(page.getByText('We could not load your notifications')).toBeVisible();
    await expect(page.getByText('Title order-1')).toBeHidden();
    broken = false;
    await retry(page).click();
    await expect(page.getByText('Title offer-1')).toBeVisible();
  });

  test('a late answer of the first tab does not land in the second', async ({ page }) => {
    await mockApi(page, session, {
      'GET /notifications': () => pageOf(item('offer-1', 'offer')),
    });
    let slow = true;
    await page.route(
      (url) => url.pathname === '/api/notifications' && !url.searchParams.has('category'),
      async (route) => {
        if (slow) await new Promise((done) => setTimeout(done, 3000));
        await route.fulfill({ json: pageOf(item('order-1', 'order')) }).catch(() => {});
      },
    );
    await page.goto('/notifications');
    await (await interactive(page.getByRole('button', { name: 'Offers' }))).click();
    await expect(page.getByText('Title offer-1')).toBeVisible();
    await page.waitForTimeout(3500);
    slow = false;
    await expect(page.getByText('Title offer-1')).toBeVisible();
    await expect(page.getByText('Title order-1')).toBeHidden();
  });

  test('says when they could not be marked as read', async ({ page }) => {
    await mockApi(page, session, { 'GET /notifications': () => pageOf(item('order-1', 'order')) });
    await page.route('**/api/notifications/read-all', (route) => route.fulfill({ status: 500 }));
    await page.goto('/notifications');
    await (await interactive(page.getByRole('button', { name: 'Mark all as read' }))).click();
    await expect(page.getByText('They were not marked as read. Please try again.')).toBeVisible();
  });
});
