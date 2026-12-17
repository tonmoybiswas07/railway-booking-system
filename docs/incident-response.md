# Incident Response Plan — Railway Ticket Booking System

## Status
- **Document type:** Incident response runbook
- **Date:** 2026-12-17
- **Execution status:** Plan only — no production operations performed
- **Approval:** Awaiting approval

## 1) Purpose
Provide a clear, safe response process for production incidents affecting availability, data integrity, security, bookings, or payments.

## 2) Severity levels

| Severity | Example | Initial response target |
|---|---|---:|
| SEV-1 | Data loss/corruption, double-booking/oversell, payment reconciliation failure, credential leak, full outage | 15 minutes |
| SEV-2 | Partial outage, webhook backlog/failures, elevated 5xx/timeouts, worker outage | 30 minutes |
| SEV-3 | Degraded non-critical feature, intermittent errors, monitoring gaps | Same business day |
| SEV-4 | Minor issue, no customer impact | Planned backlog |

## 3) Incident response lifecycle

### 3.1 Detect and triage
- Sources: health checks, Sentry alerts, Vercel/worker logs, Atlas alerts, support reports, payment provider alerts.
- Triage: confirm impact, scope, start time (UTC), affected components, and severity.
- Open incident channel/ticket and assign Incident Commander.

### 3.2 Contain
- Do not delete or overwrite production data.
- Pause deployments.
- If booking/payment integrity is uncertain: enable maintenance/pause new bookings.
- Disable affected integrations or pause workers/queues only with approval when side effects may duplicate.
- For credential exposure: rotate secrets using approved process; revoke compromised access.

### 3.3 Eradicate and recover
- Identify root cause (code, config, data, provider outage, operator error).
- Use rollback/redeploy for app issues (Vercel previous deployment; worker previous image/commit).
- For data incidents, follow `docs/disaster-recovery.md` (restore to isolated staging first).
- Never use real payment flows during verification; use sandbox/test modes.

### 3.4 Verify
- Run safe smoke checks: health/readiness, login, search, booking read, admin access (as applicable).
- Verify booking/payment consistency and webhook idempotency.
- Confirm monitoring/alerts are stable.

### 3.5 Communicate
- IC provides regular updates (internal stakeholders; customer comms via approved channel).
- Share facts only; no speculation, no secrets/PII.

### 3.6 Post-incident
- Produce incident report within 48 hours (SEV-1/2).
- Root cause analysis and corrective actions within 5 business days.
- Update runbooks/tests/alerts.

## 4) Roles and responsibilities

| Role | Primary responsibilities |
|---|---|
| Incident Commander (IC) | Leads response, assigns owners, decides escalation, approves external comms. |
| DevOps/Platform On-Call | Vercel/worker/Atlas/Redis operations, rollback, config, access control. |
| Backend On-Call | API/worker diagnosis, DB queries (read-only first), reconciliation, fixes. |
| Security On-Call | Security incident handling, secret rotation guidance, forensics coordination. |
| QA/Verification | Smoke tests, restore validation evidence, regression checks. |
| Product/Owner | Business decisions (pause bookings, customer messaging, RPO/RTO acceptance). |
| Support/Operations | Customer impact triage, ticketing, refund coordination via approved workflow. |

## 5) Critical incident playbooks

### 5.1 Suspected double-booking / inventory corruption
- Pause new bookings immediately.
- Stop workers that mutate booking state if needed.
- Capture affected train/date/seat IDs, request IDs, logs.
- Run read-only integrity queries in staging copy or approved read-only production access.
- Reconcile and fix only with approved, audited procedure.

### 5.2 Payment/webhook failure or duplicates
- Confirm provider status (sandbox/live dashboard read-only).
- Verify webhook signature failures and retry backlog.
- Pause webhook side-effect processing if duplicates are causing harm.
- Reconcile by payment/event ID; reprocess only idempotent events.
- Never create real charges for testing.

### 5.3 Data loss/corruption
- Follow `docs/disaster-recovery.md`.
- Restore snapshot/PITR to isolated staging first.
- Validate integrity and reconciliation before any production repoint.

### 5.4 Credential leak / secret exposure
- Contain: revoke/rotate affected secrets (Vercel, Atlas, Redis, provider, GitHub).
- Audit access logs.
- Redeploy with rotated secrets.
- Assess data exposure and notify per policy.

## 6) Data integrity verification checklist (post-recovery)
- No duplicate active seat allocations for same seat/train/date.
- No negative/oversold inventory.
- Booking/payment/ticket states are consistent.
- No duplicate webhook event side effects.
- Refunds/charges match provider records.
- Required indexes/constraints exist.

## 7) Evidence to capture
- Incident start/end (UTC), severity, impact.
- Timeline of actions and approvals.
- Affected services/endpoints/customers (aggregated; no secrets/PII).
- Deployment versions/commit SHAs.
- Restore point (if used), verification results, reconciliation summary.

## 8) Risks and dependencies
- No production system currently deployed/verified in workspace.
- Missing on-call roster, alerting, and access controls.
- Atlas backup/PITR/restore drill not verified.
- Webhook/payment idempotency not implemented (high reconciliation risk).
- Redis/worker side effects may duplicate without idempotency and pause controls.
- Lack of staging environment prevents safe recovery validation.

## 9) Approval
Do not execute production recovery actions without explicit approval from Incident Commander + Engineering + Product/Owner (and Security for security incidents). 

*End of incident response plan.*