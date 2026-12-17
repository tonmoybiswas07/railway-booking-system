# 14. Deployment Guide

## Status
- **Document status:** Approved deployment guide (updated)
- **Deployment target:** Vercel
- **Last updated:** 2026-12-17
- **Scope:** Deployment planning/configuration guidance only. No deployment implementation is performed by this document.

## Purpose
This guide describes how the Railway Ticket System will be deployed to Vercel with MongoDB Atlas and managed Redis, while keeping persistent background workers separate from Vercel Functions.

## Preserved approved architectural decisions
This guide preserves the approved baseline decisions:

- Next.js frontend.
- Express.js API.
- MongoDB as the primary database (MongoDB Atlas in production).
- Redis-compatible managed infrastructure where needed.
- Booking-critical operations use MongoDB replica-set transactions.
- Persistent/background work runs outside the request/response path.
- Secrets are environment-variable managed; no secrets committed.
- Preview and production environments are separated.
- Health checks, logging, and error monitoring are required.

> **Note:** No prior deployment guide existed in this workspace. This document establishes the Vercel deployment baseline.

## Deployment architecture summary

| Component | Deployment target | Runtime model |
|---|---|---|
| Next.js frontend | Vercel | Vercel Next.js runtime |
| Express.js API | Vercel | Serverless Functions (Express adapter/handler) |
| MongoDB | MongoDB Atlas | Managed replica set (transaction-capable) |
| Redis | Managed Redis (Upstash / Vercel Marketplace Redis / Redis Cloud) | Managed, serverless-compatible access |
| Background workers | Separate platform (Railway/Render/Fly.io/ECS/etc.) | Always-on worker process(es) |
| CI/CD | GitHub + GitHub Actions + Vercel Git Integration | PR previews, gated production deploys |

## Prerequisites
- GitHub repository with the application source.
- Vercel account/team with access to the GitHub repo.
- MongoDB Atlas organization/project with permission to create clusters and DB users.
- Managed Redis provider account (or Vercel Marketplace Redis).
- Separate worker hosting platform account (Railway/Render/Fly.io/ECS or equivalent).
- Sentry (or equivalent) project for error monitoring.
- Domain/DNS access (for production custom domain).

## 1) MongoDB Atlas setup (production database)

### Cluster
1. Create an Atlas project for the Railway Ticket System.
2. Create a cluster configured as a **replica set** (required for transactions).
   - Production recommendation: dedicated M10+ (or higher) 3-node replica set.
   - Non-production/preview: smaller tier is acceptable, but must still support replica-set transactions if transactional flows are tested.
3. Enable automated backups and appropriate alerts.

### Database access
1. Create least-privilege database users per environment/service:
   - `app_prod` (API/worker production)
   - `app_preview` (preview)
   - optional read-only/ops users as needed.
2. Store credentials only in secret managers (Vercel env vars / worker platform secrets / GitHub Actions secrets).

### Network access
1. Configure Atlas network access using a supported secure strategy for Vercel serverless egress.
2. Prefer Vercel-MongoDB Atlas integration / private networking / peering where available.
3. If IP allowlisting is used, document and review the egress IP strategy carefully (Vercel serverless IPs can be dynamic).
4. Require TLS (Atlas default).

### Transactions
- Ensure application code uses MongoDB sessions and transaction APIs only against the replica-set deployment.
- Implement bounded retry for transient transaction errors (`TransientTransactionError` / commit retry patterns).
- Keep transactions short and avoid external network calls inside transactions.

### Indexes/migrations
- Define indexes in code/migration scripts.
- Run index/migration steps as a controlled release step (CI job or one-off admin task) against the target environment.

## 2) Redis-compatible managed infrastructure

1. Provision a managed Redis-compatible instance (recommended: Upstash for serverless-friendly HTTP access, or Vercel Marketplace Redis).
2. Create separate credentials/databases/namespaces for preview and production.
3. Configure:
   - `REDIS_URL` or provider-specific token/REST URL.
   - TLS enabled.
4. Use Redis for:
   - caching,
   - rate limiting,
   - idempotency/short-lived coordination,
   - lightweight queue metadata (if used).
5. Do not store durable system-of-record data in Redis.

## 3) Next.js frontend deployment (Vercel)

1. Create a Vercel project connected to the GitHub repository.
2. Set framework preset to Next.js.
3. Configure:
   - Root directory (if monorepo).
   - Build command / output settings (Vercel defaults are preferred for Next.js).
   - Node.js version aligned with project.
4. Configure environment variables for Preview and Production.
5. Assign production domain.
6. Confirm preview deployments are enabled for pull requests.

## 4) Express.js API on Vercel Serverless Functions

### Design requirement
The Express app must run as a serverless function handler, not a standalone listening server.

### Required design pattern
- **App module:** Express app (middleware/routes) is created and exported from a shared module (e.g. `src/app.ts`).
- **Serverless entrypoint:** A Vercel function entrypoint (e.g. `api/index.ts` or catch-all `api/[...path].ts`) wraps the Express app using a serverless adapter and exports the handler.
- **No `listen()`:** Do not start an HTTP listener in Vercel runtime.
- **Stateless handlers:** No in-memory sessions, no global mutable request state, no in-process background jobs.
- **Connection reuse:** MongoDB and Redis clients must be cached on the module/global scope to reuse warm connections.
- **Route base path:** Align Express routes with Vercel function path/rewrites (e.g. `/api/*`).

### Vercel configuration
- Configure `vercel.json` rewrites/routes as needed to route `/api/*` to the serverless Express entrypoint.
- Set function runtime options (region, max duration, memory) within plan limits.
- Keep bundle size small (externalize/avoid unnecessary dependencies).

### Local development
- Use local Node dev server for Express and/or `vercel dev` to emulate Vercel routing.
- Ensure parity for env vars and API base paths.

## 5) Persistent background workers (separate platform)

Persistent workers **must not** run on Vercel Functions.

1. Select an always-on worker platform (Railway, Render, Fly.io, AWS ECS/Fargate, etc.).
2. Deploy the worker as a separate service/process from the same repo (or a dedicated worker package).
3. Provide worker environment variables (MongoDB, Redis, queue config, monitoring).
4. Run one or more worker processes/replicas depending on load.
5. Configure platform health checks/restart policy.
6. Implement idempotent job handlers and retry/dead-letter handling.

### Worker responsibilities
- Queue consumers.
- Notification/ticket delivery.
- Scheduled/reconciliation jobs.
- Long-running exports/reports.
- Any task that risks exceeding Vercel function timeout/memory.

### Scheduling
- If Vercel Cron is used, it should only trigger a lightweight serverless endpoint that enqueues work.
- The actual scheduled work must be performed by the separate worker when it is long-running or requires persistence.

## 6) Environment variables (secure configuration)

Configure variables in Vercel (Preview/Production) and the worker platform. Never commit `.env` secrets.

| Variable | Purpose | Where | Secret |
|---|---|---|---|
| `NODE_ENV` | Runtime mode (`production`) | Vercel, Worker | No |
| `APP_ENV` | Environment name (`preview`/`production`) | Vercel, Worker | No |
| `APP_URL` | Public frontend URL | Vercel | No |
| `API_BASE_URL` | API base URL used by frontend/server | Vercel | No |
| `MONGODB_URI` | MongoDB Atlas SRV connection string | Vercel, Worker | Yes |
| `MONGODB_DB_NAME` | Database name | Vercel, Worker | No |
| `REDIS_URL` / provider tokens | Redis connection/config | Vercel, Worker | Yes |
| `JWT_SECRET` / auth secrets | Auth signing/encryption secrets | Vercel, Worker (if needed) | Yes |
| `SENTRY_DSN` | Error monitoring DSN | Vercel, Worker | Usually treated as secret/config |
| `LOG_LEVEL` | Logging verbosity | Vercel, Worker | No |
| `QUEUE_NAME` / `QUEUE_PREFIX` | Job queue namespace | Vercel, Worker | No |
| `WORKER_CONCURRENCY` | Worker parallelism | Worker | No |

### Environment variable rules
- Use Vercel Environment Variables scoped to **Preview** and **Production** appropriately.
- Use distinct MongoDB/Redis credentials/resources per environment.
- Rotate secrets on compromise or staff/process changes.
- Limit access to production secrets.

## 7) Preview and production environments

### Preview
- Trigger: pull requests / non-production branches (per Vercel Git integration).
- Uses Preview-scoped env vars.
- Must point to isolated preview/staging MongoDB and Redis (never production).
- Safe for QA/review; may use seeded/sanitized data.

### Production
- Trigger: merge to production branch (e.g. `main`) after CI passes.
- Uses Production-scoped env vars.
- Uses production Atlas cluster and production Redis.
- Custom domain and monitoring enabled.

### Promotion flow
1. PR opened -> GitHub Actions CI runs.
2. Vercel creates Preview deployment.
3. PR reviewed and merged.
4. Vercel deploys Production.
5. Worker deploy pipeline deploys worker (if affected).

## 8) GitHub-based CI/CD

### CI (GitHub Actions)
Create workflows to run on pull requests and main branch:
- Install dependencies (locked).
- Lint.
- Type check (if TypeScript).
- Unit/integration tests.
- Build verification (Next.js/API build as applicable).
- Optional: security audit / secret scanning.

### CD
- **Vercel Git Integration:** connects GitHub repo for automatic Preview and Production deployments.
- **Production gate:** require passing GitHub Actions checks before merge/deploy.
- **Worker CD:** GitHub Actions workflow or platform Git deploy for the worker service.
- **Migrations/indexes:** run as a controlled, idempotent release step.

### Branch protection (recommended)
- Protect `main`.
- Require PR review and passing status checks.
- Restrict direct production secret changes.

## 9) Health checks, logging, and error monitoring

### Health checks
- `GET /api/health` (liveness): lightweight response confirming function is running.
- `GET /api/health/ready` (readiness): verifies MongoDB connectivity; verifies Redis when Redis is required for request handling.
- Worker health:
  - platform HTTP/command health check if supported,
  - heartbeat timestamp in logs/DB,
  - queue processing liveness metric.

Health endpoints must not expose secrets or sensitive internal details.

### Logging
- Structured JSON logs (timestamp, level, service, env, requestId/correlationId, route, duration, error).
- Vercel Functions: log to stdout/stderr for Vercel log capture.
- Worker: log to stdout/stderr for platform log capture.
- Forward logs to a centralized sink (Datadog/Logtail/Axiom/etc.) if retention/search requirements exceed platform defaults.

### Error monitoring
- Integrate Sentry (or equivalent) in:
  - Next.js frontend (client + server runtime as applicable),
  - Express API serverless handlers,
  - Worker process.
- Capture unhandled exceptions, transaction/job failures, and context tags (env, release, requestId).
- Configure alerts for error spikes, function failures, and worker crashes.

## 10) Deployment runbook (high level)

1. Provision MongoDB Atlas replica-set cluster and Redis.
2. Create Vercel project and connect GitHub repo.
3. Configure Preview/Production env vars in Vercel.
4. Configure Vercel build/runtime settings and API rewrites.
5. Deploy worker service on separate platform with env vars and health checks.
6. Configure GitHub Actions CI checks and branch protection.
7. Verify preview deployment with isolated preview resources.
8. Run migration/index setup against production (controlled step).
9. Promote to production.
10. Verify health endpoints, logs, error monitoring, and a smoke-test booking flow.

## 11) Limitations and scaling considerations

### Vercel serverless limitations
- **Cold starts:** first requests may be slower, especially with large bundles.
- **Execution timeout:** long operations can exceed function max duration; move to workers.
- **Statelessness:** no persistent memory/filesystem guarantees across invocations.
- **Concurrency/connection pressure:** many function instances can open many DB/Redis connections.
- **Payload/response limits:** large uploads/downloads and big responses may fail.
- **Bundle size limits:** keep API dependencies minimal.

### Scaling guidance
- **Frontend/API:** scale automatically with Vercel; optimize with caching, pagination, and small handlers.
- **MongoDB Atlas:** scale tier/IOPS/storage; add indexes; use transactions narrowly; consider read scaling/sharding only when justified.
- **Redis:** scale plan/cluster; set TTLs and eviction policies; monitor memory.
- **Workers:** scale horizontally (more replicas) and/or increase concurrency; use idempotent jobs.
- **Hot paths:** protect booking/search endpoints with rate limiting, query optimization, and cache where safe.

### Operational safeguards
- Use timeouts/retries with backoff for external calls.
- Use idempotency keys for booking/payment-related POST operations.
- Add dead-letter handling and alerting for failed jobs.
- Monitor Atlas connections, slow queries, and transaction contention.

## 12) Incompatibilities and required mitigations

| Incompatibility / risk | Impact | Required mitigation |
|---|---|---|
| Express designed as long-lived server | `listen()`/persistent state breaks on Vercel | Export Express via serverless handler adapter; no in-process listeners/state |
| Persistent workers on Vercel Functions | Consumers stop when function ends; unreliable jobs | Run workers on separate always-on platform |
| Serverless DB connection storms | Atlas connection exhaustion | Cache Mongo client globally; limit pool size; monitor connections |
| MongoDB transactions without replica set | Transactions fail | Use Atlas replica-set cluster; test transaction flows in preview/staging |
| Dynamic Vercel egress IPs vs Atlas IP allowlist | DB connectivity failures/risky config | Use Atlas/Vercel integration, peering/private endpoint, or approved network strategy |
| Long-running API tasks | Timeouts on Vercel | Offload to worker/queue; return 202/job status pattern |
| Shared env vars across preview/prod | Preview can mutate production data | Separate Preview/Production env var sets and isolated data stores |
| Cron in serverless runtime | Long cron jobs exceed limits | Vercel Cron only triggers enqueue; worker performs job |
| Local Node runtime differs from Vercel | "Works locally" drift | Use `vercel dev` and CI build checks; test serverless entrypoint |

## 13) Implementation note
Deployment is **not** implemented yet. This document is the approved target architecture/guide for a future implementation pass. Before implementation, confirm:
- chosen worker platform,
- chosen Redis provider,
- Atlas network access strategy for Vercel,
- final repo structure (single app vs monorepo) and Vercel project layout.
