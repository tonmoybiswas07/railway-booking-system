import http from 'k6/http';
import { sleep } from 'k6';
import { BASE_URL, searchParams, guardStaging, checkJsonResponse } from '../config.js';

export const options = {
  scenarios: {
    seat_availability_reads: {
      executor: 'ramping-arrival-rate',
      startRate: 30,
      timeUnit: '1s',
      preAllocatedVUs: 80,
      maxVUs: 500,
      stages: [
        { target: 30, duration: '2m' },
        { target: 150, duration: '10m' }, // peak
        { target: 300, duration: '2m' },  // burst
        { target: 50, duration: '2m' },
        { target: 0, duration: '1m' },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<400', 'p(99)<1000'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  guardStaging();
}

export default function () {
  const q = `?origin=${encodeURIComponent(searchParams.origin)}&destination=${encodeURIComponent(searchParams.destination)}&date=${encodeURIComponent(searchParams.date)}`;
  // Template endpoint: align with actual API route.
  const res = http.get(`${BASE_URL}/api/trains/availability${q}`, {
    tags: { scenario: 'availability', endpoint: 'seat_availability' },
  });
  checkJsonResponse(res, 'availability', 200);
  sleep(0.1);
}
