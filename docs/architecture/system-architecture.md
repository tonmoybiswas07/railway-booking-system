# System Architecture — Railway Ticket Booking System

## Status
- **Version:** 1.0 (final architecture proposal)
- **Date:** 2026-12-17
- **Scope:** Simple-to-medium MVP, modular monolith
- **Deployment target:** Vercel (web + API serverless)
- **Approval:** Awaiting approval

## 1) Architecture goals
- Keep the system simple, secure, and easy to implement.
- Use a modular monolith (no microservices).
- Protect booking/payment integrity with MongoDB transactions.
- Fit Vercel serverless constraints.
- Enforce backend RBAC for exactly 3 roles: `passenger`, `admin`, `super_admin`.

## 2) Technology stack
- **Frontend:** Next.js + TypeScript + Tailwind CSS
- **Backend:** Express.js + TypeScript (modular monolith)
- **Database:** MongoDB Atlas + Mongoose
- **Validation:** Zod (API input/env validation)
- **Deployment:** Vercel (GitHub integration)
- **Auth:** server-side auth with RBAC (mechanism final decision pending: cookie session recommended)
- **Cache/queue:** **No Redis for MVP** (see decision)

## 3) Frontend and backend responsibilities

### Frontend (`apps/web`, Next.js)
- UI rendering (passenger/admin/super_admin screens).
- Client-side form UX validation (non-authoritative).
- Calls backend API via HTTPS (`/api/v1/*`).
- Stores no secrets; no business-critical authorization decisions.
- Displays server-driven state (booking/payment/ticket status).

### Backend (`apps/api`, Express)
- All business logic and security enforcement.
- Zod request validation.
- Authentication, session/token verification, RBAC.
- Booking hold/confirm/cancel logic and transactions.
- Payment initiation, server-side verification, webhook signature/idempotency handling.
- Ticket generation/verification.
- Audit logging and error handling.
- MongoDB access via Mongoose.

### Shared package (`packages/shared`)
- Shared TypeScript types/interfaces.
- Zod schemas/constants (roles, statuses, DTO shapes) used by web/api where safe.
- No secrets, no DB code.

## 4) Modular monolith architecture

Single Express codebase, one deployable API unit, internally separated by modules:

- `auth` — register/login/logout/session, password handling.
- `users` — profile, passenger/admin account management.
- `stations` — station CRUD.
- `trains` — train CRUD.
- `routes` — route/stops CRUD.
- `schedules` — schedules/service occurrences/seat inventory generation.
- `search` — train search and segment availability queries.
- `bookings` — seat hold, booking creation/cancel/expiry logic.
- `payments` — payment initiation, verification, webhooks, idempotency.
- `tickets` — ticket issuance/lookup/QR verification.

**Module boundaries:** each module owns routes, controller/handler, service, validation schema, and model access. Cross-module calls go through service interfaces (not direct DB writes from unrelated modules).

## 5) API communication flow

```text
Browser (Next.js UI)
  -> HTTPS request to /api/v1/*
  -> Vercel Serverless Function (Express adapter)
  -> Zod validation + auth + RBAC middleware
  -> Module service (business logic)
  -> Mongoose/MongoDB Atlas
  -> JSON response
```

- Public reads: search/availability.
- Protected mutations: booking/payment/profile/admin actions.
- Webhooks: provider -> `/api/v1/payments/webhook/:provider` (signature verified server-side).

## 6) Authentication and RBAC flow

1. **Register:** public endpoint creates `role=passenger` only (server ignores role input).
2. **Login:** validates credentials, issues session/token (TBD final mechanism).
3. **Auth middleware:** verifies session/token, loads user, rejects inactive/locked users.
4. **RBAC middleware:** checks role permission per endpoint (`passenger`, `admin`, `super_admin`).
5. **Ownership check:** passenger can access only own bookings/tickets/payments/profile.
6. **Privileged actions:** admin/super_admin actions are audit logged.
7. **Super-admin safeguard:** last active `super_admin` cannot be deactivated/demoted (transaction-safe check).

Frontend role checks are UX only.

## 7) Booking and payment flow

### Booking (segment-aware)
1. Passenger searches trains and selects occurrence + segment + seats.
2. API validates input (Zod) and auth.
3. Booking service starts MongoDB transaction.
4. Checks overlapping active allocations for selected seats (`fromStopOrder/toStopOrder` overlap).
5. If conflict -> abort, return `409`.
6. Creates booking (`pending_payment`, `holdExpiresAt=+10 min`) + `seat_allocations` (`held`) with idempotency key.
7. Commits and returns booking summary.

### Payment
1. Passenger initiates payment for own pending booking.
2. API creates payment record (`initiated/pending_verification`) and provider order/intent (server-side).
3. Client completes provider checkout UI (no raw card data stored by us).
4. Provider webhook hits API; signature verified server-side.
5. Webhook handler is idempotent (provider event ID unique).
6. Transaction: verify amount/currency/booking -> mark payment paid -> mark booking confirmed -> mark allocations confirmed -> issue ticket -> audit.
7. Failed/canceled payment leaves booking pending until expiry/retry; expired booking releases seats.

### Expiry (no persistent Vercel worker)
- No Redis and no persistent worker process on Vercel.
- MVP expiry strategy: run expiry check on read/write booking paths and via scheduled trigger (Vercel Cron calling a secure endpoint) that marks expired holds/bookings in DB transactionally.
- **Important:** Vercel Cron is a trigger only; actual work must be bounded/idempotent. If workload grows, move expiry to external worker platform (approved architecture rule).

## 8) Error handling and logging

### Error handling
- Central Express error middleware.
- Zod validation errors -> `400` with safe field errors.
- Auth -> `401`; RBAC/ownership -> `403`.
- Not found -> `404`; conflicts/idempotency/seat conflict -> `409`.
- Business rule violations -> `422`.
- Unknown errors -> `500` with request ID (no stack traces/secrets to client).

### Logging
- Structured JSON logs to stdout/stderr (Vercel captures).
- Fields: timestamp, level, service, env, requestId, route, method, statusCode, durationMs, errorCode.
- Redact passwords, tokens, cookies, auth headers, secrets, webhook signatures, and PII.
- Sentry optional later (approved observability plan), but monitoring failures must not break bookings.

## 9) Environment configuration

Environment variables validated with Zod at startup.

| Variable | Purpose | Secret |
|---|---|---|
| `NODE_ENV` | runtime | No |
| `APP_ENV` | local/preview/production | No |
| `APP_URL` | web URL | No |
| `API_BASE_URL` | API URL | No |
| `MONGODB_URI` | MongoDB Atlas connection string | Yes |
| `MONGODB_DB_NAME` | DB name | No |
| `AUTH_SECRET` / session-JWT secrets | auth signing | Yes |
| `PAYMENT_PROVIDER` | selected provider | No |
| `PAYMENT_WEBHOOK_SECRET` | webhook signature verification | Yes |
| `PAYMENT_PROVIDER_KEY`/`SECRET` | server-side provider API | Yes |
| `LOG_LEVEL` | logging level | No |

Rules: no secrets in git; no `NEXT_PUBLIC_` secrets; preview/prod isolated; fail fast on invalid env.

## 10) Deployment architecture (Vercel)

```text
GitHub repo
  -> Vercel Project
     - apps/web: Next.js frontend
     - apps/api: Express serverless function (/api/[...path] or /api/index)
  -> MongoDB Atlas (replica set)

Vercel Cron (optional, bounded) -> secure /api/v1/internal/jobs/expire-holds
```

- **Frontend:** Next.js on Vercel.
- **Backend:** Express app exported as handler for Vercel serverless function (no `app.listen()` in Vercel runtime).
- **DB:** MongoDB Atlas.
- **No persistent workers on Vercel Functions.**
- **No Redis for MVP.**

### Express + Vercel compatibility (verified by design)
- Compatible when Express is wrapped as a serverless handler (e.g., serverless adapter pattern) and deployed as Vercel function.
- Not compatible as a long-running `listen()` server process on Vercel.
- Constraints: stateless requests, cold starts, execution timeout/memory limits, DB connection reuse required.
- Therefore: keep handlers lightweight; use transactions for integrity; move heavy/long jobs to external worker only if needed.

## 11) Key decisions (simple MVP)
- Modular monolith, not microservices.
- MongoDB Atlas + Mongoose.
- Zod for validation.
- No Redis for MVP.
- No persistent Vercel workers; bounded cron-triggered expiry endpoint if used.
- Exactly 3 roles with backend RBAC.

## 12) Unresolved decisions
1. **Auth mechanism:** secure cookie session (recommended) vs JWT+refresh.
2. **Payment gateway/market/currency:** provider selection and webhook schema.
3. **Repo deployment mode on Vercel:** single project with rewrites vs two Vercel projects (web/api).
4. **Hold-expiry trigger:** Vercel Cron endpoint (MVP) vs external worker later.
5. **Fare model:** fixed per class/schedule.
6. **QR format:** opaque server-verified reference vs signed token.
7. **Admin refund execution:** manual status update vs gateway refund API call.