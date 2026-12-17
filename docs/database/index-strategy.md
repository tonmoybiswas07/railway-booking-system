# Index Strategy — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **DB:** MongoDB Atlas replica set
- **Goal:** protect booking/payment integrity and keep MVP queries fast

## 1) Critical integrity indexes

| Collection | Index | Type | Purpose |
|---|---|---|---|
| users | `{ email: 1 }` | unique | prevent duplicate accounts |
| stations | `{ code: 1 }` | unique | station identity |
| trains | `{ trainNumber: 1 }` | unique | train identity |
| routes | `{ code: 1 }` | unique | route identity |
| schedules | `{ scheduleCode: 1 }` | unique | schedule identity |
| service_occurrences | `{ scheduleId: 1, journeyDate: 1 }` | unique | one occurrence per schedule/date |
| coaches | `{ scheduleId: 1, coachCode: 1, occurrenceId: 1 }` | unique | prevent duplicate coach rows |
| seats | `{ seatKey: 1 }` | unique | prevent duplicate seat inventory rows |
| seats | `{ occurrenceId: 1, coachCode: 1, seatNumber: 1 }` | unique | physical seat uniqueness per occurrence |
| bookings | `{ bookingRef: 1 }` | unique | ticket/booking reference integrity |
| bookings | `{ userId: 1, idempotencyKey: 1 }` | unique | prevent duplicate booking retries |
| payments | `{ provider: 1, providerEventId: 1 }` | unique, sparse | webhook dedupe |
| payments | `{ provider: 1, providerOrderId: 1 }` | unique, sparse | prevent duplicate provider order mapping |
| payments | `{ bookingId: 1, idempotencyKey: 1 }` | unique | prevent duplicate payment initiation |
| refunds | `{ bookingId: 1, idempotencyKey: 1 }` | unique | prevent duplicate refund requests |
| tickets | `{ ticketRef: 1 }` | unique | ticket reference integrity |
| tickets | `{ bookingId: 1 }` | unique | one ticket per booking (MVP) |

## 2) Query/performance indexes

| Collection | Index | Purpose |
|---|---|---|
| users | `{ role: 1, status: 1 }` | admin/user management filters |
| routes | `{ "stops.stationId": 1 }` | route lookup by station |
| schedules | `{ trainId: 1, routeId: 1, status: 1 }` | schedule lookup |
| service_occurrences | `{ journeyDate: 1, routeId: 1, status: 1 }` | train search by date/route |
| seats | `{ occurrenceId: 1, classCode: 1 }` | seat map/availability |
| seat_allocations | `{ occurrenceId: 1, seatId: 1, status: 1 }` | active allocation lookup |
| seat_allocations | `{ occurrenceId: 1, seatId: 1, fromStopOrder: 1, toStopOrder: 1, status: 1 }` | segment-overlap checks |
| seat_allocations | `{ bookingId: 1 }` | booking allocations |
| seat_allocations | `{ holdExpiresAt: 1, status: 1 }` | expiry worker scan (not sole release mechanism) |
| bookings | `{ userId: 1, createdAt: -1 }` | my bookings |
| bookings | `{ occurrenceId: 1, status: 1 }` | admin/ops booking lookup |
| payments | `{ bookingId: 1, createdAt: -1 }` | payment history |
| refunds | `{ bookingId: 1, createdAt: -1 }` | refund history |
| audit_logs | `{ entityType: 1, entityId: 1, createdAt: -1 }` | entity audit timeline |
| audit_logs | `{ actorUserId: 1, createdAt: -1 }` | actor audit timeline |

## 3) Concurrency strategy (index + transaction)

### Duplicate seat reservation prevention
1. Start MongoDB session/transaction.
2. Load requested seats by `occurrenceId + coachCode + seatNumber` (or seatIds).
3. Query `seat_allocations` for same `occurrenceId` and seatIds where status is active (`held` with unexpired hold OR `confirmed`) and segment overlaps:
   - overlap when `requested.fromStopOrder < existing.toStopOrder && requested.toStopOrder > existing.fromStopOrder`.
4. If any conflict: abort and return `409`.
5. Insert booking (`pending_payment`) and `seat_allocations` (`held`, `holdExpiresAt`).
6. Commit.

### Why indexes matter
- `{occurrenceId, seatId, status}` narrows candidate allocations.
- uniqueness (`seatKey`, booking/payment idempotency) blocks duplicate records.
- transaction ensures all-or-nothing.

## 4) Temporary holds and expiration
- `seat_allocations.status='held'` with `holdExpiresAt`.
- **Do not rely on TTL indexes alone** to release expired seats.
- Use an expiry worker/job that:
  - finds expired held allocations (`holdExpiresAt <= now`, `status='held'`),
  - marks allocations `expired`/`released`,
  - marks booking `expired` if still `pending_payment`,
  - records audit/event.
- Optional TTL can only be used for cleanup of non-authoritative ephemeral records, not seat-release correctness.

## 5) Duplicate payment processing prevention
- Unique sparse `{provider, providerEventId}` for webhook dedupe.
- Unique `{bookingId, idempotencyKey}` for initiation retries.
- Transaction for state transition: verify provider -> mark payment paid -> confirm booking -> confirm allocations -> create ticket.
- If event already processed, return idempotent success (no second side effect).

## 6) Operational notes
- Create indexes in migration/bootstrap before production traffic.
- Monitor slow queries and Atlas index suggestions.
- Keep index count minimal for write-heavy booking paths.
- Use `explain()` for search/availability/overlap queries during testing.