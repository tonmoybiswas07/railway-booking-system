# 08. System Architecture

## Status
- **Document status:** Approved deployment architecture (updated)
- **Deployment target:** Vercel (frontend + API serverless)
- **Last updated:** 2026-12-17

## Purpose
This document defines the production deployment architecture for the Railway Ticket System. It preserves the approved architectural decisions already in effect and updates the deployment model to target Vercel.

## Preserved approved architectural decisions (baseline)
The following decisions are treated as approved baseline decisions and are preserved by this update:

1. **Application shape:** A web frontend backed by an HTTP API.
2. **Frontend framework:** Next.js.
3. **Backend API framework:** Express.js.
4. **Primary database:** MongoDB.
5. **Caching / ephemeral coordination:** Redis-compatible infrastructure where needed (for caching, rate-limit support, short-lived coordination, and queue-adjacent metadata as applicable).
6. **Transactional integrity:** Booking/payment-critical operations must use MongoDB transactions on a replica-set-capable deployment.
7. **Background processing:** Long-running or asynchronous work runs outside the request/response path.
8. **Security:** Secrets and environment-specific configuration are supplied via environment variables; secrets are never committed to source control.
9. **Environments:** Separate preview and production environments with isolated configuration.
10. **Operational readiness:** Health checks, structured logging, and error monitoring are required for production.

> **Note:** No prior `docs/08-system-architecture.md` or `docs/14-deployment-guide.md` existed in this workspace at the time of this update. This document establishes the baseline and records the Vercel-targeted deployment decisions. Any future existing approved decisions must be reconciled against this document before changes are made.

## High-level architecture

```text
                        +-----------------------------+
                        |        GitHub Repository    |
                        |  (main / PR branches)       |
                        +--------------+--------------+
                                       |
                                       | CI/CD (GitHub Actions + Vercel Git Integration)
                                       v
+--------------------+      +-----------------------------+      +----------------------+
|   End Users /      | ---> |        Vercel Platform      | ---> |   MongoDB Atlas      |
|   Browsers         |      |                             |      | (Replica Set / Txn)  |
+--------------------+      |  - Next.js Frontend         |      +----------------------+
                            |  - Express API (Serverless  |
                            |    Functions adapter)       |      +----------------------+
                            |  - Preview + Production     | ---> | Managed Redis        |
                            +--------------+--------------+      | (e.g. Upstash/Redis  |
                                           |                     |  Cloud, Vercel KV)   |
                                           | async jobs /          +----------------------+
                                           | queues / webhooks
                                           v
                            +-----------------------------+
                            | Separate Worker Platform    |
                            | (Railway/Render/Fly.io/     |
                            |  ECS/etc., always-on)       |
                            | - Job consumers/workers     |
                            | - Schedulers/cron (if any)  |
                            | - Long-running tasks        |
                            +-----------------------------+
                                           |
                                           +------------------> MongoDB Atlas / Redis
```

## Component responsibilities

### 1. Next.js frontend (Vercel)
- Deployed as a Vercel project (Next.js runtime).
- Serves the user-facing UI, static assets, and any Next.js server-rendered pages/routes used by the frontend.
- Uses environment variables for API base URL and public runtime configuration (`NEXT_PUBLIC_*` only for non-secret values).
- Preview deployments are created automatically for pull requests/branches (per Vercel/GitHub integration configuration).

### 2. Express.js API (Vercel Serverless Functions)
- The Express application is deployed as Vercel Serverless Functions, not as a long-lived Node server.
- Design pattern:
  - Keep the Express app definition in a shared module (routes, middleware, services).
  - Expose a Vercel-compatible handler entrypoint (e.g. `api/[...path].ts` or `api/index.ts`) that forwards requests to the Express app via a serverless adapter (such as `serverless-http`) or an equivalent request/response bridge.
  - Do **not** call `app.listen()` in the Vercel entrypoint.
  - Keep handlers stateless; no in-memory session state or in-process job queues.
- API responsibilities: authentication/authorization, ticket search/booking flows, payments/order orchestration, admin operations, validation, and data access.
- Serverless constraints must be respected (execution time, cold starts, statelessness, payload/response limits).

### 3. MongoDB Atlas (production database)
- Managed MongoDB Atlas cluster is the system of record.
- **Replica set is required** to support multi-document ACID transactions.
- Recommended production configuration: dedicated Atlas cluster (M10+ or equivalent) with a 3-node replica set, automated backups, and appropriate network access controls.
- Use MongoDB transactions for booking-critical operations that must be atomic (for example: seat reservation + booking record + payment state transition), with explicit retry handling for transient transaction errors.
- Connection management must use a singleton/cached client pattern to reuse connections across warm serverless invocations.

### 4. Managed Redis-compatible infrastructure
- Used only where needed (e.g. caching, rate limiting, idempotency keys, short-lived locks, queue metadata).
- Preferred serverless-friendly option for Vercel: Upstash Redis (HTTP/REST compatible) or Vercel Marketplace Redis offering; Redis Cloud is acceptable if connection model is handled safely.
- Connection/access pattern must be compatible with serverless execution (short-lived connections or HTTP-based client).
- Redis is not the system of record; all durable business data remains in MongoDB.

### 5. Persistent background workers (separate from Vercel)
- Workers run on a separate always-on platform (e.g. Railway, Render, Fly.io, AWS ECS/Fargate, or equivalent).
- Responsibilities: queue consumers, email/notification dispatch, scheduled jobs, reconciliation, report generation, and any task exceeding Vercel function limits.
- Workers share the same codebase/contracts where practical but are deployed as a separate process/service.
- Workers connect to the same MongoDB Atlas and Redis infrastructure using worker-specific environment variables/credentials.
- Vercel functions may enqueue jobs (by writing to MongoDB/Redis/queue provider) but must not host persistent consumers.

## Request and data flows

### Synchronous user request
1. User browser loads Next.js frontend from Vercel.
2. Frontend calls Express API endpoint on Vercel (same domain via rewrite or configured API domain).
3. API handler validates request, authenticates/authorizes, reads/writes MongoDB Atlas (and Redis where needed).
4. API returns response within serverless timeout limits.

### Transactional booking flow (example)
1. API receives booking request.
2. API starts a MongoDB session/transaction (replica set required).
3. API validates availability, reserves seats, creates/updates booking and payment-related records atomically.
4. Transaction commits; on transient transaction error, retry with bounded backoff per MongoDB guidance.
5. API enqueues follow-up work (notification/ticket issuance) for the worker service.
6. API returns confirmation.

### Asynchronous background flow
1. API enqueues a job/message (MongoDB-backed job record or Redis/queue).
2. Worker process polls/consumes the job.
3. Worker performs the task, updates status in MongoDB, emits logs/metrics.
4. Failures are retried with dead-letter/error handling policy.

## Data and consistency
- **MongoDB Atlas**: source of truth for users, trains/routes/schedules, bookings, seats, payments, and audit records.
- **Transactions**: required for multi-document booking/payment invariants; requires Atlas replica set.
- **Indexes**: required for booking lookups, seat availability checks, and idempotency keys (defined at implementation time; deployment must allow index creation/migrations).
- **Redis**: optional/auxiliary for performance and coordination; safe to lose and rebuild.

## Environment and configuration
- All secrets/config are injected via environment variables (Vercel project env vars, worker platform secrets, GitHub Actions secrets).
- No secrets in git.
- Separate variable sets for **Preview** and **Production** (and local development).
- Minimum configuration categories:
  - App: `NODE_ENV`, `APP_ENV`, `APP_URL`, `API_BASE_URL`
  - Auth: JWT/session secrets, token TTLs
  - MongoDB: `MONGODB_URI` (Atlas SRV), DB name
  - Redis: `REDIS_URL` / provider-specific tokens
  - Monitoring: Sentry DSN, log level
  - Worker/queue: queue name/prefix, worker concurrency
- Preview environments must use non-production data stores or clearly isolated preview databases.

## Security
- Enforce HTTPS (Vercel default).
- Store secrets in Vercel/worker-platform secret stores; rotate credentials.
- Restrict MongoDB Atlas network access (IP allowlist / Vercel integration / peering/private endpoint where feasible). For Vercel serverless dynamic egress, use Atlas-compatible access strategy (e.g. Vercel MongoDB Atlas integration / network peering / secure credential + IP strategy as supported).
- Use least-privilege DB users per environment/service.
- Validate and sanitize all API input.
- Apply rate limiting (Redis-backed where appropriate).
- Use secure auth token handling and CORS configuration.

## Observability
- **Health checks:**
  - API liveness endpoint (e.g. `GET /api/health`) returns process-level OK.
  - API readiness/dependency endpoint (e.g. `GET /api/health/ready`) checks MongoDB (and Redis when required) connectivity.
  - Worker health endpoint/heartbeat (platform-native health check) and job heartbeat.
- **Logging:** Structured JSON logs with request/correlation IDs; emit to platform logs (Vercel logs / worker platform logs) and forward to a log sink if required.
- **Error monitoring:** Sentry (or equivalent) for frontend, API functions, and worker.
- **Metrics/alerts:** Monitor function error rate, latency, cold starts, timeout rate, MongoDB connection/errors, worker queue depth/failures.

## CI/CD
- Source control: GitHub.
- CI (GitHub Actions): lint, test, typecheck/build verification on PRs.
- CD: Vercel GitHub integration deploys Preview on PRs and Production on merge to main (or configured production branch).
- Worker CD: GitHub Actions (or platform Git integration) deploys worker service separately on main/release.
- Deployment gates: CI must pass before production promotion.

## Scaling considerations
- Frontend/API scale horizontally via Vercel serverless instances.
- MongoDB scales via Atlas tier/cluster scaling (vertical, then sharding when needed).
- Redis scales via managed plan tier.
- Workers scale by increasing worker process replicas/concurrency on the worker platform.
- Use pagination, indexes, and caching to control DB load.

## Known incompatibilities and constraints (must be addressed)
1. **Express on Vercel is not a long-lived server:** `app.listen()`, persistent sockets, in-memory state, and background loops are incompatible with serverless functions. The Express app must be exported as a request handler.
2. **Persistent workers cannot run on Vercel Functions:** queue consumers, cron workers, and long-running jobs must be deployed on a separate always-on platform.
3. **Serverless connection management:** MongoDB/Redis clients must be cached across warm invocations; naive per-request connections can exhaust Atlas/Redis limits.
4. **Vercel execution limits:** function timeout, memory, payload size, and bundle size limits may constrain heavy API operations (reports, bulk imports, large exports). Such operations must be moved to async worker jobs.
5. **Cold starts:** serverless cold starts can add latency; keep bundles small and dependencies lean.
6. **Preview environment data isolation:** PR previews can target the wrong database if env vars are misconfigured. Preview must use isolated non-production resources.
7. **MongoDB transactions require replica set:** Atlas must be configured as replica set (not a standalone). Free/shared tiers may have transaction/throughput limitations; production should use a dedicated tier.
8. **Vercel egress/IP behavior:** dynamic egress can complicate Atlas IP allowlisting. Use Atlas/Vercel integration, peering/private endpoint, or a supported secure network strategy.
9. **Local dev parity:** serverless runtime differs from local Node server; use `vercel dev` or equivalent local adapter to reduce drift.
10. **Cron/scheduled tasks:** Vercel Cron can trigger serverless endpoints, but long-running scheduled work must still be delegated to the worker platform.
