# Monitoring & Alerts — Railway Ticket Booking System

## Status
- **Document type:** Monitoring and alerting specification
- **Date:** 2026-12-17
- **Implementation status:** Recommendation only — no tools installed, no code modified
- **Approval:** Awaiting approval

## 1) Scope
Covers monitoring and alerting for:
- Next.js frontend (Vercel)
- Express.js API (Vercel Serverless Functions)
- MongoDB Atlas
- Managed Redis
- Separate background worker platform
- Payment webhook processing
- Booking integrity workflows

## 2) Monitoring principles
- Monitor user-impacting symptoms first (availability, errors, latency, booking/payment integrity).
- Use SLO-oriented alerts; avoid noisy low-signal alerts.
- Every alert must have an owner, runbook link, and severity.
- Never include secrets/PII in alerts, logs, or dashboards.
- Respect Vercel serverless limits: no persistent local agents; use platform logs/metrics and serverless-safe exporters.

## 3) Tooling recommendations

| Layer | Primary | Why | Notes |
|---|---|---|---|
| Frontend/API/worker errors | Sentry | Fast stack traces, release health, alerting | Scrub PII/tokens; separate projects/environments. |
| Logs | Vercel Logs + drain to Axiom/Logtail/Datadog | Search/retention beyond platform defaults | JSON logs to stdout/stderr. |
| Metrics/traces | OpenTelemetry + vendor backend | Portable instrumentation | Use OTLP/HTTP; flush in serverless handlers. |
| DB | MongoDB Atlas Metrics & Alerts | Native DB visibility | Connections, CPU, slow ops, replication, backups. |
| Uptime/synthetics | Better Stack / Checkly / Vercel checks | External user-perspective checks | Monitor health and key staging flows. |
| Worker | Platform metrics/logs + Sentry | Worker uptime/job failures | Separate from Vercel function metrics. |

## 4) Key metrics and dashboards

### Dashboard A — Service Health (primary)
- Uptime (health endpoint)
- API request rate (RPS)
- 5xx rate (%)
- p50/p95/p99 latency by endpoint
- Booking success rate
- Payment webhook processing success rate

### Dashboard B — Booking Funnel & Integrity
- Searches/min, availability checks/min, booking attempts/min
- Booking success/failure counts
- Failure reason breakdown (`seat_conflict`, `validation`, `payment_failed`, `timeout`, `db_error`)
- Cancellations/min
- **Invariant:** duplicate active seat allocations (must be 0)
- Inventory mismatch count (must be 0)

### Dashboard C — API & Serverless
- Latency by route (search, availability, booking, cancel, webhook, health)
- 4xx/5xx by route
- Function duration/memory/timeouts
- Cold start count/duration
- Rate-limit rejections

### Dashboard D — MongoDB Atlas
- Connections current vs max
- Read/write latency
- Slow queries (>100ms count)
- Scan/return ratio
- Transaction commits/aborts/retries
- CPU, disk IOPS, storage, replication lag

### Dashboard E — Webhooks & Payments
- Webhooks received/verified/processed/failed/duplicate
- Signature verification failures
- Processing latency (received -> handled)
- Retry/dead-letter counts
- Booking-payment state mismatch count (must be 0)

### Dashboard F — Worker & Jobs
- Queue depth
- Oldest job age
- Jobs succeeded/failed/retried
- Worker heartbeat
- Restart/crash count

### Dashboard G — Frontend
- JS error rate / new issues
- Core Web Vitals (LCP/INP/CLS)
- API client failures by page
- Release comparison

## 5) Alert definitions and thresholds

### 5.1 Critical (SEV-1) — page immediately
| ID | Alert | Condition | Window | Runbook |
|---|---|---|---:|---|
| A1 | Service down | `/api/health` fails from 2 regions | 2 consecutive checks | Incident response + Vercel status |
| A2 | High 5xx rate | 5xx > 5% and traffic > 20 rpm | 5 min | Rollback/diagnose API |
| A3 | Booking integrity violation | duplicate active seat allocation > 0 | immediate | Pause bookings + DR/integrity |
| A4 | Booking/payment mismatch | confirmed booking without valid payment state (or inverse per rule) > 0 | 5 min | Reconciliation workflow |
| A5 | Worker dead | no heartbeat | 3 min | Restart worker/check platform |
| A6 | DB unavailable | Atlas primary unavailable / app DB ping failures > 50% | 2 min | Atlas incident/failover |

### 5.2 High (SEV-2) — on-call response
| ID | Alert | Condition | Window | Runbook |
|---|---|---|---:|---|
| B1 | Elevated latency | p95 > 2000 ms on critical endpoints | 10 min | DB/cold-start/load investigation |
| B2 | Webhook signature failures | > 10/min or 5x baseline | 5 min | Secret/config/abuse check |
| B3 | Webhook backlog | oldest unprocessed webhook/job > 10 min | 10 min | Worker/queue scaling |
| B4 | Job failure spike | failed jobs > 5% | 10 min | Inspect job errors/provider |
| B5 | MongoDB connection saturation | connections > 80% max | 10 min | Pool/serverless review |
| B6 | MongoDB CPU/storage pressure | CPU > 80% or disk > 85% | 15 min | Scale/query optimization |
| B7 | Redis errors | error rate > 1% or p95 > 50ms | 10 min | Provider/dependency handling |

### 5.3 Medium/Low (SEV-3/4) — triage
| ID | Alert | Condition | Window | Severity |
|---|---|---|---:|---|
| C1 | 4xx spike | 4xx > 25% and > baseline 3x | 15 min | SEV-3 |
| C2 | Frontend error spike | new issue > 50 users | 15 min | SEV-3 |
| C3 | Slow searches | search p95 > 800 ms | 15 min | SEV-3 |
| C4 | Log drain failure | no logs ingested | 15 min | SEV-3 |
| C5 | Certificate/domain expiry warning | < 14 days | daily | SEV-4 |

## 6) Error severity levels

| Severity | Meaning | Response target | Escalation |
|---|---|---:|---|
| SEV-1 Critical | Outage/data integrity/payment/security impact | 15 min | IC + Eng + Product + Security (as needed) |
| SEV-2 High | Major degradation, limited workaround | 30 min | On-call engineer |
| SEV-3 Medium | Non-critical degradation | Same business day | Team triage |
| SEV-4 Low | Minor/cosmetic/no customer impact | Backlog | Planned fix |

## 7) Log retention policy

| Data | Retention | Notes |
|---|---:|---|
| Platform logs (Vercel) | Platform default | Drain to central sink for durability. |
| Centralized application logs | 30 days hot / 90 days archive | Redacted JSON logs only. |
| Audit/security logs | 180 days minimum (proposed) | Admin/auth/booking/payment state events. |
| Sentry events | 90 days (or plan default) | PII scrubbed. |
| Metrics | 30 days | Longer if cost-approved. |
| Traces | 7-14 days, sampled | Capture errors/slow requests. |
| Incident evidence | 1 year | Reports, timelines, postmortems. |

## 8) Sensitive data redaction rules

**Never log or send to telemetry:**
- Passwords, OTPs, MFA secrets
- Access/refresh tokens, session cookies, Authorization headers
- API keys, webhook secrets, payment provider secrets
- MongoDB/Redis credentials or full connection strings
- Full card/bank details, CVV
- Unnecessary passenger PII (full name, email, phone, address, ID numbers)

**Required controls:**
- Redact at source (logger middleware) and at sink (Sentry `beforeSend`/scrubbing).
- Allowlist safe fields for body/query logging.
- Use internal IDs and correlation IDs.
- Mask/hashes only when necessary and approved.
- Separate preview/prod telemetry projects and credentials.

## 9) Incident investigation workflow

1. **Alert received** -> acknowledge in on-call channel.
2. **Create incident** with severity, owner, start time (UTC).
3. **Assess impact**: users, bookings, payments, data integrity.
4. **Correlate by requestId/traceId** across frontend, API, worker, Atlas.
5. **Contain**: rollback deploy, pause bookings, pause worker side effects, or rate-limit (approved actions only).
6. **Mitigate** root cause (config, code, DB, provider).
7. **Verify** recovery via health checks, metrics, and safe smoke tests.
8. **Reconcile** booking/payment/webhook records if integrity was affected.
9. **Close incident** with timeline and customer/internal comms.
10. **Postmortem**: root cause, detection gap, corrective actions, alert/test updates.

## 10) Vercel serverless-specific checks
- Flush telemetry before handler completion.
- Avoid background timers after response.
- Monitor cold starts and function timeout/memory errors.
- Use connection pooling/caching for Mongo/Redis; alert on connection saturation.
- Keep worker/job monitoring on the separate worker platform, not Vercel Functions.

## 11) Implementation prerequisites
- Staging environment and test traffic.
- Sentry/log sink accounts and secrets configured in secret manager.
- On-call rotation and escalation contacts.
- Runbooks linked from each SEV-1/SEV-2 alert.

*No tools installed and no code modified. Recommendations only; awaiting approval.*