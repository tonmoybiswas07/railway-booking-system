import http, { expectedStatuses } from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, defaultHeaders, bookingTarget, guardStaging } from '../config.js';

export const options = {
  scenarios: {
    bookings: {
      executor: 'ramping-arrival-rate',
      exec: 'bookSeat',
      startRate: 2,
      timeUnit: '1s',
      preAllocatedVUs: 40,
      maxVUs: 150,
      stages: [
        { target: 5, duration: '2m' },
        { target: 20, duration: '10m' },
        { target: 5, duration: '2m' },
        { target: 0, duration: '1m' },
      ],
    },
    cancellations: {
      executor: 'ramping-arrival-rate',
      exec: 'cancelBooking',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: 10,
      maxVUs: 50,
      stages: [
        { target: 1, duration: '2m' },
        { target: 5, duration: '10m' },
        { target: 1, duration: '2m' },
        { target: 0, duration: '1m' },
      ],
      startTime: '30s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:create_booking}': ['p(95)<800'],
    'http_req_duration{endpoint:cancel_booking}': ['p(95)<800'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  guardStaging();
}

export function bookSeat() {
  const payload = JSON.stringify({
    // Template payload: align with actual booking API contract.
    scheduleId: bookingTarget.scheduleId,
    trainId: bookingTarget.trainId,
    // Use varying seat IDs in real runs to avoid intentional conflicts.
    seatId: `${bookingTarget.seatId}-${__VU}-${__ITER}`,
    passengerCount: 1,
    idempotencyKey: `book-${__VU}-${__ITER}`,
  });

  const res = http.post(`${BASE_URL}/api/bookings`, payload, {
    headers: { ...defaultHeaders, 'Idempotency-Key': `book-${__VU}-${__ITER}` },
    tags: { scenario: 'booking_cancel_mix', endpoint: 'create_booking' },
    responseCallback: expectedStatuses(201, 409),
  });

  check(res, {
    'booking created or conflict': (r) => r.status === 201 || r.status === 409,
    'booking no server error': (r) => r.status < 500,
  });
  sleep(0.3);
}

export function cancelBooking() {
  // Template: replace with a real seeded booking ID source (e.g., shared array from setup or pre-generated IDs).
  const bookingId = __ENV.CANCEL_BOOKING_ID || 'replace-booking-id';
  const payload = JSON.stringify({ reason: 'k6-load-test-staging' });

  const res = http.post(`${BASE_URL}/api/bookings/${bookingId}/cancel`, payload, {
    headers: defaultHeaders,
    tags: { scenario: 'booking_cancel_mix', endpoint: 'cancel_booking' },
    responseCallback: expectedStatuses(200, 202, 404, 409),
  });

  check(res, {
    'cancel returns expected status': (r) => [200, 202, 404, 409].includes(r.status),
    'cancel no server error': (r) => r.status < 500,
  });
  sleep(0.3);
}
