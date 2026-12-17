# Observability Strategy — Railway Ticket Booking System

## Status
- **Document type:** Observability architecture/operations strategy
- **Date:** 2026-12-17
- **Implementation status:** Recommendation only — no tools installed, no code modified
- **Approval:** Awaiting approval

## 1) Goals
Provide end-to-end visibility into the Railway Ticket Booking System so engineers can:
- detect outages and degradations quickly,
- diagnose booking/payment failures safely,
- monitor performance and capacity (especially Vercel serverless + MongoDB Atlas),
- protect sensitive passenger/payment data,
- support incident response and postmortems.

## 2) Architecture context (must be respected)
- **Frontend:** Next.js on Vercel.
- **API:** Express.js adapted to Vercel Serverless Functions (stateless, cold starts, execution/memory limits, no persistent in-process workers).
- **Database:** MongoDB Atlas replica set (transactions for booking-critical flows).
- **Redis:** Managed Redis-compatible service (auxiliary; serverless-friendly access).
- **Background jobs:** Separate always-on worker platform (not Vercel Functions).
- **Environments:** Preview and Production isolated.

### Vercel serverless limitations (design constraints)
- No long-running local agents/daemons; telemetry must flush before function returns.
- Cold starts affect latency; track separately.
- In-memory buffers may be lost on freeze/scale-down; do not rely on local file logs.
- High concurrency can amplify DB/Redis connections and telemetry volume.
- Use stdout/stderr structured logs for platform capture; use HTTP-based/exporter-safe telemetry.
- Cron-triggered functions may only enqueue work; worker observability is separate.

## 3) Recommended tooling (evaluation)

| Capability | Recommended | Alternatives | Notes |
|---|---|---|---|
| Error tracking (frontend/API/worker) | **Sentry** | Datadog Error Tracking, New Relic, Bugsnag | Strong Next.js/Node support, release tracking, alerts. Ensure PII scrubbing. |
| Structured logs | **Vercel Logs + drain to Logtail/Axiom/Datadog** (or platform-native equivalent) | Better Stack, CloudWatch (worker), Elastic | Vercel logs are limited for long retention/search; drain for production. |
| Metrics/traces standard | **OpenTelemetry (OTel)** | Vendor SDKs only | Use OTel for portable instrumentation; export via OTLP/HTTP to vendor. On Vercel, use serverless-compatible/edge-safe exporters and flush on request end. |
| APM/traces | **Datadog APM or New Relic** (if budget allows) | Sentry Performance, Grafana Tempo | Full APM optional at MVP; start with Sentry + logs + Atlas metrics. |
| DB monitoring | **MongoDB Atlas built-in metrics/alerts** | Datadog Mongo integration | Atlas is source of truth for DB health. |
| Uptime/synthetics | **Vercel Monitoring/Checks or Better Stack/UptimeRobot** | Pingdom, Checkly | External checks for `/api/health` and critical flows in staging. |
| Worker monitoring | **Platform-native metrics/logs + Sentry + queue metrics** | Datadog agent (if VM/container) | Worker is always-on; can run OTel collector/agent if platform supports. |

### Recommended MVP stack (cost-conscious)
- Sentry (frontend + API + worker errors/perf)
- Vercel Logs (preview/prod) + log drain to Axiom/Logtail for retention/search
- MongoDB Atlas metrics/alerts
- Redis provider metrics
- Uptime checks for health endpoints
- OpenTelemetry instrumentation design now; enable exporter when traffic/platform justifies

## 4) Telemetry model

### 4.1 Structured application logging
- Format: JSON (one event per line) to stdout/stderr.
- Required fields:
  - `timestamp` (ISO-8601 UTC), `level`, `service` (`web`/`api`/`worker`), `env` (`preview`/`production`), `version` (git SHA/release)
  - `requestId`/`correlationId`, `traceId`/`spanId` (when OTel enabled)
  - `route`, `method`, `statusCode`, `durationMs`
  - `userId` (internal ID only, when authenticated; no PII), `role` (coarse)
  - `event` (stable name), `errorCode`, `errorClass` (no stack trace in client response)
- Log levels: `debug` (non-prod only), `info`, `warn`, `error`, `fatal`.
- Sampling: keep 100% of `warn+`; sample high-volume `info` (e.g., search reads) if cost spikes.

### 4.2 Request/error correlation
- Generate/propagate `X-Request-Id` on every API request; include in logs, Sentry tags, and client error responses (safe ID only).
- Propagate correlation ID to worker jobs and webhook processing.

## 5) What to monitor

### 5.1 API request and error monitoring
**Metrics:**
- Request count by route/method/status.
- Latency p50/p95/p99 by route.
- 4xx/5xx rate, timeout rate, cold-start count/duration.
- Function invocations, duration, memory, throttles (Vercel/platform).

**Dashboards:** "API Overview" (RPS, p95, 5xx, top routes), "API Errors" (error classes, top failing endpoints).

### 5.2 Database performance (MongoDB Atlas)
**Metrics:**
- Connections (current/max), connection pool wait.
- Query execution time, slow queries, scanned/returned ratio.
- Operation counts (read/write/command), replication lag.
- Transaction commits/aborts/retries/conflicts.
- CPU, memory, disk IOPS/storage, oplog window.

**Dashboards:** Atlas project dashboard + app-side "DB Health" panel (query latency, tx retries).

### 5.3 Booking success/failure metrics
**Metrics (business + technical):**
- `booking.create.attempt/success/failure` count.
- Booking conversion rate (search -> availability -> booking attempt -> confirmed).
- Failure reasons (validation, seat_conflict, payment_failed, timeout, inventory_unavailable).
- Seat conflict rate (expected 409s) vs server errors.
- Cancellation success/failure.
- Double-booking invariant violations (must be zero).

**Dashboard:** "Booking Funnel & Integrity" with invariant alerts.

### 5.4 Payment webhook monitoring
**Metrics:**
- Webhook received/verified/rejected/processed/duplicate counts.
- Signature verification failures.
- Processing latency (receive -> processed).
- Retry count, dead-letter count.
- Payment state mismatch/reconciliation failures.

**Dashboard:** "Payments & Webhooks" (event volume, failures, duplicates, lag).

### 5.5 Background job monitoring (separate worker)
**Metrics:**
- Jobs enqueued/started/succeeded/failed/retried/dead-lettered.
- Queue depth and oldest job age.
- Job duration p95/p99.
- Worker heartbeat/uptime/restarts.
- External provider send failures (email/SMS/etc., when implemented).

**Dashboard:** "Worker & Queues".

### 5.6 Frontend error tracking
**Metrics:**
- JS errors, unhandled promise rejections.
- Next.js server/client render errors.
- Core Web Vitals (LCP, INP, CLS), page load/API client failures.
- Release/regression rate after deploy.

**Dashboard:** Sentry "Frontend Health" + Vercel Speed Insights (optional).

### 5.7 System health checks
- `GET /api/health` (liveness): fast, no dependencies, no secrets.
- `GET /api/health/ready` (readiness): checks MongoDB ping and Redis (if required for serving); returns coarse status only.
- Worker heartbeat endpoint/check (platform) or periodic DB heartbeat record.
- External synthetic checks from outside Vercel (1-min interval production).

## 6) Alert thresholds (initial; tune after baseline)

| Alert | Severity | Threshold (initial) | Action |
|---|---|---|---|
| Health check down | SEV-1 | 2 consecutive failures (2 min) | Page on-call; check Vercel/DB |
| API 5xx rate | SEV-1 | > 5% for 5 min (and > 20 req/min) | Incident, rollback candidate |
| API p95 latency | SEV-2 | > 2s for 10 min on critical routes | Investigate DB/cold starts/load |
| Booking server-error rate | SEV-1 | > 2% for 5 min | Pause promotions/assess integrity |
| Double-booking invariant violation | SEV-1 | > 0 | Pause bookings; start integrity incident |
| Webhook signature failures | SEV-2 | > 10/min or spike 5x baseline | Check secret/config/attack |
| Webhook processing backlog | SEV-2 | oldest unprocessed > 10 min | Check worker/provider |
| Webhook dead-letter growth | SEV-2 | > 0 sustained for 15 min | Investigate payload/state issues |
| Payment/booking state mismatch | SEV-1 | > 0 | Reconciliation workflow |
| Worker heartbeat missing | SEV-1 | no heartbeat 3 min | Restart/failover worker |
| Job failure rate | SEV-2 | > 5% for 10 min | Inspect logs/provider |
| MongoDB connections | SEV-2 | > 80% of limit for 10 min | Scale/pool fix/throttle |
| MongoDB CPU | SEV-2 | > 80% for 15 min | Query/index review/scale |
| MongoDB replication lag | SEV-2 | > 30s for 10 min | Atlas investigation |
| Redis errors/latency | SEV-2 | errors > 1% or p95 > 50ms for 10 min | Fail open/closed per feature |
| Frontend error spike | SEV-3 | new issue affecting > 50 users/15 min | Hotfix/rollback |

## 7) Error severity levels

| Level | Definition | Example | Response |
|---|---|---|---|
| SEV-1 (Critical) | Customer-impacting outage or data integrity/payment risk | Double booking, data loss, payment mismatch, full outage | Immediate page, incident commander, pause risky flows |
| SEV-2 (High) | Major degradation with workaround limited | Webhook backlog, high 5xx, worker down, DB saturation | On-call response within 30 min |
| SEV-3 (Medium) | Partial/non-critical degradation | UI bug, elevated latency on non-critical endpoint | Same-day triage |
| SEV-4 (Low) | Minor issue/no active impact | Cosmetic error, low-volume warning | Backlog |

## 8) Log retention policy

| Log/data type | Retention (initial) | Storage | Notes |
|---|---:|---|---|
| Vercel platform logs | per plan (short) | Vercel | Use as near-real-time; drain for retention. |
| Centralized app logs | 30 days hot, 90 days archive | Log drain sink (Axiom/Logtail/Datadog) | Adjust for compliance/cost. |
| Security/audit logs | 180 days (minimum proposed) | Centralized sink | Admin actions, auth events, booking/payment state changes (redacted). |
| Sentry events | 90 days (plan-dependent) | Sentry | Scrub PII before send. |
| Metrics/traces | 14-30 days metrics, 7-14 days traces | APM vendor | Sample traces. |
| Uptime checks | 30-90 days | Uptime tool | Keep incident evidence. |

All retention requires approval for compliance/cost.

## 9) Sensitive data redaction (mandatory)

**Never log:** passwords, OTPs, JWTs/access/refresh tokens, API keys, DB URIs/credentials, payment secrets, webhook signing secrets, full card/bank details, CVV, raw auth headers/cookies, or unnecessary passenger PII.

**PII handling rules:**
- Do not log full name, email, phone, address, DOB, ID numbers in plain text.
- If needed for debugging, log internal IDs and one-way hashed/masked identifiers (approved scheme).
- Redact request/response bodies by default; allowlist safe fields.
- Scrub Sentry `beforeSend`, breadcrumbs, request headers, and query params.
- Mask URL credentials and query-string tokens.
- Use separate secrets for preview/prod and rotate on exposure.

**Redaction allowlist example:** `requestId`, `bookingId`, `scheduleId`, `trainId`, `status`, `errorCode`, `providerEventId` (masked/hashed if sensitive), counts, timings.

## 10) Incident investigation workflow

1. **Detect:** alert/synthetic/user report creates incident ticket.
2. **Triage:** assign severity, IC, and scope (frontend/API/DB/worker/payment).
3. **Correlate:** use `requestId`/traceId to pivot across Vercel logs, Sentry, Atlas, worker logs.
4. **Contain:** pause bookings/deployments/worker side effects as needed (per incident plan).
5. **Diagnose:** confirm failing component, recent deploy, error signature, DB/Redis saturation, webhook backlog.
6. **Mitigate:** rollback Vercel deployment / restart worker / scale DB / disable feature flag (when implemented).
7. **Verify:** health checks, smoke tests, metrics recovery, no integrity violations.
8. **Reconcile:** for booking/payment incidents, run reconciliation and integrity checks.
9. **Document:** timeline, impact, root cause, corrective actions.
10. **Postmortem:** action items with owners/dates; update dashboards/alerts/tests.

## 11) Dashboards (minimum)

1. **Executive/Health:** availability, 5xx, p95, booking success rate, active incidents.
2. **API Performance:** RPS, latency by route, errors, cold starts, timeouts.
3. **Booking Integrity:** attempts/success/failures, conflicts, cancellations, invariant violations.
4. **Payments/Webhooks:** received/verified/failed/duplicate/retried, processing lag, mismatches.
5. **MongoDB Atlas:** connections, CPU, slow queries, tx aborts/retries, replication/storage.
6. **Worker/Queues:** queue depth, job age, success/failure/retry, heartbeat.
7. **Frontend UX:** JS errors, Core Web Vitals, top failing pages/releases.

## 12) Implementation prerequisites (before enabling)
- App code/instrumentation points must exist.
- Staging environment available for safe telemetry validation.
- Secret manager entries for Sentry DSN/log drain tokens (no secrets in git).
- Data classification/redaction rules approved.
- Alert on-call rotation and escalation contacts defined.

*No tools installed and no code modified. Recommendations only; awaiting approval.*