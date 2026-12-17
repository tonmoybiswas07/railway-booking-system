# Disaster Recovery Plan — Railway Ticket Booking System

## Status
- **Document type:** Disaster recovery (DR) plan
- **Date:** 2026-12-17
- **Execution status:** Plan only — no recovery operations executed
- **Infrastructure changes:** None
- **Approval:** Awaiting approval

## 1) Purpose and scope
This plan defines how to recover the Railway Ticket Booking System after data loss, corruption, regional/service outage, or deployment failure.

**In scope (approved architecture):**
- Next.js frontend + Express.js serverless API on Vercel
- MongoDB Atlas (primary system of record; replica set; transaction-capable)
- Managed Redis-compatible service (auxiliary cache/coordination/idempotency support)
- Separate always-on worker platform (background jobs/webhooks/notifications)
- GitHub/Vercel deployment configuration
- Booking and payment records (including webhook-driven state)

**Out of scope:** modifying production infrastructure, executing restore operations, or using production credentials in this document.

## 2) Current verified baseline
- Workspace contains documentation only; no production infrastructure is verified/configured in this repo.
- MongoDB Atlas is the intended primary datastore (`docs/08-system-architecture.md`).
- Performance/security verification shows the system is not deployed/production-ready (`docs/PROJECT_STATUS.md`, `docs/security-performance-audit.md`).

## 3) Backup and recovery capabilities (MongoDB Atlas)

### 3.1 Automated backups
- Production MongoDB Atlas cluster must have **Cloud Backups enabled** (automated snapshots). 
- Backups must cover the full replica set/cluster used by production.
- Backup configuration (schedule, retention, PITR window) must be documented in Atlas project settings and reviewed quarterly.
- Backup alerts must be enabled (backup failure, missed snapshot, cluster health).

### 3.2 Point-in-time recovery (PITR)
- **Where supported by Atlas tier/configuration**, enable Continuous Cloud Backup / PITR to allow restore to a specific timestamp within the configured window.
- PITR is preferred for accidental deletes/corruption with a known incident time.
- If PITR is not supported on the selected tier, use the most recent consistent snapshot and document the resulting RPO gap.

### 3.3 Limitations (must be documented/accepted)
- Backups protect Atlas data only; they do **not** back up Vercel config, GitHub secrets, Redis ephemeral state, worker runtime state, or third-party payment provider records.
- Snapshot restore creates/targets a restore destination; restore time depends on cluster size and provider.
- PITR window is finite; recovery outside the window requires snapshot restore.
- Redis is not a system of record; cached/rate-limit/idempotency keys may be lost and must be rebuilt safely.
- In-flight serverless requests and worker jobs may be lost during incident; reconciliation is required.
- Backup does not guarantee application-level correctness if bad code wrote bad data; point-in-time selection must consider corruption window.

## 4) Recovery objectives

| Objective | Target (initial) | Notes |
|---|---:|---|
| **RPO (Recovery Point Objective)** | <= 5 minutes (with PITR) / <= 24 hours (snapshot-only, not recommended for prod) | RPO depends on Atlas tier and PITR enablement. Approve final value with business. |
| **RTO (Recovery Time Objective)** | <= 4 hours for database restore + app repoint + verification | Includes restore, validation, DNS/config cutover, smoke tests. Complex incidents may exceed. |

**Service priority order:** 1) Prevent further data damage, 2) Restore data integrity (bookings/payments), 3) Restore read-only status/health, 4) Resume booking operations.

## 5) Database restoration procedure (staging-test first; production only with approval)

> **Rules:** Never expose production credentials. Never delete or overwrite production data. Never run unapproved restore operations in production.

### 5.1 Preparation (no production changes)
1. Declare incident and assign Incident Commander (IC).
2. Freeze risky changes: stop deployments, pause booking writes if integrity is uncertain (maintenance mode/feature flag).
3. Capture evidence: incident time window, affected collections, logs, request IDs, webhook event IDs, deployment/version IDs.
4. Identify restore target: snapshot ID or PITR timestamp (UTC).
5. Select **isolated staging/recovery environment** for validation restore.

### 5.2 Restore to isolated staging (mandatory test)
1. Create/use an isolated Atlas recovery project/cluster or staging restore target (separate from production).
2. Restore selected snapshot/PITR to the isolated target.
3. Use staging-only credentials (least privilege, separate from prod).
4. Point a staging instance of the app/worker to the restored DB (staging env vars only).
5. Run data integrity verification (Section 9) and booking/payment reconciliation (Section 8).
6. Record results and go/no-go recommendation.

### 5.3 Production recovery (only after approved go/no-go)
1. Obtain explicit approval from Engineering + Product/Owner (and Security for security incidents).
2. Do **not** overwrite production cluster in place. Restore to a new Atlas cluster/restore target.
3. Validate restored cluster (connectivity, replica set health, indexes, critical counts).
4. Update staging-verified connection config in secret manager/Vercel/worker platform to point to restored cluster (new secret version; never commit).
5. Redeploy/restart API and workers in controlled sequence.
6. Keep previous cluster available read-only for forensic comparison until retention/approval allows cleanup.
7. Run production smoke tests (safe, no real charges) and reconciliation checks.
8. Re-enable traffic/bookings only after verification passes.

## 6) Application and environment recovery

### 6.1 Vercel (frontend + API)
- **Recovery method:** redeploy last known-good commit/build; use Vercel rollback/promote previous deployment for fast recovery.
- Verify env vars exist for Production/Preview (names only; values in secret store).
- Verify domain/DNS/HTTPS, `/api/health`, `/api/health/ready`.

### 6.2 Worker platform (separate from Vercel)
- Redeploy last known-good worker image/commit.
- Restart workers after DB restore cutover.
- Pause/resume queues to prevent duplicate side effects during recovery.

### 6.3 Redis
- Treat as rebuildable. Flush/recreate only in isolated staging when needed; in production, prefer targeted key invalidation with approval.
- Rebuild caches/rate-limit state naturally; ensure idempotency keys strategy is DB-backed for critical payment/booking flows where possible.

### 6.4 Configuration/secrets
- Restore env vars from secret manager/Vercel project settings history (no secrets in git).
- Rotate secrets if incident involved credential exposure.
- Confirm GitHub Actions/Vercel integration and branch protections remain intact.

## 7) Payment and booking reconciliation

Perform reconciliation after restore/cutover (staging first, then production):

1. **Identify window:** from last known good backup point to incident resolution.
2. **Bookings:** compare booking records for status transitions (`pending`, `confirmed`, `cancelled`, `refunded`, `failed`).
3. **Payments:** compare internal payment records with payment provider sandbox/live dashboard/export (read-only) by payment ID/event ID/idempotency key.
4. **Webhooks:** replay/reprocess only missed webhook events using provider-safe replay mechanisms; ensure idempotent handlers prevent double effects.
5. **Tickets/notifications:** resend only after state is confirmed; deduplicate by booking/event ID.
6. **Discrepancies:** create an incident reconciliation log (no PII in tickets) and resolve with manual admin workflow.

**Reconciliation invariants:**
- No confirmed booking without valid payment/authorization state (per business rule).
- No duplicate confirmed seat allocation for same seat/train/date.
- No duplicate refund/charge side effect per provider event/payment ID.
- Every refund has matching booking/payment audit record.

## 8) Data integrity verification after recovery

### Automated/SQL-Mongo checks (staging first)
- Collection counts and recent-record sanity checks (users, bookings, payments, schedules, seats).
- Duplicate checks:
  - duplicate active seat allocations per seat/train/date
  - duplicate booking references
  - duplicate payment provider event IDs / payment IDs
- Referential/state checks:
  - booking references existing user/schedule/train
  - payment references existing booking
  - no invalid status transitions
- Inventory invariant checks (project-defined): e.g. `available + reserved + booked == total`; no negative values.
- Index verification: required unique/indexes exist.

### Application smoke checks (safe)
- Health/readiness endpoints.
- Login (test account).
- Search/availability read.
- Booking read/cancel flow in staging test data only.
- Payment webhook test event in sandbox only.
- Admin permission checks.

## 9) Incident response responsibilities

| Role | Responsibilities |
|---|---|
| Incident Commander (IC) | Declares incident, coordinates response, approves communications/escalation. |
| DevOps/Platform | Atlas/Vercel/worker/Redis recovery actions, config/rollback, access control. |
| Backend Engineer | Data integrity queries, reconciliation, API/worker fixes, migration safety. |
| Frontend Engineer | UI status/maintenance messaging, smoke verification. |
| Security | Credential exposure assessment, secret rotation, access review, incident classification. |
| QA | Staging restore validation, smoke/regression checks, evidence capture. |
| Product/Owner | Business impact decisions, RPO/RTO acceptance, customer comms approval. |
| Support/Operations | User impact intake, refund/booking support coordination (no secrets/PII leakage). |

## 10) Communication and evidence
- Maintain incident timeline (UTC), actions, approvals, and evidence links.
- Record restore point (snapshot/PITR timestamp), target cluster, validation results, and reconciliation outcomes.
- Post-incident review within 5 business days with corrective actions.

## 11) Risks and dependencies
- **Atlas tier/feature dependency:** PITR unavailable or misconfigured -> larger RPO.
- **No tested restore drill:** restore may fail or exceed RTO.
- **Missing staging environment:** cannot safely validate restore.
- **No idempotent webhooks/booking constraints:** reconciliation may be complex or incomplete.
- **Secret/config drift:** restored app may point to wrong DB/Redis/provider.
- **Worker side effects during restore:** duplicate notifications/refunds if not paused/controlled.
- **Incomplete audit logs:** hard to define corruption window.
- **Third-party dependency:** payment provider data/export availability affects reconciliation.
- **Human error:** overwriting production data or using wrong credentials (prohibited by this plan).

## 12) Approval gate
Do not execute recovery operations or modify production infrastructure until:
- Atlas backup/PITR configuration is verified.
- Isolated staging restore target exists.
- Restore drill is approved and run in staging.
- On-call roles and access are confirmed.

*End of plan.*