# Backup Policy — Railway Ticket Booking System

## Status
- **Document type:** Backup and retention policy
- **Date:** 2026-12-17
- **Applies to:** Production and staging environments (when provisioned)
- **Execution status:** Policy only — no infrastructure changes made

## 1) Policy goals
- Protect booking, payment, user, and operational data from accidental deletion, corruption, and infrastructure failure.
- Enable point-in-time or snapshot recovery within approved RPO/RTO.
- Ensure backups are secure, testable, and auditable.

## 2) Systems of record and backup scope

| System | Data class | Backup method | System of record? | Notes |
|---|---|---|---|---|
| MongoDB Atlas | Users, bookings, seats/inventory, payments, tickets, audit/job records | Atlas automated Cloud Backups; PITR where supported | Yes | Primary recovery target. |
| Vercel config | Env var names/scopes, domains, project settings | Manual documented export/screenshots/runbook; IaC later | No | Secrets stored in secret manager/Vercel, not in git. |
| GitHub | Source code, docs, workflows | Git distributed history + GitHub | Yes (code/docs) | Protect main branch; require PR reviews. |
| Redis (managed) | Cache, rate-limit, ephemeral coordination/idempotency keys | None required (ephemeral) | No | Rebuildable; critical idempotency should also be persisted in MongoDB. |
| Worker platform | Worker config/runtime | Platform config export + Git-deployed code | No | Stateless/redeployable. |
| Payment provider | Payment events/settlement records | Provider-managed records/export | External system of record for payment processing | Reconcile against internal records. |
| Logs/monitoring | Operational/security events | Provider retention settings | No | Configure retention; avoid sensitive data. |

## 3) MongoDB Atlas backup requirements

### 3.1 Production (required)
- **Automated backups:** Enabled (Atlas Cloud Backup).
- **PITR:** Enabled where supported by selected tier.
- **Schedule:** Continuous/automated per Atlas capability; minimum daily snapshots if PITR unavailable (not recommended).
- **Coverage:** All production databases/collections in the booking system cluster.
- **Encryption:** Atlas-managed encryption at rest (default) and TLS in transit.
- **Access control:** Backup/restore permissions limited to authorized DevOps/DB admins.
- **Alerts:** Backup failure, snapshot missed, cluster unhealthy, storage thresholds.

### 3.2 Staging (required before DR tests)
- Automated backups enabled or equivalent snapshot capability.
- Isolated from production cluster/project.
- Used for restore drills and reconciliation validation.

## 4) Retention policy

| Backup type | Minimum retention | Recommended retention | Approval |
|---|---:|---:|---|
| PITR oplog/window (if supported) | 7 days | 7-30 days (tier/cost dependent) | Engineering + Product/Owner |
| Daily snapshots | 30 days | 30-90 days | Engineering + Product/Owner |
| Weekly snapshots | 12 weeks | 12-26 weeks | Engineering + Product/Owner |
| Monthly snapshots | 12 months | 12-24 months | Engineering + Compliance/Owner |

> Final retention must consider cost, compliance, and investigation needs. Do not reduce retention below approved minimums.

## 5) RPO / RTO policy

| Metric | Target | Condition |
|---|---:|---|
| RPO | <= 5 minutes | PITR enabled and verified |
| RPO fallback | <= 24 hours | Snapshot-only (temporary/non-prod only; prod exception requires approval) |
| RTO | <= 4 hours | Restore + repoint + integrity verification + smoke tests |

RPO/RTO must be validated by staged restore drills.

## 6) Security and handling
- Never expose production credentials, backup download links, or connection strings.
- Never restore into production by overwriting existing data.
- Use least-privilege access for backup/restore operations.
- All restore actions require change ticket/incident record and named approver.
- Audit log backup/restore access and actions where supported.
- If backups may contain PII/payment metadata, restrict access and follow data-handling policies.

## 7) Restore testing policy
- Conduct restore drill at least quarterly (and before first production go-live).
- Restore only to isolated staging environment.
- Verify data integrity and booking/payment reconciliation after every drill.
- Record: restore point, duration, issues, RPO/RTO achieved, corrective actions.

## 8) Backup limitations and dependencies
- Atlas backups do not capture Vercel/Redis/worker/payment-provider state.
- Restore success depends on Atlas feature availability, cluster size, and network/access configuration.
- Application-level corruption requires selecting a restore point before corruption.
- Redis idempotency/rate-limit data may be lost; critical idempotency must be persisted in MongoDB.
- Worker retries can duplicate side effects unless idempotency is implemented.
- Legal/compliance retention requirements may override minimums.

## 9) Prohibited actions
- No deletion of production backups/snapshots without approved retention review.
- No overwrite/restore directly into live production data paths.
- No use of production credentials in staging tests.
- No unlogged manual data edits during recovery except approved reconciliation with audit trail.

## 10) Ownership
- **Owner:** DevOps/Platform
- **Reviewers:** Backend Engineering, Security, Product/Owner
- **Review cadence:** Quarterly or after major architecture/infra change.