# Project Status — Railway Ticket Booking System

## Date
- 2026-12-18 (Payment Integration & Digital Ticket Management milestone implemented)

## Summary
- **Implementation:** foundation + authentication/RBAC + railway core management + train search/seat availability + seat booking/reservation engine + Passenger Dashboard + payment gateway integration (test sandbox + SSLCommerz adapter), server-verified webhooks, digital ticket QR verification, cancellation/refund tracking with admin refund UI.
- **Production ready:** no.
- **Next milestone:** Admin booking/customer management and operational reporting; real payment provider go-live remains gated on explicit sandbox approval/credentials.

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

## Verification results (current — 2026-12-18)
- `npm run typecheck` ✅ (shared + api + web)
- `npm run lint` ✅ (shared + api + web; no ESLint warnings/errors)
- `npm run test -w @railway/api` ✅ (66 passed, 0 failed; includes payment rules + routing/webhook/refund integration tests)
- `npm run build` ✅ (shared + api + web production build; all payment/refund pages compiled)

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

### Passenger Dashboard (this milestone — 2026-12-18)
- **Dashboard overview:** `GET /api/v1/bookings/me/overview` returns passenger statistics (total/pending/confirmed/cancelled/expired bookings, confirmed fare), upcoming journeys (next 5) and recent bookings (5). `/dashboard` page shows profile summary, stats cards, upcoming journeys, recent bookings and ticket/payment counts.
- **My bookings:** `GET /api/v1/bookings/me` supports `status` and `journeyDate` filters plus pagination, and enriches each booking with journey (train/route/stations/segment times), seats, server-derived `cancellation` eligibility and `refundStatus`. `GET /api/v1/bookings/:id` returns enriched booking + passengers/allocations/seats/ticket (owner passenger or admin). `/dashboard/bookings` (plus legacy `/bookings`) lists bookings with filters, pagination, responsive cards/table, detail links and cancel modal.
- **My tickets:** new `Ticket` model (unique `ticketRef`, unique `bookingId`, `qrTokenHash`, status) and owner-only endpoints `GET /api/v1/tickets/me`, `GET /api/v1/tickets/:id`. Tickets are issued idempotently (lazily on read and inside cancel flow) for confirmed bookings; deterministic HMAC-signed QR payload `RLT1:<ticketRef>:<sig32>` is returned only to the owner and only its hash is stored. `/dashboard/tickets` lists active tickets with QR preview; `/dashboard/tickets/[id]` shows full e-ticket with QR, print CSS, and printable HTML download.
- **Payment history:** new `Payment` model + read-only owner-only endpoints `GET /api/v1/payments/me` (status filter + pagination) and `GET /api/v1/payments/:id`, returning transaction reference, amount, status and joined booking `refundStatus` (internal idempotency/event keys never exposed). `/dashboard/payments` shows responsive transaction list with refund status.
- **Profile management:** `PATCH /api/v1/users/me` restricted to `name`/`phone`; `POST /api/v1/users/me/password` verifies current password (422 on mismatch), validates new password and revokes all other active sessions while keeping the current session. `/dashboard/profile` shows read-only email/role/status and validated profile + password forms.
- **Cancellation:** implemented shared `booking.rules.ts` policy. Pending-payment bookings cancellable while hold active; confirmed bookings cancellable only >2 hours before departure; eligible paid confirmed cancellation sets `refundStatus="requested"`; unpaid confirmed/pending cancellations set `"not_eligible"`; expired holds are persisted as expired then rejected. Cancellation runs in a transaction, releases allocations and cancels tickets. `/dashboard/bookings/[id]` (plus `/bookings/[id]`) shows eligibility reason and refund status/progress.
- **Security:** server-side owner checks via `lib/access.ts` (`canAccessOwnedResource`) on booking detail/cancel (owner passenger, admin allowed on detail only per contract), tickets and payments (owner-only, admins denied on passenger ticket/payment endpoints), and all `/me` lists always scope `userId` to the session (strict query schemas reject ownership overrides). Dashboard pages/components live under `apps/web/src/app/dashboard/*` with shared passenger UI components and `RouteGuard`.
- **Frontend/UI:** responsive sidebar dashboard layout, ivory/navy/coral palette, Georgia display font, booking cards/data tables, loading/empty/error/success states, conditional `no-print` and print styles in `globals.css`, QR rendering client-side via `qrcode` package, ticket download as printable HTML blob.
- **Tests:** `passenger-dashboard.test.ts` (filter/pagination schemas, ownership helper, cancellation eligibility for pending/confirmed/cutoff/departed/terminal states, ticket ref/QR signing + hashing, profile/password validation) and `passenger-access.test.ts` (route-level: 401 unauthenticated, 403 cross-passenger booking/ticket/payment access, `/bookings/me` session scoping + pagination/filter + query override rejection, ticket owner QR/journey response without hash leakage, profile strict-field update + password change 422/400/200). Uses mocked Mongoose models; no live MongoDB transaction integration test (no local replica set in this environment).

### Payment Integration & Digital Ticket Management (this milestone — 2026-12-18)
- **Payment models & env:** `Payment` extended with provider order/payment/event references, checkout URL, verification metadata and unique sparse `(userId, idempotencyKey)`; new `WebhookEvent` ledger with unique `(provider, eventId)` and `Refund` record with unique `bookingId`. Env vars: `PAYMENT_PROVIDER` (`test` default, `sslcommerz`), `PAYMENT_WEBHOOK_SECRET`, `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX` (default true). Provider secrets are server-only and never serialized.
- **Payment initiation:** `POST /api/v1/payments/initiate` (passenger owner only) requires `Idempotency-Key`; validates active hold/status/fare, creates a provider checkout session server-side, stores transaction reference, retries same key idempotently, returns 409 on key/booking conflict, and supersedes older `initiated` attempts on new keys. Holds that elapsed are expired before payment can start.
- **Webhooks & server verification:** public `POST /api/v1/payments/webhook/:provider` with strict payload schema. `test` provider requires HMAC-SHA256 over the exact raw body (`x-payment-signature`, `sha256=` prefix accepted). SSLCommerz callbacks are verified via server-side validation API matching amount, currency, order reference and store; callback status is never trusted directly. Transactional event dedupe makes duplicate/delayed webhooks idempotent; paid/refunded payments ignore later events. Success confirms only active in-window holds with consistent held allocations/no conflicting bookings and matching amount/currency/reference; mismatches, missing/conflicting allocations, delayed or expired success go to `pending_verification` with no ticket. Failed/cancelled close the attempt without confirming; stale holds expire safely. `POST /api/v1/payments/:id/verify` verifies owner payments server-side (SSLCommerz validation API with `valId`; test payments never confirm from client data).
- **Test simulation:** `POST /api/v1/payments/:id/simulate` supports `success|failed|cancelled|amount_mismatch` only when `PAYMENT_PROVIDER=test` and `NODE_ENV!=production`; builds a server-signed payload and runs the same verified webhook pipeline.
- **Booking confirmation consistency:** confirmed bookings set `confirmedAt`, mark booking `paymentStatus=paid`, promote matching held allocations to `confirmed`, and issue exactly one ticket atomically in the same transaction as the payment update and webhook ledger write.
- **Digital tickets & verification:** `GET /api/v1/tickets/me` and `GET /api/v1/tickets/:id` return owner-only tickets with deterministic HMAC-signed QR payload `RLT1:<ticketRef>:<sig32>` only while active on a confirmed booking; stored `qrTokenHash` is never exposed. Admin `POST /api/v1/tickets/verify` (admin/super_admin) verifies QR payload or ticket reference, returning safe structured results with `VALID`, `INVALID_QR_FORMAT`, `INVALID_SIGNATURE`, `TICKET_NOT_FOUND`, `BOOKING_NOT_FOUND` or `TICKET_NOT_ACTIVE`, including journey/passenger/seat details for valid tickets.
- **Cancellation & refunds:** eligible paid confirmed cancellations (policy: >2 hours before departure) create one `requested` refund record inside the cancellation transaction, release allocations and cancel tickets; unpaid/pending cancellations remain refund `not_eligible`. Pending unpaid holds cancel without refund and close initiated attempts. Booking detail exposes serialized `refund`. Admin endpoints `GET /api/v1/admin/refunds`, `GET/PATCH /api/v1/admin/refunds/:id` (admin/super_admin) require `Idempotency-Key` on updates, allow forward transitions (`requested -> processing|refunded|failed`, `processing -> refunded|failed`), treat same-status updates idempotently, reject backward/terminal transitions (422), and mark `refunded` atomically updates booking `refundStatus=refunded` and paid payment `status=refunded`.
- **Frontend:** passenger booking detail adds server-initiated "Pay now" checkout flow with Idempotency-Key, payment error states and refund record display. New `/dashboard/payments/checkout/[id]` (order summary, provider redirect or sandbox result simulation, pending-verification handling), `/dashboard/payments/success` (server verification + confirmed/not-confirmed states), `/dashboard/payments/failure`, and `/dashboard/payments/[id]` (status timeline, booking link, refund details). Payment history links each transaction to status detail with refund info. New admin `/admin/refunds` page with status filter, pagination, refund/payment/booking context, transition modal and idempotent PATCH updates; admin nav/module card updated. Approved ivory/navy/coral UI, Georgia display typography, loading/empty/error states maintained.
- **Tests:** `payment-rules.test.ts` covers schemas, HMAC signature verification, amount/currency/reference/store checks, SSLCommerz mapping/adapters, webhook state machine, QR signing/parsing, refund transitions and provider helpers. `payment-flow.test.ts` route/service integration tests (in-memory fake Mongoose store + transactional rollback harness) cover rejected/invalid signatures/unknown providers, initiation auth/ownership/hold/idempotency/supersede, verified success confirmation + duplicate webhooks, failed/cancelled/delayed/mismatch/allocation-conflict paths, SSLCommerz server-side validation + owner verify, payment list/detail/verify/simulate ownership + sanitization + production gating, ticket QR view/lazy issuance/admin verification, paid and unpaid cancellations, cutoff/expired rejection, refund creation + admin list/filter/transitions + booking/payment consistency. No live Mongo replica set or live SSLCommerz sandbox call is used in this environment.

## Previous milestone verification results (2026-12-17)
- `npm run typecheck` ✅
- `npm run lint` ✅
- `npm run test -w @railway/api` ✅ (27 passed, 0 failed; auth + core-management + search/availability + booking tests)
- `npm run build` ✅ (shared + api + web; search, seat-selection, booking confirmation, and bookings list pages built)

## Not implemented yet
- Password reset flow (no email provider/endpoint finalized; conditional)
- Audit log persistence model (safeguards enforced; audit log collection not yet implemented)
- Admin booking/customer management endpoints (B4/B5) and broader admin operational UI (refund tracking UI implemented)
- Real SSLCommerz sandbox/live integration smoke test with approved credentials (adapter + mocked validation tests implemented; `PAYMENT_PROVIDER=test` remains default)
- Background/cron hold-expiry job (not needed on Vercel; lazy expiry implemented)
- Full DB-backed integration/e2e tests for real Mongo transactions/concurrency (no local/Atlas replica set verified in this environment; route/service tests use in-memory transactional harness)
- OpenAPI spec (`docs/api/openapi.yaml`) and `tickets` collection spec in `docs/database/collections.md`

## Remaining blockers / decisions
1. Confirm auth mechanism decision in docs (custom cookie session implemented as MVP).
2. Confirm SSLCommerz sandbox credentials and go-live approval (adapter + HMAC test provider implemented; real payments remain gated).
3. Create/approve `docs/api/openapi.yaml`.
4. Add missing `tickets` collection spec to `docs/database/collections.md`.
5. Approve/create UI/provider/deployment decision docs in repo.
6. Confirm provisional fare model/currency (`BDT`, class-multiplier by stop distance) or replace with approved fare rules.
7. Approve Vercel layout (same-origin vs split projects).

## Notes
- No secrets committed. `.env.example` includes auth/session and payment provider variables (placeholder values only).
- Existing docs were not overwritten blindly; status updated only.