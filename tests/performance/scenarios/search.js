import http from 'k6/http';
import { sleep } from 'k6';
import { BASE_URL, searchParams, guardStaging, checkJsonResponse } from '../config.js';

export const options = {
  scenarios: {
    concurrent_search: {
      executor: 'ramping-arrival-rate',
      startRate: 10,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 300,
      stages: [
        { target: 10, duration: '2m' },  // warm-up
        { target: 50, duration: '5m' },  // normal
        { target: 100, duration: '10m' }, // peak
        { target: 0, duration: '2m' },   // cool-down
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500', 'p(99)<1200'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  guardStaging();
}

export default function () {
  const q = `?origin=${encodeURIComponent(searchParams.origin)}&destination=${encodeURIComponent(searchParams.destination)}&date=${encodeURIComponent(searchParams.date)}`;
  // Template endpoint: align with actual API route.
  const res = http.get(`${BASE_URL}/api/trains/search${q}`, {
    tags: { scenario: 'search', endpoint: 'train_search' },
  });
  checkJsonResponse(res, 'search', 200);
  sleep(0.2);
}
