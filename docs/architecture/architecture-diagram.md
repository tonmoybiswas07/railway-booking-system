# Architecture Diagram — Railway Ticket Booking System

## Status
- **Version:** 1.0 (proposal)
- **Date:** 2026-12-17

## 1) High-level system diagram

```text
+---------------------+        HTTPS         +-------------------------------+
|  Browser / Client   | ------------------> |  Vercel: apps/web (Next.js)   |
|  Passenger/Admin    | <------------------ |  UI + Tailwind + TS           |
+---------------------+                     +---------------+---------------+
                                                            |
                                                            | API calls (/api/v1/*)
                                                            v
                                            +-------------------------------+
                                            | Vercel: apps/api (Express)    |
                                            | Serverless Function Adapter   |
                                            | Zod + Auth + RBAC + Services  |
                                            +---------------+---------------+
                                                            |
                                                            | Mongoose
                                                            v
                                            +-------------------------------+
                                            | MongoDB Atlas (Replica Set)   |
                                            | users, bookings, seats, etc.  |
                                            +-------------------------------+

Payment Provider ---webhook (signed)---> /api/v1/payments/webhook/:provider

Vercel Cron (optional, bounded trigger) ---> /api/v1/internal/jobs/expire-holds
```

## 2) Modular monolith (API)

```text
Express App
├── middlewares: request-id -> auth -> rbac -> validate(Zod) -> error-handler
└── modules
    ├── auth
    ├── users
    ├── stations
    ├── trains
    ├── routes
    ├── schedules
    ├── search
    ├── bookings
    ├── payments
    └── tickets
```

## 3) Auth & RBAC flow

```text
Client -> POST /api/v1/auth/login
      -> Auth service validates credentials
      -> Session/token issued

Client -> Protected API request
      -> auth middleware verifies identity
      -> rbac middleware checks role (passenger/admin/super_admin)
      -> ownership check (for passenger-owned resources)
      -> controller/service executes
      -> audit log for privileged action
```

## 4) Booking + payment flow

```text
Search -> Availability -> Select seats -> Create booking

[Create Booking Transaction]
  validate segment + seats
  check overlapping seat_allocations (active/held)
  conflict? -> 409
  create booking (pending_payment, holdExpiresAt +10m)
  create seat_allocations (held)
  commit

[Payment]
  initiate payment (server-side, idempotent)
  provider checkout
  webhook (signature verified, idempotent)
  transaction:
    verify amount/currency/booking
    payment -> paid
    booking -> confirmed
    allocations -> confirmed
    create ticket
  commit
```

## 5) Expiry flow (no persistent Vercel worker)

```text
Vercel Cron / booking access check
  -> expiry service (bounded, idempotent)
  -> find held allocations where holdExpiresAt <= now
  -> transaction:
       allocations -> expired/released
       booking pending_payment -> expired
       audit/event
```

No Redis. No persistent worker on Vercel Functions. Move to external worker only if load requires.