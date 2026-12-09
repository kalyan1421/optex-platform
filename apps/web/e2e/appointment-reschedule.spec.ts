import { test, expect, type Page } from '@playwright/test';
import { getTestDb } from './lib/test-db';
import { API_URL, createCustomer, nairobiDate, signInThroughUi } from './lib/customer';

/**
 * SPEC-12 D: "Reschedule" on an upcoming appointment in the profile, against
 * the real API (`PATCH /appointments/:id/reschedule`).
 *
 * The booking itself is made through the real `POST /appointments` with the
 * customer's token (the booking wizard has its own spec). The day is found the
 * way the app finds it: ask `GET /appointments/slots` for successive Nairobi
 * days until one has at least two free times, which skips closed days,
 * public-holiday closures (branch_closures) and fully booked days without
 * hardcoding any of them. Starting two days out keeps the slot clear of "too
 * soon" rules whatever the time of day.
 */

const db = () => getTestDb();

interface Slots {
  slots: string[];
  closedReason: string | null;
}

async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}/api${path}`, init);
  const body = await res.json().catch(() => null);
  if (!res.ok)
    throw new Error(`${init.method ?? 'GET'} ${path} → ${res.status} ${JSON.stringify(body)}`);
  return body as T;
}

/** The profile's own time format, evaluated in the browser. */
function formatApptTime(page: Page, iso: string): Promise<string> {
  return page.evaluate(
    (value) =>
      new Date(value).toLocaleTimeString('en-KE', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Africa/Nairobi',
      }),
    iso,
  );
}

/** Nairobi `YYYY-MM-DD HH:MM` of a timestamp. */
function nairobiDateTime(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const v = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${v.year}-${v.month}-${v.day} ${v.hour}:${v.minute}`;
}

test('a customer reschedules an upcoming appointment from the profile', async ({ page }) => {
  const customer = await createCustomer('reschedule', 'Resched');
  const auth = {
    Authorization: `Bearer ${customer.accessToken}`,
    'Content-Type': 'application/json',
  };

  const branches = await apiJson<{ id: string; is_active: boolean }[]>('/branches');
  const branchId = branches.find((b) => b.is_active)?.id;
  expect(branchId, 'an active branch').toBeTruthy();
  const types = await apiJson<{ id: string; active: boolean }[]>(
    '/appointments/consultation-types',
  );
  const consultationTypeId = types.find((t) => t.active)?.id;

  // First day, from two days out, with at least two free times.
  let date = '';
  let free: string[] = [];
  for (let ahead = 2; ahead <= 21 && free.length < 2; ahead++) {
    date = nairobiDate(ahead);
    const q = new URLSearchParams({ branchId: branchId!, date });
    if (consultationTypeId) q.set('consultationTypeId', consultationTypeId);
    free = (await apiJson<Slots>(`/appointments/slots?${q}`)).slots;
  }
  expect(free.length, 'a day with two free slots in the next three weeks').toBeGreaterThanOrEqual(
    2,
  );
  const originalTime = free[0];

  const booked = await apiJson<{ id: string; scheduled_at: string }>('/appointments', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      branchId,
      date,
      time: originalTime,
      ...(consultationTypeId ? { consultationTypeId } : {}),
      notes: 'e2e reschedule',
    }),
  });
  expect(nairobiDateTime(booked.scheduled_at)).toBe(`${date} ${originalTime}`);

  await signInThroughUi(page, customer, '/profile');
  const originalLabel = await formatApptTime(page, booked.scheduled_at);
  const card = page.locator('li', { has: page.getByRole('button', { name: /^reschedule$/i }) });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(originalLabel);

  // ── Reschedule dialog ──
  await card.getByRole('button', { name: /^reschedule$/i }).click();
  const dialog = page.getByRole('dialog', { name: /reschedule appointment/i });
  await expect(dialog).toBeVisible();
  // Opens on the appointment's own date.
  await expect(dialog.getByLabel('New date')).toHaveValue(date);

  const timeSelect = dialog.getByLabel('New time');
  await expect(timeSelect).toBeEnabled();
  const offered = await timeSelect
    .locator('option')
    .evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
  const newTime = [...offered].reverse().find((t) => t !== originalTime);
  expect(newTime, 'another free time on the same day').toBeTruthy();
  await timeSelect.selectOption(newTime!);

  await dialog.getByRole('button', { name: /^move to /i }).click();
  await expect(dialog).toBeHidden();

  // ── Result: UI and database ──
  const { data: row, error } = await db()
    .from('appointments')
    .select('scheduled_at, status')
    .eq('id', booked.id)
    .single();
  if (error) throw error;
  expect(row.scheduled_at).not.toBe(booked.scheduled_at);
  expect(nairobiDateTime(row.scheduled_at)).toBe(`${date} ${newTime}`);

  const newLabel = await formatApptTime(page, row.scheduled_at);
  expect(newLabel).not.toBe(originalLabel);
  await expect(card).toContainText(newLabel);
  await expect(card).not.toContainText(originalLabel);

  // And it is what the server now says, not just local state.
  await page.reload();
  await expect(card).toContainText(newLabel);
});
