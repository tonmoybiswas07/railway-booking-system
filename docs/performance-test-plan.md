# Performance & Load Test Plan — Railway Ticket Booking System

## Status
- **Document type:** Performance/QA test plan (proposal)
- **Date:** 2026-12-17
- **Execution status:** Not executed (no implementation/staging environment in workspace)
- **Approval:** Awaiting approval

## 1) Review summary (existing architecture and test setup)

### Architecture reviewed
- `docs/08-system-architecture.md`: Next.js frontend + Express.js API on Vercel Serverless Functions; MongoDB Atlas (replica set, transactions required for booking-critical flows); managed Redis-compatible infrastructure; persistent workers on a separate always-on platform (not Vercel Functions).
- `docs/14-deployment-guide.md` / `docs/deployment.md`: preview/prod isolation, env vars, health checks, logging/monitoring, CI/CD, backup/rollback guidance.
- `docs/security-performance-audit.md`: identifies unimplemented critical controls (auth/RBAC, validation/rate limiting, booking concurrency/idempotency, webhook signature/idempotency, query safety/indexes).

### Test setup reviewed
- Workspace contains **no application code** and **no test setup** (no `package.json`, no k6 scripts, no CI test workflows, no staging URLs).
- This plan creates k6 test templates under `tests/performance/` for future execution once a staging environment exists.

## 2) Goals
- Validate system behavior under realistic railway booking traffic before production.
- Measure latency, throughput, and error rates for critical user journeys.
- Confirm **no duplicate seat allocation** under concurrency.
- Verify payment webhook retries/duplicate events are idempotent (staging only).
- Identify bottlenecks (API, DB, Redis, serverless limits, worker backlog).
- Produce go/no-go evidence against measurable acceptance criteria.

## 3) Non-negotiable safety rules
- **Use staging infrastructure only.** Never run load tests against production.
- **Never use production payment flows or real charges.** Use payment-provider sandbox/test mode and signed test webhooks only.
- **No destructive test data in production.** Staging data must be isolated and resettable.
- No secrets in scripts or git. Use environment variables for base URL, tokens, and webhook secrets.
- Do not run until MVP booking/payment/auth controls are implemented (see audit blockers).

## 4) Tooling
- **Primary load tool:** k6 (OSS) for HTTP API scenarios.
- **Metrics/observability:** k6 output (JSON/summary) + staging APM/logs (Sentry/log sink) + MongoDB Atlas metrics + Redis metrics + worker metrics.
- **Optional:** k6 Cloud/Grafana for visualization (only if approved); local k6 is sufficient initially.
- **Data verification:** MongoDB read-only verification queries/scripts (staging) after conflict tests; application audit logs.

## 5) Environment & infrastructure requirements

### Required staging environment
- Vercel Preview/Staging deployment of Next.js + Express serverless API (same architecture as prod).
- MongoDB Atlas **staging replica set** (transaction-capable), isolated from production.
- Managed Redis staging instance/namespace, isolated from production.
- Separate staging worker platform (always-on), same worker code/config model.
- Payment provider sandbox/test mode with test webhook signing secret.
- Observability enabled: structured logs, Sentry (staging), Atlas metrics/alerts, worker logs.

### Test data requirements
- Seeded dataset (resettable):
  - 10,000 test users (or token generation strategy)
  - 500 routes / 2,000 scheduled trains
  - 100,000+ seat inventory records across dates/coaches
  - Known “hot” train/date/coach for contention tests
- Test accounts by role: customer, admin/support.
- Idempotent test-data seed/cleanup scripts.

### Load generator requirements
- k6 runner machine(s) outside Vercel (developer machine/CI runner/dedicated VM) with stable network.
- For 500+ VU tests: dedicated runner (8+ vCPU, 16GB RAM) or distributed k6 runners.
- Network egress allowed to staging domain only.
- Time-synced clock for latency correlation.

### Access requirements (no secrets in repo)
- Staging base URL.
- Staging test-user credentials/token minting mechanism.
- Staging webhook signing secret (for local signature generation in test runner only).
- Read-only staging MongoDB access for post-test integrity checks.

## 6) Realistic traffic model (assumptions)

No production analytics/PRD traffic data exists in the workspace. The following are **initial realistic planning assumptions** for an Indian railway-style booking system; calibrate before execution.

| Scenario | Normal | Peak (Tatkal-like/opening window) | Stress / soak |
|---|---:|---:|---:|
| Train searches | 20 req/s | 100 req/s | 200 req/s burst |
| Seat availability reads | 30 req/s | 150 req/s | 300 req/s burst |
| Booking attempts | 2 req/s | 20 req/s | 40 req/s burst |
| Cancellations | 0.5 req/s | 5 req/s | 10 req/s |
| Payment webhooks (incl. retries/duplicates) | 1 req/s | 10 req/s | 30 req/s burst |

Mix profile (peak): 60% search, 25% availability, 10% booking, 3% cancel, 2% webhook/status.

## 7) Test scenarios

### Scenario A — Concurrent train searches
- **Goal:** Validate search latency/throughput and DB index effectiveness.
- **Method:** k6 constant-arrival or ramping-arrival on search endpoint with randomized origin/destination/date.
- **Traffic:** ramp 10 -> 50 -> 100 req/s; 10-min steady peak; optional 200 req/s burst (2 min).
- **Checks:** 200 responses, result schema valid, pagination works, no 5xx spikes.

### Scenario B — Multiple users booking the same seat
- **Goal:** Prove no double-booking/oversell under contention.
- **Method:** k6 scenario with many VUs targeting the same train/date/coach/seat (or limited seat pool). Use unique idempotency keys per attempt.
- **Traffic:** 50-200 concurrent VUs attempting to book same seat/pool over 2-5 minutes.
- **Checks:** exactly one successful booking per seat; others receive 409/400 (business conflict), not 500; DB has no duplicate active allocations.

### Scenario C — High-volume seat availability requests
- **Goal:** Validate read scalability and cache/index behavior.
- **Method:** high-RPS GETs for availability by train/date/class; mix hot and random keys.
- **Traffic:** 30 -> 150 -> 300 req/s.
- **Checks:** correct availability counts, low error rate, stable p95 latency.

### Scenario D — Concurrent booking and cancellation
- **Goal:** Validate transaction correctness when holds/bookings/cancellations race.
- **Method:** mixed scenario: some VUs book available seats while others cancel confirmed/held bookings on same train/date.
- **Traffic:** 20 booking req/s + 5 cancel req/s at peak for 15 min.
- **Checks:** inventory never negative; cancelled seats return to availability exactly once; no orphan booking/payment states.

### Scenario E — Payment webhook retries and duplicate events
- **Goal:** Verify webhook signature verification and idempotent processing.
- **Method:** k6 sends same provider event ID multiple times and out-of-order retry sequences (staging sandbox signature). Include invalid signature cases.
- **Traffic:** 10 req/s duplicates/retries for 10 min; burst 30 req/s.
- **Checks:** one side effect per event ID; duplicates return 200/idempotent response; invalid signatures rejected (401/400); booking/payment state transitions remain valid.

### Scenario F — MongoDB connection and query performance
- **Goal:** Detect connection pool exhaustion, slow queries, transaction contention.
- **Method:** run peak mixed load (A-D) while observing Atlas metrics and API logs.
- **Checks:** no connection-limit errors, stable connection count, slow query rate acceptable, transaction retries bounded.

### Scenario G — API response times under load
- **Goal:** Measure end-to-end latency/throughput/error rate across critical APIs.
- **Method:** combined weighted scenario (search/availability/booking/cancel/webhook) with ramping stages.
- **Traffic:** 30-min run: warm-up 5 min, peak 15 min, cool-down 10 min.

## 8) Metrics to collect

### k6 (client-side)
- `http_req_duration` (p50/p95/p99), `http_reqs` (throughput), `http_req_failed`, checks pass rate.
- Per-scenario tags (`scenario`, `endpoint`, `result`).
- Custom counters: successful bookings, conflicts, duplicate-detected responses, webhook duplicates accepted.

### API/Platform
- Vercel function duration, cold starts, errors/timeouts, memory usage.
- API 2xx/4xx/5xx rates by route.

### MongoDB Atlas
- Connections (current/available), query targeting/scan ratios, slow queries, operation latency, transaction commits/aborts/retries, CPU/disk IOPS.

### Redis
- Ops/sec, latency, memory, errors, rate-limit key growth.

### Worker
- Queue depth, processing latency, retries, dead-letter count, heartbeat.

## 9) Acceptance criteria (measurable)

> Initial targets for staging; tighten after first baseline run. All tests must run on staging.

| Area | Metric | Acceptance (pass) |
|---|---|---|
| Search API | p95 latency at 100 req/s | <= 500 ms |
| Search API | p99 latency at 100 req/s | <= 1200 ms |
| Availability API | p95 latency at 150 req/s | <= 400 ms |
| Booking API (non-conflicting) | p95 latency at 20 req/s | <= 800 ms |
| Booking API (conflicting) | functional correctness | No 5xx due to contention; conflicts return 409/controlled 4xx |
| Cancellation API | p95 latency at 5 req/s | <= 800 ms |
| Webhook endpoint | p95 latency at 10 req/s | <= 300 ms |
| Error rate | `http_req_failed` (excluding expected 409 conflicts / expected 4xx test cases) | < 1% |
| Server errors | 5xx rate | < 0.5% |
| Throughput | Sustained peak mix for 15 min | Meets target rates with no crash/timeout spiral |
| **Seat integrity** | Duplicate active seat allocations for same seat/train/date | **0** |
| **Inventory integrity** | Negative/oversold seat count | **0** |
| **Webhook idempotency** | Side effects per unique provider event ID | **Exactly 1** |
| **Invalid webhook signature** | Accepted invalid signatures | **0** |
| MongoDB connections | Connection pool exhaustion events | 0 |
| MongoDB transactions | Unhandled transaction errors | 0 (retries allowed if bounded and successful) |
| Worker backlog (if used) | Queue drain after peak | Returns to steady baseline within 10 min |

## 10) Data integrity verification (mandatory after conflict tests)

Run staging-only read checks after Scenario B/D/E:

- No duplicate active allocation: query booking/seat-allocation collection grouped by seat+train+date with count > 1.
- Inventory consistency: `available + reserved + booked == total` (or project-defined invariant).
- No orphan payments/bookings: every confirmed booking has valid payment state; no duplicate provider event IDs processed.
- Webhook event log: repeated event IDs show one processed outcome + duplicate acknowledgements.

Any integrity failure = **automatic NO-GO**.

## 11) Bottleneck identification checklist
- Vercel function cold starts/timeouts/memory limits.
- MongoDB slow queries, missing indexes, collection scans.
- Transaction contention/write conflicts.
- Connection pool exhaustion (Mongo/Redis).
- Redis latency or rate-limit key hotspot.
- Worker queue backlog and retry storms.
- N+1 API patterns / oversized payloads.
- DNS/TLS/load-generator limits (false bottlenecks).

## 12) Execution phases (when approved)
1. **Phase 0 — Readiness:** implement app, deploy staging, seed data, enable monitoring.
2. **Phase 1 — Baseline:** low-rate smoke load (5-10 min) per endpoint.
3. **Phase 2 — Component load:** scenarios A-E individually.
4. **Phase 3 — Peak mix:** scenario G combined load.
5. **Phase 4 — Stress/soak:** 2x peak burst + 1-2 hour soak (lower rate).
6. **Phase 5 — Verification:** integrity queries, log review, report.

## 13) Deliverables
- k6 scripts/templates: `tests/performance/`
- Test report (future): results, graphs, bottlenecks, pass/fail against acceptance criteria.
- Defect list with severity and owner.

## 14) Risks / blockers
- No implemented API/app code in workspace.
- No staging environment, seeded data, or observability stack configured.
- No API contracts/payloads; k6 scripts are templates and require endpoint/schema alignment.
- Payment sandbox/webhook signing secrets not available.
- MongoDB transaction behavior and indexes cannot be validated until implemented.
- Running before controls exist may produce misleading results.

*Do not execute performance tests until blockers are resolved and approval is granted.*