# Production Deployment Preparation (Vercel)

## Status
- **Status:** Prepared for deployment (NOT deployed)
- **Date:** 2026-12-17
- **Target:** Vercel (Next.js frontend + Express.js API serverless functions)
- **Approved architecture:** `docs/08-system-architecture.md`, `docs/14-deployment-guide.md`
- **Architecture changes:** None. This document does not silently change the approved architecture.

## 1) Approved architecture review (confirmed)
Reviewed `docs/08-system-architecture.md` and `docs/14-deployment-guide.md`. The following approved decisions are preserved:

- **Frontend:** Next.js + TypeScript deployed on Vercel.
- **API:** Express.js + TypeScript deployed as Vercel Serverless Functions (stateless handler/adapter pattern, no `app.listen()`).
- **Database:** MongoDB Atlas + Mongoose, replica-set deployment (transaction-capable).
- **Redis:** Managed Redis-compatible infrastructure where needed (serverless-compatible).
- **Workers:** Persistent background workers run on a separate always-on platform, **not** on Vercel Functions.
- **Environments:** Preview and Production isolated.
- **Security/ops:** env-var secrets, GitHub CI/CD, health checks, structured logging, error monitoring.

## 2) Production environment variables (configure in Vercel / worker platform)

> **Rules (mandatory):**
> - Never expose secrets in git, logs, tickets, or client-side code.
> - Never use development credentials in production.
> - Use separate Preview and Production values.
> - Only `NEXT_PUBLIC_*` variables may be exposed to the browser, and they must contain no secrets.
> - Validate all required env vars at startup (fail fast).

### 2.1 Vercel Project — Production environment (Frontend + API serverless)
Configure in: **Vercel Dashboard → Project → Settings → Environment Variables → Production**.

| Name | Purpose | Example / format (placeholder only) | Secret | Notes |
|---|---|---|---|---|
| `NODE_ENV` | Runtime mode | `production` | No | Set by runtime where applicable; keep explicit. |
| `APP_ENV` | Environment identifier | `production` | No | Used for guards/log tags. |
| `APP_URL` | Public frontend origin | `https://<your-production-domain>` | No | Used for redirects/CORS allowlist. |
| `API_BASE_URL` | API base URL | `https://<your-production-domain>/api` | No | Same-origin preferred on Vercel. |
| `CORS_ALLOWED_ORIGINS` | Allowed browser origins (comma-separated) | `https://<your-production-domain>` | No | No wildcard with credentials. |
| `MONGODB_URI` | MongoDB Atlas SRV connection string | `mongodb+srv://<prod-user>:<secret>@<cluster>.mongodb.net/?retryWrites=true&w=majority` | **Yes** | Production-only Atlas user; least privilege. |
| `MONGODB_DB_NAME` | Production DB name | `railway_ticket_prod` | No | Must not be preview/dev DB. |
| `REDIS_URL` | Managed Redis connection/token URL | `<provider-connection-string-or-rest-url>` | **Yes** | Use serverless-compatible provider (e.g. Upstash). |
| `JWT_ACCESS_SECRET` | Access token signing secret | `<generated-random-secret>` | **Yes** | Strong random (>= 32 bytes). Rotate via process. |
| `JWT_REFRESH_SECRET` | Refresh token signing secret | `<generated-random-secret>` | **Yes** | Separate from access secret. |
| `JWT_ACCESS_TTL` | Access token TTL | `15m` | No | Short-lived. |
| `JWT_REFRESH_TTL` | Refresh token TTL | `7d` | No | Per security policy. |
| `SESSION_COOKIE_NAME` | Auth cookie name (if cookie auth used) | `__Host-rtb-session` | No | Use `__Host-` prefix in production. |
| `SESSION_COOKIE_SECURE` | Secure cookie flag | `true` | No | Must be true in production. |
| `PAYMENT_WEBHOOK_SECRET` | Payment provider webhook signing secret | `<provider-webhook-secret>` | **Yes** | Required for webhook signature verification. |
| `SENTRY_DSN` | Sentry DSN | `<sentry-dsn>` | **Yes (treat as sensitive config)** | Separate project/env from preview. |
| `SENTRY_ENVIRONMENT` | Sentry environment tag | `production` | No |  |
| `LOG_LEVEL` | Log verbosity | `info` | No | Avoid `debug` in prod unless incident. |
| `RATE_LIMIT_WINDOW_MS` | Rate limit window | `60000` | No | Tune per endpoint. |
| `RATE_LIMIT_MAX` | Default rate limit max | `100` | No | Stricter on auth/booking. |

### 2.2 Vercel Project — Preview environment
Configure in: **Vercel Dashboard → Project → Settings → Environment Variables → Preview**.

- Use the same variable *names* but **different values**.
- `APP_ENV=preview`.
- `APP_URL` / `API_BASE_URL` = Vercel preview URL(s) or preview domain policy.
- `MONGODB_URI` / `MONGODB_DB_NAME` = isolated preview Atlas DB/user (never production).
- `REDIS_URL` = isolated preview Redis namespace/instance.
- Use preview/test payment webhook secrets and preview Sentry DSN/environment.
- Never point preview to production DB, production Redis, or production payment/live secrets.

### 2.3 Worker platform — Production environment (separate from Vercel)
Configure in worker platform secret manager (Railway/Render/Fly.io/ECS).

| Name | Purpose | Secret |
|---|---|---|
| `NODE_ENV=production` | Runtime mode | No |
| `APP_ENV=production` | Environment identifier | No |
| `MONGODB_URI` | Production Atlas URI (worker user) | Yes |
| `MONGODB_DB_NAME` | Production DB name | No |
| `REDIS_URL` | Production Redis | Yes |
| `QUEUE_NAME` / `QUEUE_PREFIX` | Queue namespace | No |
| `WORKER_CONCURRENCY` | Worker parallelism | No |
| `SENTRY_DSN` / `SENTRY_ENVIRONMENT` | Worker error monitoring | Yes/No |
| `LOG_LEVEL` | Log verbosity | No |
| Provider-specific secrets (email/SMS/payment as needed) | External integrations | Yes |

### 2.4 Secret handling rules
- Store secrets only in Vercel/worker/GitHub secret stores.
- Generate secrets with a cryptographically secure generator; never reuse dev secrets.
- Use least-privilege Atlas users per service/environment.
- Rotate secrets on leak, staff change, or scheduled rotation.
- Enable GitHub secret scanning and push protection.

## 3) Next.js deployment preparation (Vercel)

### Vercel project settings (to apply when code exists)
- **Framework preset:** Next.js
- **Root directory:** set to the Next.js app directory (confirm monorepo layout before configuring).
- **Install command:** `npm ci` (or pnpm/yarn equivalent with lockfile).
- **Build command:** `next build` (default).
- **Output:** Next.js default (no custom static export for this app).
- **Node.js version:** pin to project-supported LTS (set in Vercel and `package.json` engines).
- **Production branch:** `main` (or approved equivalent).

### Next.js production safeguards
- Use server components/server actions/API routes only with explicit auth/validation.
- Keep secrets server-side only; never prefix secrets with `NEXT_PUBLIC_`.
- Configure image domains/remote patterns allowlist.
- Enable strict TypeScript and lint in CI.
- Set security headers (see section 6).

## 4) Express API deployment preparation (Vercel serverless, approved architecture)

### Required pattern (no architecture change)
- Express app is defined in a shared module (e.g. `src/server/app.ts`) and exports the app.
- Vercel function entrypoint (e.g. `api/index.ts` or `api/[...path].ts`) wraps the app with a serverless adapter and exports the handler.
- **No `app.listen()`** in Vercel entrypoint.
- No in-memory sessions, no in-process queues, no background loops.
- MongoDB/Redis clients are cached in module/global scope for warm invocations.

### Vercel routing/config (template to apply when code exists)
Example `vercel.json` (template only; adjust to actual repo layout):

```json
{
  "version": 2,
  "routes": [
    { "src": "/api/(.*)", "dest": "/api/index.ts" }
  ],
  "functions": {
    "api/index.ts": {
      "maxDuration": 30,
      "memory": 1024
    }
  }
}
```

> Adjust `maxDuration`/`memory` to Vercel plan limits and measured needs. Keep heavy work off the API.

### API production safeguards
- Validate all input (schema-based).
- Centralized error handler (no stack traces/secrets to clients).
- Auth/RBAC middleware on protected routes.
- Rate limiting on auth/booking/search endpoints.
- Idempotency for booking/payment mutation endpoints.
- Webhook signature verification + idempotent event processing.
- Request ID/correlation ID propagation.

## 5) MongoDB Atlas secure configuration

### Cluster / security
- Create **production** Atlas project/cluster (replica set, transaction-capable). Recommended: M10+ dedicated 3-node replica set.
- Create separate **preview** cluster or isolated project/database with separate credentials.
- Enable TLS (default), automated backups, and alerts.
- Enable auditing/monitoring as available for tier.

### Database users (least privilege)
- `rtb_prod_api`: readWrite on `railway_ticket_prod` only.
- `rtb_prod_worker`: readWrite on `railway_ticket_prod` only (separate user/credentials).
- `rtb_preview_api` / `rtb_preview_worker`: scoped to preview DB only.
- No admin/root credentials in app runtime.

### Network access
- Use a Vercel-compatible secure Atlas connectivity strategy (Atlas/Vercel integration, peering/private endpoint, or approved controlled access strategy).
- Do not use broad `0.0.0.0/0` permanently for production except as a time-boxed emergency measure with documented approval.
- Verify connectivity from Vercel and worker platform before go-live.

### Transaction verification (required before deploy)
MongoDB transactions require a replica set. Verify:

1. Atlas cluster topology is replica set (not standalone).
2. Connection string uses Atlas SRV and connects to replica set.
3. Application uses Mongoose/MongoDB sessions for transaction flows.
4. Run a staging smoke test:
   - start session -> `withTransaction()` -> write booking + seat update -> commit.
   - simulate conflict/transient error -> confirm retry behavior.
   - confirm rollback on forced failure (no partial writes).
5. Confirm index/unique constraints used by booking idempotency exist.

**Blocker if not verified:** do not enable production booking traffic until transaction smoke test passes.

## 6) CORS, domains, and HTTPS

### Domains
- Production frontend/API domain: `https://<your-production-domain>` (apex or `www` as chosen).
- Configure domain in Vercel Project → Domains.
- Redirect HTTP to HTTPS (Vercel default) and canonicalize www/apex.
- Preview URLs: Vercel-generated preview domains.

### CORS
- Allowlist only known origins:
  - Production: `https://<your-production-domain>` (and canonical variant if needed).
  - Preview: controlled preview origin pattern or explicit preview domain(s).
- Do **not** use `*` when credentials/cookies are used.
- Allow only required methods/headers.
- Set `Vary: Origin`.
- Prefer same-origin `/api` on Vercel to minimize CORS surface.

### HTTPS / security headers
- HTTPS enforced by Vercel; ensure HSTS is active for production domain.
- Configure headers (Next.js headers/Vercel config/middleware) including:
  - `Strict-Transport-Security` (production only, preload after validation)
  - `Content-Security-Policy` (app-specific; start restrictive)
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy` (minimal)
  - Frame protection (`frame-ancestors` in CSP / `X-Frame-Options` as appropriate)
- Cookies (if used): `Secure`, `HttpOnly`, `SameSite=Lax` (or `Strict` where possible), `__Host-` prefix.

## 7) GitHub CI/CD setup

### CI (GitHub Actions) — required checks before merge/deploy
Create workflows (when code exists) under `.github/workflows/`:

- `ci.yml` (PR + push to main):
  - checkout
  - setup Node (LTS) + cache
  - `npm ci`
  - lint
  - typecheck (`tsc --noEmit`)
  - tests
  - build
- `security.yml` (PR/schedule):
  - dependency audit (npm audit/OSV)
  - secret scanning (GitHub native + gitleaks optional)
  - optional CodeQL/SAST

### CD
- **Vercel Git Integration:** connect GitHub repo; Preview deploys on PRs; Production deploy on merge to `main`.
- **Required status checks:** CI must pass before merge.
- **Worker CD:** separate GitHub Actions workflow or platform Git deploy for worker service (on `main`/release tag).
- **Migrations/indexes:** controlled, idempotent release step (manual approval or protected workflow).

### GitHub protections
- Protect `main` branch (PR required, reviews required, status checks required).
- Restrict who can change production env/secrets.
- Use GitHub Environments for `production` with required reviewers for sensitive deploy steps.

## 8) Production logging and error monitoring

### Logging
- Structured JSON logs to stdout/stderr (Vercel/worker platform capture).
- Fields: `timestamp`, `level`, `service`, `env`, `requestId`, `route`, `method`, `statusCode`, `durationMs`, `errorCode`.
- Redact secrets/PII: never log passwords, tokens, cookies, `Authorization` headers, webhook signatures, full payment payloads, or DB URI credentials.
- Set `LOG_LEVEL=info` in production.

### Error monitoring (Sentry or equivalent)
- Configure separate Sentry projects or environments for frontend, API, and worker.
- Enable source maps/upload in CI build (server-side token stored as secret).
- Tag events with `environment`, `release`, `service`, `requestId`.
- Scrub sensitive data in Sentry SDK (`beforeSend`, breadcrumb/header scrubbing).
- Alerts: unhandled exceptions, API 5xx spikes, webhook verification failures, worker crashes, booking/payment failures.

### Health checks
- `GET /api/health` — liveness (minimal, no secrets).
- `GET /api/health/ready` — readiness (DB/Redis checks, minimal response, protected or rate-limited).
- Worker heartbeat/health check on worker platform.

## 9) Database backups and recovery strategy (verify)

### Atlas backups
- Enable automated backups on production cluster (Continuous Cloud Backup/PITR as tier allows; at minimum scheduled backups).
- Set backup retention per business/compliance requirement.
- Enable Atlas alerts (disk, CPU, connections, replication lag, backup failures).

### Recovery strategy
- Define **RPO/RTO** (recommended to confirm with stakeholders; example starting point: RPO <= 15 min with PITR, RTO <= 1 hour).
- Document restore procedure:
  1. Identify incident window and target restore point.
  2. Restore to a new cluster/snapshot target (do not overwrite blindly).
  3. Validate data integrity (bookings/payments/users counts, recent transactions).
  4. Repoint app/worker via env var change and controlled redeploy.
  5. Reconcile in-flight payments/bookings.
- Run a restore drill in staging/preview before production go-live.
- Backup/restore verification is a **go-live blocker**.

## 10) Deployment and rollback documentation
- Deployment steps: see `docs/14-deployment-guide.md` (runbook) and `docs/production-checklist.md`.
- Rollback strategy:
  - **Vercel:** promote previous successful deployment to production (instant rollback for frontend/API functions).
  - **Worker:** redeploy previous known-good image/commit.
  - **DB migrations:** forward-only where possible; for destructive changes, use expand/contract and backup/PITR restore plan.
  - **Config rollback:** keep audited env var change history; revert to last known-good values.
- Incident rule: if booking/payment integrity is uncertain, pause new bookings, preserve logs, reconcile before reopening.

## Blockers (must be resolved before deployment)

| ID | Blocker | Why it blocks | Owner/action |
|---|---|---|---|
| B1 | No application code in workspace | Cannot configure/build/deploy/test Next.js/Express/Mongoose app | Implement app per approved architecture |
| B2 | No Vercel project connected | Cannot set real env vars/domains/deployments | Create Vercel project and connect GitHub repo |
| B3 | No MongoDB Atlas production cluster provisioned | No secure DB, no transaction verification | Provision Atlas replica-set cluster + users + network access |
| B4 | MongoDB transaction support not verified by smoke test | Booking integrity requirement not proven | Run transaction smoke test on replica set |
| B5 | Redis provider not selected/provisioned | Rate limiting/idempotency/caching design incomplete | Select Upstash/Vercel Redis/Redis Cloud and provision |
| B6 | Worker platform not selected/provisioned | Background jobs cannot run on Vercel per architecture | Select Railway/Render/Fly.io/ECS and provision worker |
| B7 | No GitHub Actions workflows / branch protection | No CI/CD gate or automated quality checks | Add workflows and branch protection |
| B8 | No Sentry/log sink configured | Production errors/logs not observable | Create Sentry projects and alerting |
| B9 | No domain/DNS/HTTPS certificate validation | Public production endpoint not ready | Configure domain in Vercel and DNS |
| B10 | No backup restore drill / RPO-RTO approval | Recovery unproven | Run restore drill and approve RPO/RTO |
| B11 | Auth/RBAC/validation/webhook security not implemented | Critical security findings from audit unresolved | Implement controls from `docs/security-performance-audit.md` |

## Approval gate
Do **not** deploy to production until all blockers are resolved or explicitly accepted with documented risk sign-off. 
