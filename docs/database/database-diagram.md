# Database Diagram — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **Type:** Logical ER diagram (MongoDB/Mongoose)

## ER diagram (text)

```text
users (1) -----------------------------< bookings (many)
  |  \                                      | \
  |   \                                     |  \-------------------< tickets (1:1 per booking MVP)
  |    \                                    | 
  |     \                                   +----------------------< passengers (many)
  |      \                                  |
  |       \                                 +----------------------< payments (many) >----< refunds (many)
  |        \                                |
  |         \                               +----------------------< seat_allocations (many)
  |          \
  |           +----------------------------< audit_logs (many, actor)
  |
  +----------------------------------------< schedules.createdBy

stations (1) -----------------------------< routes.stops[] (embedded many)
   |   \
   |    +----------------------------------< bookings.fromStationId / toStationId
   |
trains (1) --------------------------------< schedules (many)
routes (1) --------------------------------< schedules (many)

schedules (1) -----------------------------< coaches (many)
schedules (1) -----------------------------< service_occurrences (many)

service_occurrences (1) -------------------< seats (many)
coaches (1) -------------------------------< seats (many)

service_occurrences (1) -------------------< seat_allocations (many)
seats (1) ---------------------------------< seat_allocations (many)

bookings (1) ------------------------------< seat_allocations (many)
bookings (1) ------------------------------< payments (many)
payments (1) ------------------------------< refunds (many)
bookings (1) ------------------------------< tickets (1)
```

## Key flow (booking)

```text
Passenger (users.role=passenger)
  -> search schedules/service_occurrences by route + journeyDate
  -> view seats + existing seat_allocations for segment overlap
  -> create booking (pending_payment, holdExpiresAt)
  -> create seat_allocations (held)
  -> initiate payment (pending_verification)
  -> verify webhook/server-side
  -> confirm booking + confirm seat_allocations + create ticket
```

## Concurrency boundary (transaction)

```text
BEGIN TRANSACTION
  1. Read seats for occurrence
  2. Find active overlapping seat_allocations for same seat IDs
  3. If conflict -> ABORT (409)
  4. Insert booking (pending_payment)
  5. Insert seat_allocations (held, holdExpiresAt)
COMMIT

-- worker/job (not TTL-only) --
  expire held allocations past holdExpiresAt -> release seats + mark booking expired
```

## Notes
- `seat_allocations` is the source of truth for segment availability.
- `service_occurrences` is included to support journey-date inventory.
- All required collections exist: users, stations, trains, routes, schedules, coaches, seats, bookings, passengers, seat_allocations, payments, refunds, audit_logs.