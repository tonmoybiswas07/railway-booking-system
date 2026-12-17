# MongoDB Collections (Mongoose Design) — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **Version:** 1.0 (final design proposal)
- **DB:** MongoDB Atlas replica set (transactions required)
- **ODM:** Mongoose (`strict: true`, timestamps enabled)
- **Approval:** Awaiting approval

## Global conventions
- All collections use Mongoose `timestamps: true` (`createdAt`, `updatedAt`).
- Primary key: `_id: ObjectId` (default).
- Use enums, `required`, `min/max`, `trim`, `lowercase`, and custom validators.
- Monetary values stored as integer minor units (`amountMinor`) or Decimal128 (decision below); MVP recommendation: integer minor units.
- Dates/times: ISO `Date` for timestamps; `journeyDate` as `YYYY-MM-DD` string; schedule stop times as minutes/offsets plus day offset.
- Never store raw card data, passwords, tokens, or secrets.

---

## 1) `users`
**Purpose:** Authenticated accounts for all 3 roles.

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| role | String enum | Yes | `passenger`, `admin`, `super_admin` only |
| name | String | Yes | trim, 2-100 chars |
| email | String | Yes | lowercase, trim, unique, valid email |
| phone | String | No | optional, normalized format |
| passwordHash | String | Yes | hashed password only |
| status | String enum | Yes | `active`, `inactive`, `locked` (default `active`) |
| createdBy | ObjectId ref `users` | No | null for public passenger registration |
| updatedBy | ObjectId ref `users` | No | actor for admin changes |
| lastLoginAt | Date | No |  |
| createdAt/updatedAt | Date | Yes | timestamps |

**Relationships:** referenced by bookings, payments, refunds, audit_logs, createdBy/updatedBy.
**Indexes:** unique `{email:1}`, `{role:1,status:1}`.

---

## 2) `stations`
**Purpose:** Railway stations master data.

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| code | String | Yes | uppercase, unique, 2-10 chars |
| name | String | Yes | trim |
| city | String | No |  |
| isActive | Boolean | Yes | default true |
| createdAt/updatedAt | Date | Yes | timestamps |

**Relationships:** referenced by routes.stops.stationId, bookings from/to.
**Indexes:** unique `{code:1}`, `{name:1}`.

---

## 3) `trains`
**Purpose:** Train master data.

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| trainNumber | String | Yes | unique |
| name | String | Yes |  |
| isActive | Boolean | Yes | default true |
| createdAt/updatedAt | Date | Yes | timestamps |

**Relationships:** referenced by schedules, bookings.
**Indexes:** unique `{trainNumber:1}`.

---

## 4) `routes`
**Purpose:** Ordered station stops for a route (supports multi-stop segments).

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| code | String | Yes | unique route code |
| name | String | Yes |  |
| stops | Array<Object> | Yes | min 2 stops |
| stops[].stationId | ObjectId ref `stations` | Yes | valid station |
| stops[].stopOrder | Number | Yes | integer, starts at 1, unique within route |
| stops[].arrivalOffsetMinutes | Number | No | null for origin; >=0 |
| stops[].departureOffsetMinutes | Number | No | null for destination; >= arrivalOffsetMinutes |
| stops[].dayOffset | Number | Yes | integer >=0 (overnight support) |
| isActive | Boolean | Yes | default true |
| createdAt/updatedAt | Date | Yes | timestamps |

**Validation rules:** no duplicate station stopOrder; first stop has no arrival; last stop has no departure; offsets monotonic by stopOrder.
**Relationships:** referenced by schedules/bookings.
**Indexes:** unique `{code:1}`, `{ "stops.stationId": 1 }`.

---

## 5) `schedules`
**Purpose:** Train service template on a route (times, operating days, coach template).

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| trainId | ObjectId ref `trains` | Yes |  |
| routeId | ObjectId ref `routes` | Yes |  |
| scheduleCode | String | Yes | unique |
| departureTime | String | Yes | `HH:mm` origin departure |
| arrivalTime | String | Yes | `HH:mm` destination arrival |
| operatingDays | [Number] | Yes | values 0-6 (Sun-Sat), min 1 |
| status | String enum | Yes | `active`, `inactive` |
| effectiveFrom | Date | No | optional MVP |
| effectiveTo | Date | No | optional MVP |
| createdBy | ObjectId ref `users` | Yes | admin/super_admin |
| createdAt/updatedAt | Date | Yes | timestamps |

**Relationships:** trainId, routeId, used to generate service occurrence context; coaches may reference schedule.
**Indexes:** unique `{scheduleCode:1}`, `{trainId:1,routeId:1,status:1}`.

---

## 6) `coaches`
**Purpose:** Coach configuration for a schedule/service occurrence.

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| scheduleId | ObjectId ref `schedules` | Yes | owning schedule |
| occurrenceId | ObjectId ref `service_occurrences` | No | null for template; set for occurrence-specific coach (MVP optional) |
| coachCode | String | Yes | e.g. `A1`, `S2` |
| classCode | String | Yes | e.g. `AC`, `SLEEPER`, `NON_AC` |
| seatCount | Number | Yes | integer > 0 |
| isActive | Boolean | Yes | default true |
| createdAt/updatedAt | Date | Yes | timestamps |

**Relationships:** belongs to schedule (and optionally occurrence); seats reference coach.
**Indexes:** unique `{scheduleId:1, coachCode:1, occurrenceId:1}` (sparse/null handling defined at implementation), `{scheduleId:1}`.

---

## 7) `seats`
**Purpose:** Physical seat inventory (per occurrence for booking safety).

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| occurrenceId | ObjectId ref `service_occurrences` | Yes | seat belongs to a specific journey occurrence |
| coachId | ObjectId ref `coaches` | Yes |  |
| coachCode | String | Yes | denormalized for fast reads |
| seatNumber | String | Yes | e.g. `1A`, `12` |
| classCode | String | Yes | denormalized |
| seatKey | String | Yes | `${occurrenceId}:${coachCode}:${seatNumber}` unique |
| isActive | Boolean | Yes | default true |
| createdAt/updatedAt | Date | Yes | timestamps |

**Relationships:** occurrenceId, coachId; referenced by seat_allocations/bookings.
**Indexes:** unique `{seatKey:1}`, unique `{occurrenceId:1, coachCode:1, seatNumber:1}`, `{occurrenceId:1,classCode:1}`.

---

## 8) `service_occurrences` (supporting collection, required by business rules)
**Purpose:** Bookable train run for a journey date. (Needed for journey date + seat inventory; referenced by seats/bookings.)

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| scheduleId | ObjectId ref `schedules` | Yes |  |
| trainId | ObjectId ref `trains` | Yes | denormalized |
| routeId | ObjectId ref `routes` | Yes | denormalized |
| journeyDate | String | Yes | `YYYY-MM-DD` |
| status | String enum | Yes | `scheduled`, `cancelled`, `completed` |
| departureAt | Date | Yes | actual origin departure datetime |
| arrivalAt | Date | Yes | actual destination arrival datetime |
| createdAt/updatedAt | Date | Yes | timestamps |

**Indexes:** unique `{scheduleId:1, journeyDate:1}`, `{journeyDate:1, routeId:1,status:1}`.

> Note: This collection is required to implement the approved journey-date/occurrence rules even though not listed by name in the prompt's 13 collections.

---

## 9) `bookings`
**Purpose:** Booking header and lifecycle.

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| bookingRef | String | Yes | unique human-readable reference |
| userId | ObjectId ref `users` | Yes | passenger owner |
| occurrenceId | ObjectId ref `service_occurrences` | Yes |  |
| scheduleId | ObjectId ref `schedules` | Yes | snapshot ref |
| fromStationId | ObjectId ref `stations` | Yes |  |
| toStationId | ObjectId ref `stations` | Yes | must differ from fromStationId |
| fromStopOrder | Number | Yes | integer >=1 |
| toStopOrder | Number | Yes | > fromStopOrder |
| journeyDate | String | Yes | denormalized |
| seatIds | [ObjectId] ref `seats` | Yes | min 1, max 6 |
| totalAmountMinor | Number | Yes | integer >=0 |
| currency | String | Yes | ISO-like code, e.g. `BDT` |
| status | String enum | Yes | `pending_payment`,`confirmed`,`cancelled`,`expired` |
| paymentStatus | String enum | Yes | `unpaid`,`pending`,`paid`,`failed`,`refunded` |
| holdExpiresAt | Date | Yes | for pending holds |
| idempotencyKey | String | Yes | client-generated/request-scoped unique key |
| confirmedAt | Date | No |  |
| cancelledAt | Date | No |  |
| cancelledBy | ObjectId ref `users` | No |  |
| cancelReason | String | No |  |
| createdAt/updatedAt | Date | Yes | timestamps |

**Indexes:** unique `{bookingRef:1}`, unique `{userId:1,idempotencyKey:1}`, `{userId:1,createdAt:-1}`, `{occurrenceId:1,status:1}`.

---

## 10) `passengers`
**Purpose:** Passenger details for a booking (supports multi-passenger booking rows).

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| bookingId | ObjectId ref `bookings` | Yes |  |
| userId | ObjectId ref `users` | Yes | booking owner |
| fullName | String | Yes | trim |
| age | Number | No | integer 0-120 |
| gender | String enum | No | `male`,`female`,`other`,`unspecified` |
| phone | String | No |  |
| seatId | ObjectId ref `seats` | No | one seat per passenger row (MVP simple) |
| createdAt/updatedAt | Date | Yes | timestamps |

**Indexes:** `{bookingId:1}`, `{userId:1}`.

---

## 11) `seat_allocations`
**Purpose:** Critical collection for segment-based holds/bookings and double-booking prevention.

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| occurrenceId | ObjectId ref `service_occurrences` | Yes |  |
| seatId | ObjectId ref `seats` | Yes |  |
| bookingId | ObjectId ref `bookings` | Yes |  |
| userId | ObjectId ref `users` | Yes |  |
| fromStationId | ObjectId ref `stations` | Yes |  |
| toStationId | ObjectId ref `stations` | Yes |  |
| fromStopOrder | Number | Yes | integer |
| toStopOrder | Number | Yes | > fromStopOrder |
| status | String enum | Yes | `held`,`confirmed`,`released`,`expired` |
| holdExpiresAt | Date | Yes | used by expiry worker/job |
| idempotencyKey | String | Yes | booking attempt key |
| releasedAt | Date | No |  |
| createdAt/updatedAt | Date | Yes | timestamps |

**Validation rules:** `toStopOrder > fromStopOrder`; status transitions controlled by service layer.
**Indexes:** `{occurrenceId:1,seatId:1,status:1}`, `{bookingId:1}`, `{holdExpiresAt:1,status:1}`, `{occurrenceId:1,seatId:1,fromStopOrder:1,toStopOrder:1,status:1}`.

**Double-booking rule:** before creating/confirming allocation, transaction checks existing active allocations for same `occurrenceId+seatId` with overlapping segment.

---

## 12) `payments`
**Purpose:** Payment attempts/verification state.

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| bookingId | ObjectId ref `bookings` | Yes |  |
| userId | ObjectId ref `users` | Yes |  |
| provider | String | Yes | gateway name |
| providerOrderId | String | No | gateway order/intent id |
| providerPaymentId | String | No | gateway payment id |
| providerEventId | String | No | webhook event id (dedupe) |
| idempotencyKey | String | Yes | payment initiation key |
| amountMinor | Number | Yes | integer >=0 |
| currency | String | Yes |  |
| status | String enum | Yes | `initiated`,`pending_verification`,`paid`,`failed`,`cancelled`,`refunded` |
| verificationMethod | String enum | No | `api`,`webhook`,`manual` |
| verifiedAt | Date | No |  |
| failureReason | String | No | safe code/message |
| createdAt/updatedAt | Date | Yes | timestamps |

**Indexes:** `{bookingId:1,createdAt:-1}`, unique sparse `{provider:1,providerOrderId:1}`, unique sparse `{provider:1,providerPaymentId:1}`, unique sparse `{provider:1,providerEventId:1}`, unique `{bookingId:1,idempotencyKey:1}`.

---

## 13) `refunds`
**Purpose:** Refund tracking/history.

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| bookingId | ObjectId ref `bookings` | Yes |  |
| paymentId | ObjectId ref `payments` | Yes |  |
| userId | ObjectId ref `users` | Yes |  |
| amountMinor | Number | Yes | integer >0 |
| currency | String | Yes |  |
| reasonCode | String | Yes | e.g. `PASSENGER_CANCELLED`,`OPS_CANCELLED` |
| status | String enum | Yes | `requested`,`processing`,`refunded`,`failed`,`not_eligible` |
| providerRefundId | String | No |  |
| idempotencyKey | String | Yes |  |
| requestedBy | ObjectId ref `users` | Yes |  |
| processedBy | ObjectId ref `users` | No | admin/super_admin |
| requestedAt | Date | Yes |  |
| processedAt | Date | No |  |
| createdAt/updatedAt | Date | Yes | timestamps |

**Indexes:** `{bookingId:1,createdAt:-1}`, unique sparse `{providerRefundId:1}`, unique `{bookingId:1,idempotencyKey:1}`.

---

## 14) `audit_logs`
**Purpose:** Immutable audit trail for privileged/critical actions.

| Field | Type | Required | Notes / Validation |
|---|---|---:|---|
| actorUserId | ObjectId ref `users` | No | null for system actions |
| actorRole | String enum | No | `passenger`,`admin`,`super_admin`,`system` |
| action | String | Yes | e.g. `BOOKING_CONFIRMED`,`ROLE_CHANGED` |
| entityType | String | Yes | e.g. `booking`,`payment`,`user` |
| entityId | ObjectId | Yes |  |
| before | Object | No | redacted snapshot |
| after | Object | No | redacted snapshot |
| metadata | Object | No | safe metadata only |
| requestId | String | No | correlation |
| createdAt/updatedAt | Date | Yes | timestamps (updates should be disallowed by convention) |

**Indexes:** `{entityType:1,entityId:1,createdAt:-1}`, `{actorUserId:1,createdAt:-1}`, `{action:1,createdAt:-1}`.

## Notes on required collection names
All required collections are included: `users`, `stations`, `trains`, `routes`, `schedules`, `coaches`, `seats`, `bookings`, `passengers`, `seat_allocations`, `payments`, `refunds`, `audit_logs`.  
`service_occurrences` is added as a supporting collection because journey-date and per-occurrence seat inventory are required by the approved business rules.