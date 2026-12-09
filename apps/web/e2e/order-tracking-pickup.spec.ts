import { test, expect, type Page } from '@playwright/test';
import {
  createSignedInSession,
  mockApi,
  pendingOrder,
  signIn,
  type TestSession,
} from './lib/mock-api';

/**
 * Branch-pickup wording on the tracking timeline. The API words a pickup
 * order's last two stages "On its way" / "Collected" instead of "Dispatched" /
 * "Delivered" (`isBranchPickup()` in orders.service.ts, covered by the API's
 * orders.e2e-spec). The page shows the labels `GET /orders/:id/tracking`
 * returns rather than deciding pickup itself, so these specs mock that
 * response the way the API answers each kind of order and check what the
 * page renders. Every OPTEX API call is mocked (lib/mock-api.ts); only
 * Supabase Auth has to be running.
 */

let session: TestSession;
test.beforeAll(async () => {
  session = await createSignedInSession();
});

const ORDER_ID = 'order-e2e-1';
const TRACKING_URL = `/orders/${ORDER_ID}/tracking`;

const HOME_DELIVERY = {
  name: 'Mocked E2E Tester',
  phone: '0712345678',
  address: '1 Test Road',
  city: 'Nairobi',
  county: 'Nairobi',
};

const BRANCH_PICKUP = {
  name: 'Mocked E2E Tester',
  phone: '0712345678',
  address: 'Collect at Optex Moi Avenue',
  city: 'Nairobi',
  county: 'Nairobi',
  deliveryOption: 'pickup',
  pickupBranchId: 'branch-e2e-1',
  pickupBranchName: 'Moi Avenue',
};

/** A dispatched, paid order as `GET /orders/:id` returns it. */
function dispatchedOrder(shipping: Record<string, unknown>) {
  return pendingOrder({
    status: 'dispatched',
    paymentStatus: 'paid',
    expiresAt: null,
    shipping,
  });
}

/** `GET /orders/:id/tracking` for a dispatched order, with the API's labels. */
function tracking(labels: { dispatched: string; delivered: string }) {
  const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
  return {
    orderId: ORDER_ID,
    orderNumber: 'OPX-E2E-0001',
    status: 'dispatched',
    paymentStatus: 'paid',
    cancelled: false,
    stages: [
      { key: 'received', label: 'Received', completed: true, current: false, at: at(48) },
      { key: 'processing', label: 'Processing', completed: true, current: false, at: at(24) },
      {
        key: 'dispatched',
        label: labels.dispatched,
        completed: true,
        current: true,
        at: at(2),
      },
      { key: 'delivered', label: labels.delivered, completed: false, current: false, at: null },
    ],
    history: [
      { status: 'received', at: at(48) },
      { status: 'processing', at: at(24) },
      { status: 'dispatched', at: at(2) },
    ],
  };
}

/** Labels of the visible (desktop) timeline, in order. */
async function timelineLabels(page: Page): Promise<string[]> {
  const heading = page.getByRole('heading', { name: /order status/i });
  await expect(heading).toBeVisible();
  // The stage labels are the timeline's uppercase <span>s; dates are not uppercase.
  const timeline = heading.locator('xpath=ancestor::div[contains(@class,"rounded-[24px]")][1]');
  return timeline.locator('span.uppercase').filter({ visible: true }).allTextContents();
}

test('a branch-pickup order shows "On its way" and "Collected"', async ({ page }) => {
  await mockApi(page, session, {
    [`GET /orders/${ORDER_ID}`]: () => dispatchedOrder(BRANCH_PICKUP),
    [`GET /orders/${ORDER_ID}/tracking`]: () =>
      tracking({ dispatched: 'On its way', delivered: 'Collected' }),
  });
  await signIn(page, TRACKING_URL);

  expect(await timelineLabels(page)).toEqual([
    'Order Placed',
    'Order Confirmed',
    'Processing',
    'On its way',
    'Collected',
  ]);
  await expect(page.getByText('Dispatched', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Delivered', { exact: true })).toHaveCount(0);
});

test('a home-delivery order still shows "Dispatched" and "Delivered"', async ({ page }) => {
  await mockApi(page, session, {
    [`GET /orders/${ORDER_ID}`]: () => dispatchedOrder(HOME_DELIVERY),
    [`GET /orders/${ORDER_ID}/tracking`]: () =>
      tracking({ dispatched: 'Dispatched', delivered: 'Delivered' }),
  });
  await signIn(page, TRACKING_URL);

  expect(await timelineLabels(page)).toEqual([
    'Order Placed',
    'Order Confirmed',
    'Processing',
    'Dispatched',
    'Delivered',
  ]);
  await expect(page.getByText('On its way', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Collected', { exact: true })).toHaveCount(0);
});

test('without the tracking response the page keeps its default labels', async ({ page }) => {
  await mockApi(page, session, {
    [`GET /orders/${ORDER_ID}`]: () => dispatchedOrder(BRANCH_PICKUP),
    [`GET /orders/${ORDER_ID}/tracking`]: () => ({
      status: 503,
      body: { statusCode: 503, message: 'Service unavailable' },
    }),
  });
  await signIn(page, TRACKING_URL);

  expect(await timelineLabels(page)).toEqual([
    'Order Placed',
    'Order Confirmed',
    'Processing',
    'Dispatched',
    'Delivered',
  ]);
});
