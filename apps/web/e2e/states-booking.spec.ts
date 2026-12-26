import { expect, test, type Page } from '@playwright/test';
import { readRxNumber } from '../lib/rx-number';
import { interactive } from './lib/interactive';
import { mockApi, type TestSession } from './lib/mock-api';
import { signUpSession, useSession } from './lib/signed-in';

/** Booking an eye test when a part of it fails, is slow, or loses its answer. */

const BRANCH = {
  id: 'b-1',
  slug: 'test-branch',
  name: 'Test Branch',
  address: '1 Test Road',
  town: 'Nairobi',
  phone: null,
  lat: null,
  lng: null,
  hours: { mon: ['09:00', '17:00'] },
  maps_url: null,
};
/** Far enough ahead that it is never in the past, near enough to be a real date. */
const DAY = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
const booking = (time: string) => ({
  id: `appt-${time}`,
  customer_id: 'c-1',
  branch_id: 'b-1',
  type: 'eye_test',
  scheduled_at: new Date(`${DAY}T${time}:00+03:00`).toISOString(),
  status: 'pending',
  notes: null,
  created_at: new Date().toISOString(),
});
const down = (status = 500) => ({
  status,
  body: { statusCode: status, message: 'Internal server error' },
});
const base = {
  'GET /branches': () => [BRANCH],
  'GET /appointments/slots': () => ({ slots: ['10:00', '11:00'], closedReason: null }),
};

let session: TestSession;
test.beforeAll(async () => {
  session = await signUpSession();
});

/** Goes through the wizard up to the last button. */
async function wizardToConfirm(page: Page) {
  await page.goto('/appointments?branch=b-1');
  await interactive(page.getByRole('button', { name: 'Continue to Your Details' }));
  await page.getByLabel('Preferred Date').fill(DAY);
  await page.getByLabel('Available Time').selectOption('10:00');
  await page.getByRole('button', { name: 'Continue to Your Details' }).click();
  await page.getByLabel('Contact Name').fill('States Tester');
  await page.getByLabel('Contact Phone').fill('0712345678');
}
const bookButton = (page: Page) =>
  page.getByRole('button', { name: /^(Book Appointment|Booking…)$/ });

test('the wizard says that branches could not be loaded, and loads them again', async ({
  page,
  baseURL,
}) => {
  let broken = true;
  await useSession(page, session, baseURL!);
  await mockApi(page, session, { ...base, 'GET /branches': () => (broken ? down() : [BRANCH]) });
  await page.goto('/appointments');
  await expect(page.getByText('We could not load our branches')).toBeVisible();
  await expect(page.getByText('No branches available')).toBeHidden();
  broken = false;
  await (await interactive(page.getByRole('button', { name: 'Try again' }))).click();
  await expect(page.getByTestId('booking-branch')).toHaveCount(1);
});

test('the wizard offers to read the times again', async ({ page, baseURL }) => {
  let broken = true;
  await useSession(page, session, baseURL!);
  await mockApi(page, session, {
    ...base,
    'GET /appointments/slots': () => (broken ? down() : { slots: ['10:00'] }),
  });
  await page.goto('/appointments?branch=b-1');
  await interactive(page.getByRole('button', { name: 'Continue to Your Details' }));
  await page.getByLabel('Preferred Date').fill(DAY);
  await expect(page.getByText('Could not load available times.')).toBeVisible();
  broken = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByLabel('Available Time').locator('option')).toHaveCount(2);
});

test('a booking whose answer was lost is found, not reported as failed', async ({
  page,
  baseURL,
}) => {
  let booked = false;
  await useSession(page, session, baseURL!);
  const calls = await mockApi(page, session, {
    ...base,
    'POST /appointments': () => {
      booked = true;
      return down(504);
    },
    'GET /appointments': () => (booked ? [booking('10:00')] : []),
  });
  await wizardToConfirm(page);
  await bookButton(page).click();
  await expect(page.getByText('Appointment Requested!')).toBeVisible();
  expect(calls.filter((c) => c === 'POST /appointments')).toHaveLength(1);
});

test('trying again after an unknown outcome looks before it books twice', async ({
  page,
  baseURL,
}) => {
  let listWorks = false;
  await useSession(page, session, baseURL!);
  const calls = await mockApi(page, session, {
    ...base,
    'POST /appointments': () => down(504),
    'GET /appointments': () => (listWorks ? [booking('10:00')] : down()),
  });
  await wizardToConfirm(page);
  await bookButton(page).click();
  await expect(page.getByText('we do not know yet if your appointment was booked')).toBeVisible();
  listWorks = true;
  await bookButton(page).click();
  await expect(page.getByText('Appointment Requested!')).toBeVisible();
  expect(calls.filter((c) => c === 'POST /appointments')).toHaveLength(1);
});

test('a booking that did not happen can be sent again', async ({ page, baseURL }) => {
  let broken = true;
  await useSession(page, session, baseURL!);
  await mockApi(page, session, {
    ...base,
    'POST /appointments': () => (broken ? down() : booking('10:00')),
    'GET /appointments': () => [],
  });
  await wizardToConfirm(page);
  await bookButton(page).click();
  await expect(page.getByText('Your appointment was not booked. Please try again.')).toBeVisible();
  broken = false;
  await bookButton(page).click();
  await expect(page.getByText('Appointment Requested!')).toBeVisible();
});

test('the booking button is busy while consent is being checked', async ({ page, baseURL }) => {
  await useSession(page, session, baseURL!);
  await mockApi(page, session, { ...base, 'POST /appointments': () => booking('10:00') });
  await page.route('**/api/consents/health-data', async (route) => {
    await new Promise((done) => setTimeout(done, 2000));
    await route.fallback();
  });
  await wizardToConfirm(page);
  await bookButton(page).click();
  await expect(bookButton(page)).toBeDisabled({ timeout: 1000 });
  await expect(bookButton(page)).toHaveText(/Booking…/);
  await expect(page.getByText('Appointment Requested!')).toBeVisible();
});

test.describe('the eye-care form', () => {
  async function fill(page: Page) {
    await interactive(page.getByRole('button', { name: 'Submit my eye record' }));
    await page.getByLabel('Full Name').fill('Guest Tester');
    await page.getByLabel('Phone number').fill('0712345678');
    await page.getByLabel('Branch').selectOption('b-1');
    await page.getByLabel('Preferred date').fill(DAY);
    await page.getByLabel('Preferred time').selectOption('10:00');
  }
  const submit = (page: Page) => page.getByRole('button', { name: 'Submit my eye record' });

  test('says that branches could not be loaded, and loads them again', async ({ page }) => {
    let broken = true;
    await mockApi(page, session, { ...base, 'GET /branches': () => (broken ? down() : [BRANCH]) });
    await page.goto('/eye-care');
    await expect(page.getByText('We could not load our branches.')).toBeVisible();
    broken = false;
    await (await interactive(page.getByRole('button', { name: 'Try again' }))).click();
    await page.getByLabel('Branch').selectOption('b-1');
  });

  test('keeps a guest’s answers while they sign in', async ({ page }) => {
    await mockApi(page, session, base);
    await page.goto('/eye-care');
    await fill(page);
    await page.getByLabel('Diabetes').check();
    await page.getByLabel('Right (OD) SPH').fill('-1.25');
    await submit(page).click();
    await page.waitForURL('**/login?**');
    await interactive(page.getByRole('button', { name: 'Sign In', exact: true }));
    await page.getByPlaceholder('Enter your email').fill(session.email);
    await page.getByPlaceholder('Enter your password').fill('irrelevant-mocked');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await page.waitForURL('**/eye-care**');
    await expect(page.getByLabel('Full Name')).toHaveValue('Guest Tester');
    await expect(page.getByLabel('Diabetes')).toBeChecked();
    await expect(page.getByLabel('Right (OD) SPH')).toHaveValue('-1.25');
    await expect(page.getByLabel('Preferred time')).toHaveValue('10:00');
    // Health answers do not stay behind in the browser.
    expect(await page.evaluate(() => JSON.stringify(window.sessionStorage))).not.toContain('Guest');
  });

  test('marks a prescription value it cannot read, and sends the ones it can', async ({
    page,
    baseURL,
  }) => {
    let record: Record<string, unknown> | undefined;
    await useSession(page, session, baseURL!);
    await mockApi(page, session, {
      ...base,
      'POST /appointments': () => booking('10:00'),
      'POST /eye-records': (req) => {
        record = req.postDataJSON();
        return { id: 'r-1' };
      },
    });
    await page.goto('/eye-care');
    await fill(page);
    const sph = page.getByLabel('Right (OD) SPH');
    await sph.fill('about 2');
    await submit(page).click();
    await expect(page.getByText('Please check Right (OD) SPH.')).toBeVisible();
    await expect(sph).toBeFocused();
    await sph.fill('-1,25');
    await page.getByLabel('Left (OS) SPH').fill('Plano');
    await submit(page).click();
    await expect(page.getByText('Your eye record is in')).toBeVisible();
    expect(record).toMatchObject({ appointmentId: 'appt-10:00', sphereOd: -1.25, sphereOs: 0 });
  });

  test('does not say that the record is in when only the visit was booked', async ({
    page,
    baseURL,
  }) => {
    await useSession(page, session, baseURL!);
    await mockApi(page, session, {
      ...base,
      'POST /appointments': () => booking('10:00'),
      'POST /eye-records': () => down(),
    });
    await page.goto('/eye-care');
    await fill(page);
    await submit(page).click();
    await expect(page.getByRole('heading', { name: 'Your eye test is booked' })).toBeVisible();
    await expect(page.getByText('Your eye record is in')).toBeHidden();
  });
});

test('neither booking form takes a phone number that is not one', async ({ page, baseURL }) => {
  await useSession(page, session, baseURL!);
  const calls = await mockApi(page, session, base);
  const hint = page.getByText(/^Enter a Kenyan mobile number/);
  await wizardToConfirm(page);
  await page.getByLabel('Contact Phone').fill('abc');
  await bookButton(page).click();
  await expect(hint).toBeVisible();

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/eye-care');
  const phone = await interactive(page.getByLabel('Phone number'));
  await phone.fill('+-- 000000');
  await page.getByRole('button', { name: 'Submit my eye record' }).click();
  await expect(hint).toBeVisible();
  expect(calls.filter((c) => c.startsWith('POST /appointments'))).toHaveLength(0);

  // On the narrowest phones the condition names wrap inside their box.
  const label = page.locator('label', { hasText: 'Currently wear contact lenses' });
  const box = (await label.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(320 - 24);
});

test('a move whose answer was lost is found, not reported as failed', async ({ page, baseURL }) => {
  let moved = false;
  await useSession(page, session, baseURL!);
  await mockApi(page, session, {
    ...base,
    'GET /appointments': () => [{ ...booking(moved ? '11:00' : '10:00'), id: 'appt-1' }],
    'PATCH /appointments/appt-1/reschedule': () => {
      moved = true;
      return down(504);
    },
  });
  await page.goto('/profile');
  await (await interactive(page.getByRole('button', { name: 'Reschedule' }).first())).click();
  const dialog = page.getByRole('dialog', { name: 'Reschedule appointment' });
  await dialog.getByLabel('New time').selectOption('11:00');
  await dialog.getByRole('button', { name: 'Move to 11:00 AM' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/11:00/).first()).toBeVisible();
});

test('prescription values are read the way opticians write them', () => {
  const read: [string, string, number | null | undefined][] = [
    ['sph', '-1.25', -1.25],
    ['sph', ' -1,25 ', -1.25],
    ['sph', '−1.25', -1.25],
    ['sph', '+0.50 DS', 0.5],
    ['sph', 'Plano', 0],
    ['cyl', '', undefined],
    ['cyl', 'Plano', null],
    ['sph', '1.2.5', null],
    ['sph', '-125', null],
    ['axis', '90°', 90],
    ['axis', '181', null],
    ['pd', '32.5mm', 32.5],
    ['pd', 'abc', null],
    ['sph', '-99', null],
    ['add', '-1', null],
    ['pd', '3', null],
  ];
  for (const [column, text, value] of read) {
    expect(readRxNumber(column, text), `${column} "${text}"`).toBe(value);
  }
});
