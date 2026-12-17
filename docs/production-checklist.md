# Production Checklist — Railway Ticket Booking System

## Status
- **Purpose:** Pre-deployment production readiness checklist
- **Date:** 2026-12-17
- **Deployment:** NOT performed
- **Approved architecture:** `docs/08-system-architecture.md`, `docs/14-deployment-guide.md` (no silent changes)

Use this checklist before any production deployment. Mark each item ✅ only with evidence (screenshot/link/ticket/runbook output). Do not mark ✅ for assumed configuration.

---

## A. Architecture & scope
- [ ] Approved architecture reviewed (`docs/08-system-architecture.md`, `docs/14-deployment-guide.md`).
- [ ] No silent architecture changes introduced.
- [ ] Deployment target confirmed: Next.js + Express API on Vercel; persistent workers on separate platform.
- [ ] Repo structure confirmed (single app vs monorepo) and Vercel root directory set.
- [ ] Security/performance audit reviewed (`docs/security-performance-audit.md`) and critical blockers addressed.

## B. Code readiness (blocker until implemented)
- [ ] Next.js + TypeScript app builds successfully.
- [ ] Express.js + TypeScript API builds successfully.
- [ ] Express API uses Vercel serverless handler/adapter pattern (no `app.listen()` in Vercel runtime).
- [ ] No background worker/queue consumer runs inside Vercel Functions.
- [ ] Lint/typecheck/tests pass in CI.
- [ ] Dependency lockfile committed; dependency audit reviewed.

## C. Environment variables & secrets
- [ ] All production secrets stored in Vercel/worker platform secret stores (not in git).
- [ ] No development credentials used in production.
- [ ] No secrets prefixed with `NEXT_PUBLIC_`.
- [ ] Preview and Production env vars are separate and scoped correctly.
- [ ] Required vars configured (Production): `APP_ENV`, `APP_URL`, `API_BASE_URL`, `CORS_ALLOWED_ORIGINS`, `MONGODB_URI`, `MONGODB_DB_NAME`, `REDIS_URL`, auth secrets, `PAYMENT_WEBHOOK_SECRET`, `SENTRY_DSN`, `LOG_LEVEL`.
- [ ] Required vars configured (Preview): same names, isolated non-production values.
- [ ] Worker env vars configured on separate worker platform.
- [ ] Startup env validation fails fast on missing/invalid config.
- [ ] Secret rotation/access process documented.

## D. MongoDB Atlas (secure)
- [ ] Production Atlas cluster provisioned as **replica set** (transaction-capable).
- [ ] Preview DB isolated from production (separate DB/cluster and credentials).
- [ ] Least-privilege DB users created per environment/service.
- [ ] Network access configured using approved Vercel-compatible secure strategy (no permanent `0.0.0.0/0`).
- [ ] TLS enabled (default).
- [ ] Atlas alerts enabled (connections, CPU, disk, replication, backup failures).
- [ ] Indexes/migration plan prepared and tested.

## E. MongoDB transactions (required)
- [ ] Replica-set topology verified.
- [ ] Transaction smoke test passed on staging/preview replica set:
  - [ ] commit path (booking + seat update atomic)
  - [ ] rollback path (forced failure leaves no partial write)
  - [ ] transient transaction retry path
- [ ] Booking code uses session/transaction boundaries for multi-document invariants.
- [ ] Unique indexes support idempotency/double-booking prevention.

## F. Vercel deployment preparation
- [ ] Vercel project created and connected to GitHub repo.
- [ ] Framework preset: Next.js.
- [ ] Root/build/install commands verified.
- [ ] Node.js version pinned.
- [ ] Production branch configured (`main` or approved).
- [ ] API routes/rewrites configured for Express serverless entrypoint.
- [ ] Function limits reviewed (duration/memory/bundle) for API handlers.
- [ ] No persistent worker process configured as a Vercel Function.

## G. Domains, CORS, HTTPS
- [ ] Production domain configured in Vercel.
- [ ] DNS records verified.
- [ ] HTTPS active; HTTP redirects to HTTPS.
- [ ] Canonical domain redirect configured (www/apex decision).
- [ ] CORS allowlist configured for production origins only (no wildcard with credentials).
- [ ] Preview CORS/origins restricted appropriately.
- [ ] Security headers configured (CSP, HSTS, nosniff, referrer policy, frame protection, permissions policy).
- [ ] Cookies (if used) set `Secure`, `HttpOnly`, `SameSite`, and appropriate prefix.

## H. GitHub CI/CD
- [ ] GitHub Actions CI workflow exists (lint, typecheck, tests, build).
- [ ] Security workflow exists (dependency audit/secret scanning/SAST as applicable).
- [ ] Vercel Git integration enabled (Preview on PR, Production on main).
- [ ] Branch protection enabled on `main` (PR + required checks + review).
- [ ] GitHub Environment protection configured for production.
- [ ] Worker deployment workflow/platform deploy configured separately.

## I. Logging, monitoring, health checks
- [ ] Structured JSON logging enabled in API and worker.
- [ ] Log redaction confirmed (no secrets/tokens/PII/payment raw payloads).
- [ ] Sentry (or equivalent) configured for frontend, API, and worker.
- [ ] Sentry alert rules configured (5xx spikes, unhandled errors, worker crashes, webhook failures).
- [ ] `GET /api/health` liveness endpoint implemented (minimal response).
- [ ] `GET /api/health/ready` readiness endpoint implemented (DB/Redis checks, safe response).
- [ ] Worker health check/heartbeat configured.

## J. Backups and recovery
- [ ] Atlas automated backups enabled (PITR/snapshots per tier).
- [ ] Backup retention configured.
- [ ] RPO/RTO defined and approved.
- [ ] Restore runbook documented.
- [ ] Restore drill completed on non-production environment.
- [ ] Post-restore data integrity verification steps defined (bookings/payments reconciliation).

## K. Security & performance controls (from audit)
- [ ] Auth model implemented (secure password hashing, token/session lifecycle, logout/revocation/reset).
- [ ] RBAC enforced server-side with ownership checks.
- [ ] Schema validation on all API inputs.
- [ ] Rate limiting enabled (auth/booking/search especially).
- [ ] MongoDB query safety enforced (no operator injection/raw query objects).
- [ ] Booking concurrency control implemented (transaction + unique constraints + conflict handling + idempotency).
- [ ] Payment webhook signature verification and idempotent processing implemented.
- [ ] CSRF protection applied where cookie auth is used.
- [ ] XSS protections/CSP/output encoding verified.
- [ ] Load test completed for booking concurrency and API/DB connection behavior.

## L. Deployment & rollback
- [ ] Deployment runbook reviewed (`docs/14-deployment-guide.md`, `docs/deployment.md`).
- [ ] Rollback plan verified (Vercel previous deployment promote, worker rollback, env rollback).
- [ ] Migration rollback/forward-fix plan documented.
- [ ] On-call/incident contacts and escalation path confirmed.
- [ ] "Pause bookings" operational switch/procedure defined for payment/data-integrity incidents.

## Go/No-Go
- [ ] **GO:** All blockers resolved, evidence attached, approvals recorded.
- [ ] **NO-GO:** Any blocker unresolved (especially B1-B5, B8, B11 in `docs/deployment.md`).

**Sign-off (to complete when ready):**
- Engineering: ____________________
- Security: ____________________
- DevOps: ____________________
- Product/Owner: ____________________
- Date: ____________________