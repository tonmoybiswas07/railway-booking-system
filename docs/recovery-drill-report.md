# Disaster Recovery Drill Report — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **Drill type:** Controlled disaster recovery drill (requested)
- **Environment:** Isolated staging infrastructure (required) — **NOT AVAILABLE**
- **Execution status:** **NOT EXECUTED (BLOCKED)**
- **Production data accessed/overwritten:** None
- **Real payments/refunds triggered:** None

## Scope
Requested drill steps:
1. Create a verified backup.
2. Restore the backup into an isolated database.
3. Verify users, trains, schedules, bookings and payments.
4. Check database indexes and constraints.
5. Verify booking and payment consistency.
6. Test application connectivity to the restored database.
7. Measure actual recovery time.
8. Compare results against approved RPO and RTO.
9. Document failures and corrective actions.

## Pre-check evidence (safe)
- Workspace contains documentation and performance-test templates only; no application code or infrastructure config.
- No staging/Atlas/MongoDB/Redis/Vercel/payment environment variables present.
- `mongosh` not found; Atlas CLI not found.
- No staging MongoDB Atlas cluster/credentials provided.
- No deployed staging application available for connectivity testing.
- No backup artifacts or backup system access available.

## Drill results

| Step | Result | Evidence / Notes |
|---|---|---|
| 1. Create verified backup | **FAIL (Blocked)** | No Atlas/staging DB access; no backup system available. No backup created. |
| 2. Restore backup into isolated database | **FAIL (Blocked)** | No backup to restore; no isolated staging restore target/credentials. No restore performed. |
| 3. Verify users, trains, schedules, bookings, payments | **FAIL (Blocked)** | No restored DB and no dataset available. Counts/records not verified. |
| 4. Check database indexes and constraints | **FAIL (Blocked)** | No DB connection/schema/index metadata available. |
| 5. Verify booking and payment consistency | **FAIL (Blocked)** | No data/app access; no reconciliation possible. No real payments/refunds triggered. |
| 6. Test application connectivity to restored database | **FAIL (Blocked)** | No restored DB and no staging application deployment. |
| 7. Measure actual recovery time | **FAIL (Blocked)** | No restore performed; actual recovery time not measurable. |
| 8. Compare against approved RPO/RTO | **FAIL (Blocked)** | Cannot compare actuals; approved targets remain unvalidated. |
| 9. Document failures and corrective actions | **PASS (this report)** | Failures and corrective actions documented below. |

## RPO/RTO comparison

| Metric | Approved target (from `docs/backup-policy.md` / `docs/disaster-recovery.md`) | Actual measured | Result |
|---|---:|---:|---|
| RPO | <= 5 minutes (PITR enabled/verified) | Not measurable | **NOT MET** (unverified) |
| RPO fallback | <= 24 hours (snapshot-only; not recommended for prod) | Not measurable | **NOT MET** (unverified) |
| RTO | <= 4 hours (restore + repoint + verification + smoke tests) | Not measurable | **NOT MET** (unverified) |

## Failed checks (all)
1. Verified backup creation not performed (no Atlas/backup access).
2. Restore to isolated database not performed (no isolated restore target).
3. Data verification not performed for users/trains/schedules/bookings/payments.
4. Index/constraint verification not performed.
5. Booking/payment consistency verification not performed.
6. Application connectivity test to restored DB not performed.
7. Actual recovery time not measured.
8. RPO/RTO not validated against actual drill results.

## Corrective actions required
1. Provision isolated staging MongoDB Atlas project/cluster (replica set) with backup/PITR enabled; provide staging-only credentials via secure secret store.
2. Provision staging app + separate worker environment and seed representative test data (users, trains, schedules, bookings, payments) in staging only.
3. Install/enable DR tooling (`mongosh`/Atlas CLI or approved console access) for authorized operators.
4. Execute backup snapshot/PITR marker creation in staging and record snapshot ID/timestamp (UTC).
5. Restore to a **new isolated** Atlas cluster (never overwrite source/production). Record start/end times.
6. Run data integrity checks: collection counts, required indexes/unique constraints, orphan record checks, duplicate seat allocation checks, inventory invariants.
7. Run booking/payment reconciliation checks using sandbox/test records only (no real payments/refunds).
8. Repoint staging app/worker to restored DB; verify `/api/health`, `/api/health/ready`, login/search/booking-read/admin-permission smoke tests.
9. Capture actual RPO/RTO evidence and update runbooks.
10. Repeat drill quarterly and before production go-live.

## Unresolved risks
- **Critical:** DR capability is unproven; no evidence backups can be restored within RPO/RTO.
- **Critical:** No staging restore environment exists; production-safe drill cannot be performed.
- **High:** Booking/payment consistency after restore is unknown (no reconciliation drill).
- **High:** Index/constraint presence after restore is unknown.
- **High:** Application cutover to restored DB is untested.
- **Medium:** Redis/worker/payment-provider reconciliation dependencies remain untested.
- **Medium:** No on-call/access/runbook execution evidence for real incident conditions.

## Safety statement
No production data was accessed or overwritten. No real payments or refunds were triggered. No recovery operations were executed.