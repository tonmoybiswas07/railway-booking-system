# Railway Ticket Booking System

A documentation and architecture package for a Railway Ticket Booking System planned around a Next.js frontend, Express.js API, MongoDB Atlas, and Vercel deployment.

> **Project status (verified):** This workspace currently contains **project documentation only** (architecture, deployment, security audit, production checklist, and status record). No application source code, tests, CI workflows, or deployed production environment were found in this repository at the time of writing. This README documents verified repository contents and the approved planned design; it does not claim implemented features or test results.

## Project overview

The Railway Ticket Booking System is intended to support railway ticket discovery and booking workflows, including user access, train search, seat availability, booking/cancellation, payment verification, digital ticket/QR verification, and administrative operations.

This repository currently provides the approved planning artifacts for that system:

- System architecture (Vercel-targeted)
- Deployment preparation guide
- Security and performance audit
- Production readiness checklist
- Production verification/status record

## Key features (planned / documented scope)

The following areas are part of the **documented target scope**. They are **not verified as implemented** in this workspace:

- User registration and login (auth model to be implemented)
- Role-based access control (customer/admin/operations roles to be defined and enforced)
- Train search
- Seat availability
- Booking and cancellation
- Payment verification and webhook handling
- Digital ticket and QR verification
- Admin permissions/operations
- Health checks, logging, and error monitoring
- Preview and production deployment separation

For verification details, see [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md).

## Technology stack

### Documented target stack
- **Frontend:** Next.js + TypeScript
- **Backend API:** Express.js + TypeScript
- **Database:** MongoDB Atlas + Mongoose
- **Cache/coordination (where needed):** Managed Redis-compatible service (e.g., Upstash / Vercel Marketplace Redis / Redis Cloud)
- **Deployment:** Vercel (frontend + Express API serverless functions)
- **Background workers:** Separate always-on worker platform (not Vercel Functions)
- **CI/CD:** GitHub + GitHub Actions + Vercel Git integration
- **Monitoring:** Structured logs + Sentry (or equivalent)

### Verified in this repository
- Markdown documentation only (no package manifest, source code, or test configuration).

## Architecture

The approved architecture targets Vercel for the Next.js frontend and an Express.js API adapted to Vercel Serverless Functions. MongoDB Atlas is the production system of record and must be configured as a replica set for transaction support. Persistent background workers are kept separate from Vercel Functions.

```text
Browser
  -> Next.js Frontend (Vercel)
  -> Express API (Vercel Serverless Functions)
      -> MongoDB Atlas (replica set / transactions)
      -> Managed Redis (optional, serverless-compatible)

Express API / schedulers
  -> Queue/job record
  -> Separate Worker Platform (always-on)
      -> MongoDB Atlas / Redis
```

Architecture details: [`docs/08-system-architecture.md`](docs/08-system-architecture.md)

## Application screenshots

No application UI screenshots are available because no frontend application is implemented in this workspace.

| Screenshot | Status |
|---|---|
| Home / Train search | Not available (UI not implemented) |
| Seat selection / availability | Not available (UI not implemented) |
| Booking confirmation / ticket | Not available (UI not implemented) |
| Admin dashboard | Not available (UI not implemented) |

> When the UI is implemented, add screenshots to `docs/screenshots/` and update this section with verified images.

## Installation and local setup

### Current repository (documentation only)
You can clone and review the documentation locally:

```bash
git clone <repository-url>
cd railway-ticket-system
```

Recommended reading order:
1. [`docs/08-system-architecture.md`](docs/08-system-architecture.md)
2. [`docs/14-deployment-guide.md`](docs/14-deployment-guide.md)
3. [`docs/security-performance-audit.md`](docs/security-performance-audit.md)
4. [`docs/deployment.md`](docs/deployment.md)
5. [`docs/production-checklist.md`](docs/production-checklist.md)
6. [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)

### Application local setup (when implemented)
No runnable application setup is available yet because no source code or package scripts exist in this repository. Once implemented, this section should be updated with verified commands (install, dev server, build, test) from the actual project manifests.

## Environment variable documentation (placeholders)

Do **not** commit real secrets or production credentials. Use platform secret managers (Vercel/worker platform/GitHub Secrets). The values below are placeholders/examples only.

| Variable | Purpose | Example placeholder | Secret |
|---|---|---|---|
| `NODE_ENV` | Runtime mode | `development` / `production` | No |
| `APP_ENV` | Environment name | `local` / `preview` / `production` | No |
| `APP_URL` | Public app URL | `https://<your-domain>` | No |
| `API_BASE_URL` | API base URL | `https://<your-domain>/api` | No |
| `CORS_ALLOWED_ORIGINS` | Allowed browser origins | `https://<your-domain>` | No |
| `MONGODB_URI` | MongoDB Atlas connection string | `mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority` | Yes |
| `MONGODB_DB_NAME` | Database name | `railway_ticket_<env>` | No |
| `REDIS_URL` | Redis-compatible connection/REST URL | `<redis-provider-url-or-token>` | Yes |
| `JWT_ACCESS_SECRET` | Access token signing secret | `<generate-strong-random-secret>` | Yes |
| `JWT_REFRESH_SECRET` | Refresh token signing secret | `<generate-strong-random-secret>` | Yes |
| `JWT_ACCESS_TTL` | Access token TTL | `15m` | No |
| `JWT_REFRESH_TTL` | Refresh token TTL | `7d` | No |
| `PAYMENT_WEBHOOK_SECRET` | Payment webhook signature secret | `<provider-webhook-secret>` | Yes |
| `SENTRY_DSN` | Error monitoring DSN | `<sentry-dsn>` | Yes (treat as sensitive) |
| `SENTRY_ENVIRONMENT` | Sentry environment tag | `production` | No |
| `LOG_LEVEL` | Logging level | `info` | No |

See the full deployment-oriented list in [`docs/deployment.md`](docs/deployment.md).

## API documentation

No API implementation or generated API specification is present in this repository.

- Planned/target API areas (documented): auth, train search, seat availability, booking/cancellation, payment verification/webhooks, ticket/QR verification, admin operations, health checks.
- Architecture/API deployment notes: [`docs/08-system-architecture.md`](docs/08-system-architecture.md)
- Deployment/health endpoint guidance: [`docs/deployment.md`](docs/deployment.md)

> When implemented, add verified API documentation links here (e.g., OpenAPI/Swagger, Postman collection, or `/api/docs`).

## Database architecture overview

- **Primary database:** MongoDB Atlas (production target).
- **ODM:** Mongoose (planned).
- **Topology requirement:** Replica set required for MongoDB multi-document transactions.
- **Transactional scope (planned):** booking-critical operations (e.g., seat reservation + booking + payment-state transitions) must be atomic.
- **Connection model:** serverless-safe cached MongoDB client/connection pattern.
- **Data ownership:** MongoDB is the system of record; Redis is auxiliary only (cache/rate limiting/coordination/idempotency support where needed).

Planned collections/entities (to be finalized during implementation): users, trains/routes/schedules, seats/inventory, bookings, payments, tickets/QR records, and audit/job records.

Details: [`docs/08-system-architecture.md`](docs/08-system-architecture.md) and [`docs/14-deployment-guide.md`](docs/14-deployment-guide.md).

## Testing instructions

No automated tests or test runners are present in this repository.

### Verified current check
```bash
# Documentation-only repository: no test command is configured.
ls docs
```

### When implementation is added (expected)
- Add CI checks for lint, typecheck, unit/integration tests, and build.
- Add booking concurrency tests (double-booking prevention).
- Add webhook signature/idempotency tests.
- Add safe staging smoke tests before production verification.

See [`docs/production-checklist.md`](docs/production-checklist.md) and [`docs/security-performance-audit.md`](docs/security-performance-audit.md).

## Deployment information

- **Target platform:** Vercel (Next.js frontend + Express.js serverless API)
- **Database:** MongoDB Atlas (replica set)
- **Workers:** Separate always-on platform (required for persistent jobs)
- **Deployment status:** Not deployed (verified in [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md))

Deployment references:
- [`docs/08-system-architecture.md`](docs/08-system-architecture.md)
- [`docs/14-deployment-guide.md`](docs/14-deployment-guide.md)
- [`docs/deployment.md`](docs/deployment.md)
- [`docs/production-checklist.md`](docs/production-checklist.md)

## Known limitations and future improvements

### Known limitations (current, verified)
- No application code is implemented in this workspace.
- No automated tests or CI workflows are configured.
- No deployed frontend/API/worker environment exists.
- Production smoke tests could not be executed.
- Security/performance controls are documented but not implemented/verified in code.

### Future improvements
- Implement the Next.js frontend and Express + TypeScript API per approved architecture.
- Implement MongoDB schemas, indexes, and transaction-safe booking flows.
- Add auth/RBAC, validation, rate limiting, webhook verification/idempotency, and secure logging.
- Add CI/CD workflows, test suites, and staging smoke tests.
- Add observability dashboards/alerts and backup restore drills.
- Add real screenshots and API reference once implemented.

## Contribution guidelines

1. Read the architecture, deployment, audit, and status docs before making changes.
2. Do not invent features, test results, or production claims.
3. Never commit secrets, credentials, or production data.
4. Keep documentation aligned with verified repository state.
5. For code contributions (when code exists): create a branch, add tests for behavior changes, run lint/typecheck/tests/build, and open a pull request with clear risk/rollback notes.
6. For security-sensitive areas (auth, booking concurrency, payments/webhooks), include threat considerations and test evidence.

## Relevant documentation

- [`docs/08-system-architecture.md`](docs/08-system-architecture.md)
- [`docs/14-deployment-guide.md`](docs/14-deployment-guide.md)
- [`docs/security-performance-audit.md`](docs/security-performance-audit.md)
- [`docs/deployment.md`](docs/deployment.md)
- [`docs/production-checklist.md`](docs/production-checklist.md)
- [`docs/PROJECT_STATUS.md`](docs/PROJECT_STATUS.md)
- [`docs/portfolio-presentation.md`](docs/portfolio-presentation.md)
