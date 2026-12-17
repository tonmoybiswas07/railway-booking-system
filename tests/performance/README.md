# Performance Tests (k6) — Railway Ticket Booking System

**Status:** Templates only. Do not execute against production. Do not use real payment flows.

## Prerequisites
- k6 installed (`k6 version`)
- Staging environment only (Vercel staging + staging MongoDB Atlas replica set + staging Redis + staging worker)
- Payment provider sandbox/test mode (never live)
- Staging test data seeded

## Safety
- Never point `BASE_URL` to production.
- Never use production credentials or live payment secrets.
- Use sandbox webhook secrets only for signature generation in staging tests.
- Do not create real charges or destructive production data.

## Environment variables
Copy values into your shell (no secrets in files committed to git):

```bash
export BASE_URL="https://<staging-domain>"
export AUTH_TOKEN="<staging-test-user-jwt>"
export ADMIN_TOKEN="<staging-admin-jwt>"
export SEARCH_ORIGIN="NDLS"
export SEARCH_DEST="BCT"
export SEARCH_DATE="2026-12-20"
export TRAIN_ID="<staging-train-id>"
export SCHEDULE_ID="<staging-schedule-id>"
export SEAT_ID="<staging-seat-id>"
export PAYMENT_WEBHOOK_SECRET="<sandbox-webhook-secret>"
export PAYMENT_PROVIDER="sandbox"
```

## Scripts
- `scenarios/search.js` — concurrent train searches
- `scenarios/availability.js` — high-volume seat availability requests
- `scenarios/booking-conflict.js` — multiple users booking same seat (conflict/idempotency)
- `scenarios/booking-cancel.js` — concurrent booking and cancellation mix
- `scenarios/webhook-idempotency.js` — webhook retries/duplicate events (sandbox signatures)

## Example runs (staging only)
```bash
k6 run tests/performance/scenarios/search.js
k6 run tests/performance/scenarios/availability.js
k6 run tests/performance/scenarios/booking-conflict.js
k6 run tests/performance/scenarios/booking-cancel.js
k6 run tests/performance/scenarios/webhook-idempotency.js
```

## Notes
- Endpoints/payloads are **templates**. Align with the actual implemented API before running.
- After conflict/idempotency tests, run staging DB integrity checks (see `docs/performance-test-plan.md`).
- Capture k6 summary JSON for reporting: `k6 run --summary-export=tests/performance/results/search-summary.json tests/performance/scenarios/search.js` (create `results/` locally; do not commit secrets/data).