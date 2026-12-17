import http, { expectedStatuses } from 'k6/http';
import { check, sleep } from 'k6';
import crypto from 'k6/crypto';
import { BASE_URL, guardStaging } from '../config.js';

const WEBHOOK_SECRET = __ENV.PAYMENT_WEBHOOK_SECRET || 'sandbox-webhook-secret-placeholder';
const PROVIDER = __ENV.PAYMENT_PROVIDER || 'sandbox';

export const options = {
  scenarios: {
    webhook_retries_duplicates: {
      executor: 'constant-arrival-rate',
      rate: 10,
      timeUnit: '1s',
      duration: '10m',
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<300', 'p(99)<800'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  guardStaging();
}

function signPayload(payload) {
  // TEMPLATE: replace with the actual provider signature scheme (Stripe/Razorpay/etc.).
  // This example uses HMAC-SHA256 hex for staging-only template purposes.
  return crypto.hmac('sha256', WEBHOOK_SECRET, payload, 'hex');
}

export default function () {
  const eventId = `evt_k6_shared_${Math.floor(__ITER / 3)}`; // intentional duplicates/retries
  const body = JSON.stringify({
    // Template payload: align with actual provider webhook schema.
    id: eventId,
    type: 'payment.captured',
    provider: PROVIDER,
    createdAt: new Date().toISOString(),
    data: {
      bookingId: __ENV.BOOKING_ID || 'replace-booking-id',
      paymentId: __ENV.PAYMENT_ID || 'replace-payment-id',
      amount: 1000,
      currency: 'INR',
      status: 'captured',
    },
  });

  const signature = signPayload(body);
  const headers = {
    'Content-Type': 'application/json',
    // TEMPLATE header names: align with actual provider.
    'X-Webhook-Signature': signature,
    'X-Webhook-Id': eventId,
  };

  const res = http.post(`${BASE_URL}/api/payments/webhook`, body, {
    headers,
    tags: { scenario: 'webhook_idempotency', endpoint: 'payment_webhook' },
    responseCallback: expectedStatuses(200, 202, 204, 409),
  });

  check(res, {
    'webhook accepted/idempotent': (r) => [200, 202, 204, 409].includes(r.status),
    'webhook no server error': (r) => r.status < 500,
  });

  // Occasionally send invalid signature (staging only) to confirm rejection.
  if (__ITER % 50 === 0) {
    const badRes = http.post(`${BASE_URL}/api/payments/webhook`, body, {
      headers: { ...headers, 'X-Webhook-Signature': 'invalid-signature' },
      tags: { scenario: 'webhook_idempotency', endpoint: 'payment_webhook_invalid_sig' },
      responseCallback: expectedStatuses(400, 401, 403),
    });
    check(badRes, {
      'invalid signature rejected': (r) => [400, 401, 403].includes(r.status),
      'invalid signature not server error': (r) => r.status < 500,
    });
  }

  sleep(0.1);
}
