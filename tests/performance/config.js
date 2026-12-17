import { check } from 'k6';

// Staging-only configuration. Never point to production.
export const BASE_URL = __ENV.BASE_URL || 'https://staging.example.com';
export const AUTH_TOKEN = __ENV.AUTH_TOKEN || '';
export const ADMIN_TOKEN = __ENV.ADMIN_TOKEN || '';

export const defaultHeaders = {
  'Content-Type': 'application/json',
  ...(AUTH_TOKEN ? { Authorization: `Bearer ${AUTH_TOKEN}` } : {}),
};

export const adminHeaders = {
  'Content-Type': 'application/json',
  ...(ADMIN_TOKEN ? { Authorization: `Bearer ${ADMIN_TOKEN}` } : {}),
};

export const searchParams = {
  origin: __ENV.SEARCH_ORIGIN || 'NDLS',
  destination: __ENV.SEARCH_DEST || 'BCT',
  date: __ENV.SEARCH_DATE || '2026-12-20',
};

export const bookingTarget = {
  trainId: __ENV.TRAIN_ID || 'replace-train-id',
  scheduleId: __ENV.SCHEDULE_ID || 'replace-schedule-id',
  seatId: __ENV.SEAT_ID || 'replace-seat-id',
};

export function guardStaging() {
  const url = BASE_URL.toLowerCase();
  const blocked = ['production', 'prod.', 'api.railway-ticket-system.com'];
  for (const token of blocked) {
    if (url.includes(token)) {
      throw new Error(`Refusing to run: BASE_URL looks non-staging (${BASE_URL}).`);
    }
  }
}

export function checkJsonResponse(res, name, expectedStatus = 200) {
  return check(res, {
    [`${name} status ${expectedStatus}`]: (r) => r.status === expectedStatus,
    [`${name} response < 2s`]: (r) => r.timings.duration < 2000,
  });
}
