# Product Requirements Document (PRD) — Railway Ticket Booking System

## Status
- **Version:** 1.1 (business rules finalized for MVP planning)
- **Date:** 2026-12-17
- **Implementation status:** Not implemented (documentation only)
- **Approval:** Awaiting approval

## 1) Product summary
A simple-to-medium Railway Ticket Booking System where passengers can search train journeys, view segment-based seat availability, hold/book seats, pay, receive tickets, and manage their own bookings. Admin and Super Admin users manage operations and system access.

## 2) MVP scope

### In scope (MVP)
- Passenger registration/login/profile (role: `passenger`).
- Train/station/route/schedule management (admin/super_admin).
- Train search by source, destination, journey date.
- Segment-based seat availability display.
- Seat selection (coach + seat), temporary hold, booking creation.
- Payment initiation, server-side verification, webhook handling, failed-payment recovery.
- Ticket generation with unique ticket reference + QR verification.
- Passenger booking history, booking details, cancellation (eligible cases).
- Admin booking lookup/management and restricted passenger-account management.
- Super admin admin-account/role management, system settings, system-wide reports.
- Audit logging for privileged actions.

### Out of scope (MVP)
- Real-time GPS train tracking.
- Dynamic pricing, loyalty points, coupons.
- Multi-currency conversion.
- Complex partial-segment rescheduling marketplace.
- External rail feed integrations.
- Enterprise approval chains/multi-tenant features.

## 3) Roles (exactly 3)
1. **`passenger`**
2. **`admin`**
3. **`super_admin`**

### Role rules
- Public registration always creates a `passenger` account.
- Backend RBAC is authoritative; frontend checks are UX only.
- Users cannot self-assign or self-escalate roles.
- Only `super_admin` can create/update/deactivate admin accounts and assign/revoke admin roles.
- `super_admin` privileges are protected from `admin`.
- The last active `super_admin` cannot be deactivated/demoted.

## 4) Finalized business rules

### 4.1 Train journey
- **Stations:** master records with unique station code and name.
- **Routes:** ordered list of station stops (minimum 2 stops). Each stop has sequence/order.
- **Multiple stops:** a route may contain intermediate stops; trains serve stops in route order.
- **Departure/arrival times:** stored per schedule stop. For each stop: arrival time (nullable for origin), departure time (nullable for final destination), day offset from journey start (0,1...) to support overnight journeys.
- **Journey date:** the date the train departs from the origin station. Search uses journey date + source/destination segment.
- **Schedule:** a train is assigned to a route with stop times and operating days. A schedule creates bookable service occurrences by journey date.
- **Simple rule:** MVP supports one active schedule version per service; schedule edits create a new version for future occurrences. Existing bookings keep the schedule version snapshot they were booked against.

### 4.2 Seat booking
- **Coach/seat model:** each service occurrence has coaches; each coach has seats with seat number and class (e.g., AC/Non-AC/Sleeper - configurable).
- **Seat selection:** passenger selects specific coach + seat(s) for a chosen source-destination segment.
- **Segment-based seat availability:** a seat is available for a requested segment only if it is not already booked/held for any overlapping segment on the same service occurrence.
  - Overlap rule: segments overlap when `requestedFromOrder < existingToOrder` and `requestedToOrder > existingFromOrder`.
- **Temporary seat hold:** when booking is initiated, selected seats are placed on hold for **10 minutes** (configurable setting) tied to the booking attempt.
- **Hold expiration:** expired holds are released automatically by a worker/job (or on-access cleanup) and become available again. Expired unpaid booking becomes `expired`.
- **Prevent double booking:**
  - MongoDB transaction for hold/confirm operations.
  - Unique seat-per-occurrence identity (`occurrenceId + coachCode + seatNumber`).
  - Segment-overlap check inside transaction before confirming hold/booking.
  - Conditional/atomic updates and idempotency key for booking creation.
  - Conflicts return `409 Conflict`.
- **Booking limits (simple):** max 6 seats per booking (configurable), max 1 active hold per passenger per occurrence.

### 4.3 Payment
- **Payment initiation:** server creates a pending payment record and provider payment intent/order; client receives only safe provider checkout data.
- **Server-side verification:** booking is confirmed only after server verifies payment with provider API/signature (never trust client-only success).
- **Webhook handling:** provider webhooks are signature-verified, idempotent by provider event ID, and processed server-side.
- **Failed payment recovery:**
  - If payment fails/canceled: booking remains `pending_payment` until hold expires, then becomes `expired` and seats released.
  - Passenger may retry payment while hold is active.
  - Webhook/verification mismatch or unknown state moves payment to `pending_verification` for reconciliation; no double confirmation.
- **No raw card data stored.**

### 4.4 Cancellation
- **Eligibility (MVP simple rule):** passenger can cancel own booking only when booking status is `confirmed` and the service departure time is more than **2 hours** away (configurable).
- **Admin/super_admin cancellation:** allowed for operational reasons (audited).
- **Refund status:** `not_requested`, `requested`, `processing`, `refunded`, `failed`, `not_eligible`.
- **MVP refund policy:** eligible passenger cancellation creates refund request with status `requested`; actual gateway refund execution may be manual/admin-processed in MVP but status transitions are tracked.
- **Booking status transitions:**
  - `pending_payment` -> `confirmed` (payment verified)
  - `pending_payment` -> `expired` (hold/payment timeout)
  - `pending_payment` -> `cancelled` (user cancels before payment, if allowed)
  - `confirmed` -> `cancelled` (eligible cancellation)
  - `cancelled` -> `refund_requested`/`refunded` (via refund status tracking; booking refundState tracked separately)
  - invalid transitions are rejected server-side.

### 4.5 Ticket
- **Unique ticket reference:** generated on confirmed booking (e.g., `RTB-YYYYMMDD-XXXXXX`), unique in DB.
- **QR verification:** QR contains signed/opaque ticket reference/token; verification endpoint validates ticket exists, is active, belongs to booking, and is not cancelled/expired.
- **Ticket ownership validation:** passengers can access only their own tickets; admin/super_admin can verify/manage via authorized endpoints. QR verification returns minimal required info.
- **Ticket issuance:** one ticket record per confirmed booking (MVP).

### 4.6 Admin operations
- **Train and schedule management:** admin/super_admin can create/update/deactivate trains, stations, routes, schedules, and service occurrences.
- **Booking management:** admin/super_admin can view/search bookings, view booking details, cancel for operational reasons, and record refund status updates.
- **User management permissions:**
  - `admin`: can view passenger accounts and perform restricted actions (activate/deactivate passenger account, view support info). Cannot change roles, cannot manage admin/super_admin accounts.
  - `super_admin`: all admin permissions; can create/update/deactivate admin accounts, assign/revoke admin role, manage system settings, access system-wide reports.
- **Audit:** all privileged actions are audit logged.

## 5) Functional requirements (MVP)
- Auth: register/login/logout/password reset; secure password hashing; server-side RBAC.
- Search: by source station, destination station, journey date.
- Availability: show available seats by coach/seat for selected segment.
- Booking: hold -> pay -> confirm; idempotent booking creation.
- Payment: server-side initiation/verification/webhook/idempotent processing.
- Ticket: unique reference + QR verification + ownership checks.
- Admin: catalog/schedule/booking management; restricted passenger support.
- Super admin: admin lifecycle/role management, settings, reports.

## 6) Non-functional requirements
- **Security:** RBAC, input validation, rate limiting, CORS/CSRF as per auth choice, audit logs.
- **Integrity:** MongoDB replica-set transactions, unique indexes, idempotency keys.
- **Reliability:** webhook retries safe; hold expiry job; backups.
- **Performance:** indexed search/availability/booking queries.
- **Usability:** responsive UI, WCAG 2.2 AA target, English/Bengali planned.
- **Observability:** structured logs, error monitoring, health checks.

## 7) Assumptions
- Single currency per deployment (configurable, no conversion).
- One train service occurrence is identified by train + route/schedule + journey date.
- Seat inventory is pre-generated per service occurrence.
- Payment gateway provides server API + signed webhooks + sandbox mode.
- Email/SMS delivery is optional in MVP; in-app status is primary.
- QR verification can be a server-side verification endpoint (no offline cryptographic verification required for MVP).

## 8) Unresolved decisions (need approval)
1. **Payment gateway and currency/market** (e.g., SSLCommerz/bKash gateway/Stripe/Razorpay; BDT/INR/USD).
2. **Auth mechanism**: secure cookie session (recommended) vs JWT+refresh.
3. **Refund execution in MVP**: manual admin-recorded vs gateway-automated refund.
4. **Cancellation window**: 2 hours default OK? any fee/refund percentage?
5. **Seat hold duration**: 10 minutes default OK?
6. **Seat classes and coach layout** source (admin-configured templates or fixed seed).
7. **Schedule edit policy**: future-occurrences-only versioning vs editable until first booking.
8. **QR format**: signed token vs opaque reference looked up server-side.

## 9) Related docs
- `docs/permission-matrix.md`
- `docs/authentication.md`
- `docs/database-design.md`
- `docs/api-contracts.md`
- `docs/08-system-architecture.md`
- `docs/PRE_CODING_AUDIT.md`