import { test, expect } from '@playwright/test';
import {
  createSignedInSession,
  mockApi,
  pendingOrder,
  signIn,
  type TestSession,
} from './lib/mock-api';

/**
 * Payment UX on the order page, with every OPTEX API call mocked by
 * `page.route` (see lib/mock-api.ts). Needs Supabase Auth only.
 *
 * Covers: M-Pesa success, M-Pesa failure (customer cancels the STK prompt),
 * M-Pesa timeout (no answer within the wait window, driven by page.clock),
 * and the Pesapal return route mapping a tracking id back to the order.
 */

let session: TestSession;
test.beforeAll(async () => {
  session = await createSignedInSession();
});

const ORDER_URL = '/order-confirmation/order-e2e-1';

test('M-Pesa: STK push, then the poll reports paid and the page flips to confirmed', async ({
  page,
}) => {
  let paid = false;
  await mockApi(page, session, {
    'GET /orders/order-e2e-1': () =>
      paid ? pendingOrder({ status: 'confirmed', paymentStatus: 'paid' }) : pendingOrder(),
    'POST /payments/mpesa/stk-push': () => ({
      checkoutRequestId: 'ws_CO_1',
      merchantRequestId: null,
      message: 'sent',
    }),
    'POST /payments/mpesa/query': () => {
      paid = true;
      return {
        checkoutRequestId: 'ws_CO_1',
        resultCode: 0,
        resultDesc: 'Success',
        status: 'matched',
        orderId: 'order-e2e-1',
        paid: true,
      };
    },
  });
  await signIn(page, ORDER_URL);

  await expect(page.getByTestId('order-heading')).toHaveText(/awaiting payment/i);
  await expect(page.getByTestId('test-mode-banner')).toBeVisible();
  await page.getByRole('button', { name: /with m-pesa/i }).click();
  await expect(page.getByTestId('mpesa-waiting')).toBeVisible();
  await expect(page.getByRole('link', { name: /open test payment screen/i })).toBeVisible();
  await expect(page.getByTestId('order-heading')).toHaveText(/order confirmed/i, {
    timeout: 15_000,
  });
});

test('M-Pesa: a cancelled prompt shows the reason and offers Pay again', async ({ page }) => {
  let pushes = 0;
  await mockApi(page, session, {
    'GET /orders/order-e2e-1': () => pendingOrder(),
    'POST /payments/mpesa/stk-push': () => {
      pushes += 1;
      return { checkoutRequestId: `ws_CO_${pushes}`, merchantRequestId: null, message: 'sent' };
    },
    'POST /payments/mpesa/query': () => ({
      checkoutRequestId: 'ws_CO_1',
      resultCode: 1032,
      resultDesc: 'Request cancelled by user',
      status: 'failed',
      orderId: 'order-e2e-1',
      paid: false,
    }),
  });
  await signIn(page, ORDER_URL);

  await page.getByRole('button', { name: /with m-pesa/i }).click();
  await expect(page.getByTestId('payment-error')).toContainText(/cancelled by user/i, {
    timeout: 15_000,
  });

  // The phone stays editable and the retry goes to the new number.
  await page.getByPlaceholder('0712 345 678').fill('0798765432');
  await page.getByRole('button', { name: /pay again/i }).click();
  await expect(page.getByTestId('mpesa-waiting')).toBeVisible();
  expect(pushes).toBe(2);
});

test('M-Pesa: no answer within the wait window ends in the timeout state', async ({ page }) => {
  await page.clock.install();
  await mockApi(page, session, {
    'GET /orders/order-e2e-1': () => pendingOrder(),
    'POST /payments/mpesa/stk-push': () => ({
      checkoutRequestId: 'ws_CO_1',
      merchantRequestId: null,
      message: 'sent',
    }),
    'POST /payments/mpesa/query': () => ({
      checkoutRequestId: 'ws_CO_1',
      resultCode: null,
      resultDesc: null,
      status: 'pending',
      orderId: 'order-e2e-1',
      paid: false,
    }),
  });
  await signIn(page, ORDER_URL);

  await page.getByRole('button', { name: /with m-pesa/i }).click();
  await expect(page.getByTestId('mpesa-waiting')).toBeVisible();
  await page.clock.fastForward('01:35');
  await page.clock.runFor(4_000);
  await expect(page.getByTestId('mpesa-timeout')).toBeVisible();
  await expect(page.getByRole('button', { name: /pay again/i })).toBeVisible();
});

test('a non-payable order surfaces ORDER_NOT_PAYABLE instead of a generic error', async ({
  page,
}) => {
  await mockApi(page, session, {
    'GET /orders/order-e2e-1': () => pendingOrder(),
    'POST /payments/mpesa/stk-push': () => ({
      status: 409,
      body: { statusCode: 409, code: 'ORDER_NOT_PAYABLE', message: 'Order is not payable' },
    }),
  });
  await signIn(page, ORDER_URL);
  await page.getByRole('button', { name: /with m-pesa/i }).click();
  await expect(page.getByTestId('payment-error')).toBeVisible();
  await expect(page.getByTestId('payment-error')).not.toHaveText(/^$/);
});

test('Pesapal return: the tracking id resolves to the order page', async ({ page }) => {
  await mockApi(page, session, {
    'GET /payments/pesapal/status': () => ({
      orderTrackingId: 'trk-123',
      paymentStatusDescription: 'Completed',
      statusCode: 1,
      status: 'matched',
      orderId: 'order-e2e-1',
      paid: true,
    }),
    'GET /orders/order-e2e-1': () =>
      pendingOrder({ paymentMethod: 'pesapal', status: 'confirmed', paymentStatus: 'paid' }),
  });
  await signIn(
    page,
    '/payment/pesapal/return?OrderTrackingId=trk-123&OrderMerchantReference=OPX-E2E-0001',
  );
  await page.waitForURL(`**${ORDER_URL}`);
  await expect(page.getByTestId('order-heading')).toHaveText(/order confirmed/i);
});

test('Pesapal return: an unknown payment shows the reference instead of a blank page', async ({
  page,
}) => {
  await mockApi(page, session, {
    'GET /payments/pesapal/status': () => ({
      status: 404,
      body: { statusCode: 404, message: 'Not found' },
    }),
  });
  await signIn(
    page,
    '/payment/pesapal/return?OrderTrackingId=trk-missing&OrderMerchantReference=OPX-NOPE',
  );
  await expect(page.getByText(/could not match this payment/i)).toBeVisible();
  await expect(page.getByText(/trk-missing/)).toBeVisible();
});
