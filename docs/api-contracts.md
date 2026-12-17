# API Contracts — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **Version:** 1.1 (MVP business rules aligned)
- **Type:** Proposed contract baseline (no implementation)
- **Roles (exactly 3):** `passenger`, `admin`, `super_admin`
- **Approval:** Awaiting approval

## 1) Global conventions
- Base: `/api/v1`
- JSON requests/responses; HTTPS in production.
- Server-side authentication and RBAC on every protected endpoint.
- Public registration always creates `passenger` (server ignores `role`).
- Idempotency: `Idempotency-Key` header required for booking creation, payment initiation, webhook processing, and refund status mutations.
- Errors: `400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`.

```json
{ "error": { "code": "SEAT_CONFLICT", "message": "Selected seat is no longer available", "requestId": "..." } }
```

## 2) Auth

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/auth/register` | Public | Register passenger (`role` forced to passenger) |
| POST | `/auth/login` | Public | Login |
| POST | `/auth/logout` | Authenticated | Logout/revoke session |
| GET | `/auth/me` | Authenticated | Current user |

## 3) Passenger APIs

| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/users/me` | all | Own profile |
| PATCH | `/users/me` | all | Update safe own-profile fields |
| GET | `/trains/search?fromStationId=&toStationId=&journeyDate=` | all | Search trains for segment/date |
| GET | `/occurrences/:id/availability?fromStationId=&toStationId=` | all | Segment-based seat availability |
| POST | `/bookings` | passenger | Create booking + temporary seat hold (idempotent) |
| GET | `/bookings/me` | all | Own bookings |
| GET | `/bookings/:id` | owner | Own booking detail (ownership enforced) |
| POST | `/bookings/:id/cancel` | owner | Cancel own eligible booking |
| POST | `/payments/initiate` | passenger/owner | Start payment for pending booking (idempotent, server-side) |
| GET | `/tickets/me` | all | Own tickets |
| GET | `/tickets/:id` | owner | Own ticket detail |
| POST | `/tickets/verify` | admin/super_admin (or verified checker role in future) | Verify QR/ticket reference |

### Booking create request
```json
{
  "occurrenceId": "...",
  "fromStationId": "...",
  "toStationId": "...",
  "seats": [{"coachCode":"A1","seatNumber":"12"}],
  "passengerName": "...",
  "passengerPhone": "..."
}
```
**Server rules:** validates segment order, checks overlap availability in transaction, creates `pending_payment` booking + `held` seats with 10-minute expiry (configurable), returns 409 on conflict.

### Payment webhook
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/payments/webhook/:provider` | Provider signature | Verify signature, dedupe event ID, verify payment server-side, transition booking/payment atomically |

## 4) Admin APIs (admin, super_admin)

| Method | Endpoint | Role | Description |
|---|---|---|---|
| CRUD | `/admin/stations` | admin, super_admin | Station management |
| CRUD | `/admin/routes` | admin, super_admin | Route management |
| CRUD | `/admin/trains` | admin, super_admin | Train management |
| CRUD | `/admin/schedules` | admin, super_admin | Schedule/occurrence management |
| GET/PATCH | `/admin/bookings` | admin, super_admin | Booking lookup/ops actions |
| GET | `/admin/payments` | admin, super_admin | Payment records |
| GET/PATCH | `/admin/refunds` | admin, super_admin | Refund status tracking (MVP manual flow; audited) |
| GET/PATCH | `/admin/passengers/:id` | admin, super_admin | Restricted passenger support actions |

## 5) Super-admin APIs (super_admin only)

| Method | Endpoint | Description |
|---|---|---|
| POST/GET/PATCH | `/admin/admin-users` | Create/update/deactivate admin accounts |
| POST | `/admin/admin-users/:id/role` | Assign/revoke admin role (audited) |
| GET/PATCH | `/admin/settings` | System settings |
| GET | `/admin/reports/*` | System-wide reports |
| GET | `/admin/audit-logs` | Audit logs |

**Server protections:** reject non-super_admin; reject self-role escalation; reject last-active-super_admin deactivation/demotion.

## 6) State transitions (server-enforced)

### Booking
- `pending_payment` -> `confirmed` (verified payment)
- `pending_payment` -> `expired` (hold timeout)
- `pending_payment` -> `cancelled` (user cancels before payment / admin ops)
- `confirmed` -> `cancelled` (eligible cancellation/ops; audited)

### Payment
- `initiated` -> `pending_verification` -> `paid`/`failed`
- `initiated` -> `failed`/`cancelled`
- `paid` -> `refunded` (if refund completed)

### Refund status (booking-level)
- `not_requested` -> `requested` -> `processing` -> `refunded`/`failed`
- `not_requested` -> `not_eligible`

## 7) Security/consistency rules
- Ownership check for all passenger booking/ticket/payment reads.
- Signature verification for webhooks.
- Idempotent processing for booking/payment/webhook/refund updates.
- No raw card data stored; server-side payment verification only.
- Audit logs for privileged/admin/super-admin actions.