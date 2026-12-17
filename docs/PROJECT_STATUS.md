# Project Status — Railway Ticket Booking System

## Date
- 2026-12-17 (seat booking & reservation engine milestone implemented)

## Summary
- **Implementation:** foundation + authentication/RBAC + railway core management + train search/seat availability + seat booking/reservation engine implemented.
- **Production ready:** no.
- **Next milestone:** Payment integration (provider + webhook verification) — only after booking flow is stable and payment contract is confirmed. No payment integration implemented in this stage.

## Completed

### Foundation (previous)
- Monorepo (`apps/web`, `apps/api`, `packages/shared`), TS/ESLint/Prettier/env validation, Mongoose cached DB helper, centralized API errors, health endpoint.

### Authentication & RBAC (this milestone)
- **Auth mechanism (documented choice):** custom DB-backed secure cookie session (HttpOnly, SameSite=Lax, Secure in production), aligned with PRD “secure cookie session (recommended)”. No external auth provider added; JWT/Better Auth remain undecided in docs.
- **Backend:** User + Session Mongoose models; bcryptjs password hashing; register/login/logout/me endpoints; session creation/revocation; cookie + Bearer token support.
- **RBAC/authorization:** `requireAuth` + `requireRole` middleware; backend-protected routes; ownership-safe profile endpoints.
- **User/admin management APIs:** `GET/PATCH /api/v1/users/me`, `GET /api/v1/admin/users`, `GET/PATCH /api/v1/admin/users/:id`, `POST /api/v1/admin/users/admins` (super_admin only), `PATCH /api/v1/admin/users/:id/role` (super_admin only).
- **Safeguards:** public registration forces `role=passenger`; strict Zod schemas reject unknown fields (including role); admin cannot manage admin/super_admin accounts; role changes restricted to super_admin; self-role-change blocked; last active super_admin cannot be deactivated/demoted; sessions revoked on role change/deactivation.
- **Security:** Zod validation, rate limiting (auth + API), helmet/cors/cookie-parser, no password/token exposure in responses, centralized errors.
- **Frontend:** login/register pages, auth provider/state, protected route guard, role-aware nav, passenger dashboard, admin page, unauthorized page (Tailwind, railway palette).
- **Tests:** basic API unit tests for schema validation, role-escalation rejection, password hashing/verification, session token hashing.

## Verification results
- `npm run typecheck` ✅
- `npm run lint` ✅
- `npm run test -w @railway/api` ✅ (27 passed, 0 failed; auth + core-management + search/availability + booking tests)
- `npm run build` ✅ (shared + api + web; search, seat-selection, booking confirmation, and bookings list pages built)

### Railway Core Management (this milestone)
- **Stations:** admin CRUD + soft-deactivate when referenced, public list/detail, search/filter/pagination, unique code enforcement.
- **Trains:** admin CRUD + soft-deactivate when referenced by schedules, search/filter/pagination, unique train number enforcement.
- **Routes:** admin CRUD with ordered multi-stop station configuration, arrival/departure/day offsets, origin/destination/monotonic validation, station existence checks, soft-deactivate when referenced.
- **Schedules:** admin CRUD for train+route schedule templates (HH:mm, operating days), active/inactive status, schedule conflict detection for same train/time window, coach template (class + seat count) stored on schedule.
- **Coaches/Seats (DB-aligned):** coaches and seats are generated per service occurrence from schedule `coachTemplate` (`POST /api/v1/admin/schedules/:id/occurrences`), with unique coach/seat constraints and idempotent occurrence generation; admin endpoints for listing occurrences/coaches/seats. (No standalone seat-inventory CRUD outside occurrence generation, to preserve booking-reference integrity.)
- **Frontend admin UI:** responsive pages for Stations, Trains, Routes, Schedules; occurrence generation + coaches/seats inspection; forms/tables/search/filter/pagination/confirm dialogs/loading-empty-error states.
- **RBAC:** all admin management endpoints require `admin`/`super_admin`; stations public read remains available.
- **Tests:** schema/validation tests for station/train/route/schedule rules (duplicate/ordering/time/coach-template constraints).

### Search & Seat Availability
- **Search API:** `GET /api/v1/search/trains` (fromStationId, toStationId, journeyDate, page, limit, sort, order) validates stations/date/order, matches routes containing both stops in order, returns scheduled occurrences with train/schedule/route/segment times and duration.
- **Public detail APIs:** `GET /api/v1/search/trains/:id`, `GET /api/v1/search/schedules/:id`.
- **Availability API:** `GET /api/v1/occurrences/:occurrenceId/availability?fromStationId=&toStationId=` validates segment, computes coach-wise seat status/counts from backend data.
- **Segment/hold rules:** excludes seats with overlapping active allocations (`confirmed`, or `held` with unexpired `holdExpiresAt`) for the requested segment; uses route stopOrder overlap rule.
- **Frontend:** `/search` page (station selectors, date picker, sort/pagination, journey cards, loading/empty/error/validation states) and `/search/occurrences/[id]` (train/segment details + coach-wise seat availability).

### Seat Booking & Reservation Engine (this milestone)
- **Models:** `Booking`, `Passenger`, `SeatAllocation` (Mongoose schemas/indexes aligned to DB design; unique booking ref + userId/idempotency key).
- **Booking creation (B1):** `POST /api/v1/bookings` (passenger-only, auth required). Requires `Idempotency-Key` header; validates occurrence/schedule/segment/seat ownership; rejects duplicates/invalid segments/past journeys; max 6 seats.
- **Backend fare calculation:** provisional server-side fare rule (`BDT`, `max(100, round(stopDistance * 50 * classMultiplier))`; AC=2.0, SNIGDHA=1.8, CHAIR/S_CHAIR=1.2, default=1.0). Frontend never calculates final fare.
- **Temporary holds:** booking created as `pending_payment` with 10-minute `holdExpiresAt`; seat allocations created as `held`. Expired holds are expired in application logic (lazy expiry on read/list and stale-hold cleanup during booking transaction for targeted seats).
- **Concurrency/idempotency:** MongoDB transaction used for booking creation and cancellation; transient transaction errors retried (up to 3 attempts). Overlapping active allocations (`confirmed`, or unexpired `held`) block conflicting segment bookings. Duplicate idempotency key returns existing booking (`idempotent: true`).
- **Booking read APIs:** `GET /api/v1/bookings/me` (own bookings, pagination/status filter, lazy expiry) and `GET /api/v1/bookings/:id` (owner passenger or admin/super_admin, includes passengers/allocations/seats).
- **Cancellation (C1):** `POST /api/v1/bookings/:id/cancel` (passenger owner only). Pending-payment owner cancel allowed; confirmed cancel allowed only when `paymentStatus != paid` and >2 hours before departure; paid cancellation/refund rejected until payment module exists. Cancellation releases held/confirmed allocations and records status/reason.
- **Frontend:** `/search/occurrences/[id]` interactive seat selection + passenger form + reserve action; `/bookings/[id]` confirmation page with server fare, hold countdown/expiry handling, status, seats/passenger details, cancel action; `/bookings` history list with status filter/pagination/cancel.
- **Tests:** booking schema/fare/idempotency helper/segment-overlap rule unit tests added (no DB-backed transaction integration run in this environment).

## Not implemented yet
- Password reset flow (no email provider/endpoint finalized; conditional)
- Audit log persistence model (safeguards enforced; audit log collection not yet implemented)
- Payment initiation/webhook verification (SSLCommerz flow), tickets, refunds
- Admin booking management endpoints (B4/B5) and admin operational UI
- Background/cron hold-expiry job (not needed on Vercel; lazy expiry implemented)
- Full DB-backed integration/e2e tests for real Mongo transactions/concurrency (no local/Atlas replica set verified in this environment)
- OpenAPI spec (`docs/api/openapi.yaml`) and missing `tickets` collection in DB docs

## Remaining blockers / decisions
1. Confirm auth mechanism decision in docs (custom cookie session implemented as MVP).
2. Approve target country/currency/payment gateway and refund mode.
3. Create/approve `docs/api/openapi.yaml`.
4. Add missing `tickets` collection spec to `docs/database/collections.md`.
5. Approve/create UI/provider/deployment decision docs in repo.
6. Confirm provisional fare model/currency (`BDT`, class-multiplier by stop distance) or replace with approved fare rules.
7. Approve Vercel layout (same-origin vs split projects).

## Notes
- No secrets committed. `.env.example` includes auth/session vars.
- Existing docs were not overwritten blindly; status updated only.