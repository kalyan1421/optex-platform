import http from 'k6/http';
import { check } from 'k6';
import { Rate, Trend } from 'k6/metrics';

/**
 * WEBHOOK FLOOD — the payment receivers are the only endpoints deliberately
 * exempt from rate limiting, which makes them the ones worth knowing the limits
 * of.
 *
 * `/api/webhooks/mpesa` and `/api/webhooks/pesapal` are `@Public()`. They were
 * once `@SkipThrottle()`; since audit B-04 they carry a per-caller ceiling of
 * `WEBHOOK_RATE_LIMIT` (default 600/min) — far above real provider volume, low
 * enough to bound a flood. And the Pesapal
 * IPN handler does something the M-Pesa one does not — it makes an OUTBOUND
 * call to Pesapal's GetTransactionStatus for every tracking id it receives.
 * That is request amplification: cheap to send, expensive to serve.
 *
 * The audit noted this and did not raise it, because the correct control is
 * provider IP allow-listing at the edge rather than a change in the handler.
 * This scenario is how you size that control — and how you verify the handlers
 * stay honest under load: they must always ACK, so the provider stops retrying,
 * and must never credit an order from an unverified body.
 *
 * Run against a THROWAWAY environment. Never against production, and never
 * against an environment with live Pesapal credentials — that would aim the
 * amplification at the provider.
 */

const BASE_URL = __ENV.BASE_URL || 'http://localhost:1111';
/** Must match the API's WEBHOOK_RATE_LIMIT (per caller per minute). */
const LIMIT_PER_MIN = Number(__ENV.WEBHOOK_RATE_LIMIT || 600);

const ackDuration = new Trend('webhook_ack_duration', true);
const throttled = new Rate('webhook_throttled');

/**
 * Two phases, both from ONE source address (k6 on one host = one bucket):
 *
 *   within_limit — 90% of the ceiling for a full minute. Models a busy provider.
 *                  Every callback must be ACKed (200, ResultCode 0); a single
 *                  429 here means the ceiling would drop real confirmations.
 *   flood        — 5x the ceiling for a minute, after the bucket has reset.
 *                  The excess must be refused with 429 (the limit holds), and
 *                  what IS accepted must still ACK fast.
 *
 * The flood uses separate tags so its thresholds apply to it alone.
 */
export const options = {
  scenarios: {
    within_limit: {
      executor: 'constant-arrival-rate',
      rate: Math.floor(LIMIT_PER_MIN * 0.9),
      timeUnit: '1m',
      duration: '1m',
      preAllocatedVUs: 10,
      maxVUs: 50,
      tags: { phase: 'within_limit' },
    },
    flood: {
      executor: 'constant-arrival-rate',
      rate: LIMIT_PER_MIN * 5,
      timeUnit: '1m',
      duration: '1m',
      // Start once the first phase's window has fully expired.
      startTime: '2m5s',
      preAllocatedVUs: 50,
      maxVUs: 200,
      tags: { phase: 'flood' },
    },
  },
  thresholds: {
    // The provider retries if we are slow, so ACKs stay fast even under flood.
    'webhook_ack_duration{phase:within_limit}': ['p(95)<500'],
    'webhook_ack_duration{phase:flood}': ['p(95)<500'],
    // Inside the ceiling: nothing throttled, nothing failed.
    'webhook_throttled{phase:within_limit}': ['rate==0'],
    'http_req_failed{phase:within_limit}': ['rate<0.01'],
    // Above it: at 5x, at least ~70% must be refused (ideal is 80%) — proof
    // the ceiling is enforced rather than silently lost.
    'webhook_throttled{phase:flood}': ['rate>0.7'],
  },
};

export default function () {
  // A callback for a CheckoutRequestID that was never issued. The handler must
  // recognise it as unknown, ack anyway, and credit nothing.
  const res = http.post(
    `${BASE_URL}/api/webhooks/mpesa`,
    JSON.stringify({
      Body: {
        stkCallback: {
          MerchantRequestID: `load-${__VU}-${__ITER}`,
          CheckoutRequestID: `ws_CO_LOADTEST${__VU}${__ITER}`,
          ResultCode: 0,
          ResultDesc: 'The service request is processed successfully.',
          CallbackMetadata: { Item: [{ Name: 'Amount', Value: 1 }] },
        },
      },
    }),
    {
      headers: { 'Content-Type': 'application/json' },
      // 429 is the EXPECTED answer to excess flood traffic, not a failure.
      responseCallback: http.expectedStatuses(200, 201, 429),
    },
  );

  const wasThrottled = res.status === 429;
  throttled.add(wasThrottled);
  if (wasThrottled) return;

  ackDuration.add(res.timings.duration);
  check(res, {
    // Daraja treats anything else as "resend", so this must hold under load.
    'always acknowledges': (r) => r.status === 200 || r.status === 201,
    'acks with ResultCode 0': (r) => String(r.body).includes('"ResultCode":0'),
  });
}
