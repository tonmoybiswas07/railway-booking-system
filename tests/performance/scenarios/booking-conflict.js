import http, { expectedStatuses } from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import { BASE_URL, defaultHeaders, bookingTarget, guardStaging } from '../config.js';

const bookingSuccess = new Counter('booking_success');
const bookingConflict = new Counter('booking_conflict');
const bookingUnexpected = new Counter('booking_unexpected');

export const options = {
  scenarios: {
    same_seat_conflict: {
      executor: 'constant-vus',
      vus: 100, // adjust 50-200 based on staging capacity
      duration: '5m',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<1500'],
    // 409 conflicts are expected; 5xx/other failures are not.
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  guardStaging();
}

export default function () {
  const payload = JSON.stringify({
    // Template payload: align with actual booking API contract.
    scheduleId: bookingTarget.scheduleId,
    trainId: bookingTarget.trainId,
    seatId: bookingTarget.seatId, // intentionally same seat to force contention
    passengerCount: 1,
    idempotencyKey: `k6-${__VU}-${__ITER}-${Date.now()}`,
  });

  const res = http.post(`${BASE_URL}/api/bookings`, payload, {
    headers: { ...defaultHeaders, 'Idempotency-Key': `k6-${__VU}-${__ITER}` },
    tags: { scenario: 'booking_conflict', endpoint: 'create_booking' },
    responseCallback: expectedStatuses(201, 409),
  });

  const ok = check(res, {
    'booking response is 201 or 409': (r) => r.status === 201 || r.status === 409,
    'no server error': (r) => r.status < 500,
  });

  if (res.status === 201) bookingSuccess.add(1);
  else if (res.status === 409) bookingConflict.add(1);
  else bookingUnexpected.add(1);

  if (!ok) {
    // keep output minimal; details in k6 results
  }
  sleep(0.2);
}
