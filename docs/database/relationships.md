# Database Relationships — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **ODM:** Mongoose references (`ObjectId` refs)

## 1) Relationship map

| From | Field | To | Cardinality | Notes |
|---|---|---|---|---|
| routes.stops[] | stationId | stations._id | many route-stops to one station | ordered stops define segment order |
| schedules | trainId | trains._id | many schedules to one train |  |
| schedules | routeId | routes._id | many schedules to one route |  |
| schedules | createdBy | users._id | many to one | admin/super_admin actor |
| coaches | scheduleId | schedules._id | many coaches to one schedule | template/config |
| coaches | occurrenceId | service_occurrences._id | optional many to one | occurrence-specific override (optional) |
| service_occurrences | scheduleId | schedules._id | many to one |  |
| service_occurrences | trainId | trains._id | many to one | denormalized for search |
| service_occurrences | routeId | routes._id | many to one | denormalized for search |
| seats | occurrenceId | service_occurrences._id | many seats to one occurrence | physical inventory |
| seats | coachId | coaches._id | many seats to one coach |  |
| bookings | userId | users._id | many bookings to one passenger user | ownership |
| bookings | occurrenceId | service_occurrences._id | many to one |  |
| bookings | fromStationId/toStationId | stations._id | many to one | segment endpoints |
| bookings | seatIds[] | seats._id | many to many (bounded) | max 6 seats |
| passengers | bookingId | bookings._id | many to one | passenger rows per booking |
| passengers | seatId | seats._id | optional many to one | seat assignment |
| seat_allocations | occurrenceId | service_occurrences._id | many to one | critical for overlap checks |
| seat_allocations | seatId | seats._id | many to one | one seat, many segment allocations over time (non-overlapping active) |
| seat_allocations | bookingId | bookings._id | many to one |  |
| seat_allocations | userId | users._id | many to one | hold owner |
| payments | bookingId | bookings._id | many to one | payment attempts/history |
| payments | userId | users._id | many to one |  |
| refunds | bookingId | bookings._id | many to one |  |
| refunds | paymentId | payments._id | many to one |  |
| refunds | requestedBy/processedBy | users._id | many to one |  |
| tickets | bookingId | bookings._id | one to one (MVP) | unique bookingId |
| tickets | userId | users._id | many to one | ownership |
| audit_logs | actorUserId | users._id | many to one | nullable for system |
| audit_logs | entityId | polymorphic | many to one | by entityType |

## 2) Reference vs embed decisions

### Referenced (separate collections)
- `users`, `stations`, `trains`, `routes`, `schedules`, `coaches`, `seats`, `service_occurrences`, `bookings`, `payments`, `refunds`, `tickets`, `audit_logs`: core entities with independent lifecycle.
- `seat_allocations`: separate collection for concurrency-safe overlap queries and indexing.
- `passengers`: separate collection for flexible passenger rows and queries.

### Embedded (small subdocuments)
- `routes.stops[]`: ordered stop list (small, read together).
- `bookings.seats[]` snapshot: denormalized seat summary for quick display/history (source of truth for allocation remains `seat_allocations`).

## 3) Booking integrity relationships (critical)
- `bookings` is the business record.
- `seat_allocations` is the concurrency-control record for segment availability.
- `payments` is the financial attempt/verification record.
- `tickets` is issued only after confirmed payment/booking.
- `audit_logs` records privileged/state-changing actions.

## 4) Segment model
- Route stop order gives a linear segment axis (`stopOrder`).
- Booking/allocation stores `fromStopOrder` and `toStopOrder`.
- A seat can be sold for non-overlapping segments of the same occurrence.

## 5) History preservation
- Bookings, payments, refunds, and audit logs are append/history-oriented.
- Status changes are recorded; records are not physically deleted in normal operation.
- Users may be soft-deactivated (status), not removed when linked to history.