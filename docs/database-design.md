# Database Design — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **Version:** 1.1 (MVP business rules aligned)
- **DB:** MongoDB Atlas (replica set required for transactions)
- **ODM:** Mongoose
- **Approval:** Awaiting approval

## 1) Design principles
- MongoDB is the system of record.
- Use Mongoose schemas/models with strict validation and enums.
- Use transactions for booking hold/confirm/cancel/payment-state transitions that touch multiple documents.
- Prevent double booking with unique keys + segment-overlap checks + transactions.
- Preserve booking/payment/audit history.
- Never store raw card data, passwords, or secrets.

## 2) Core collections (MVP)

### 2.1 `users`
```js
{
  _id: ObjectId,
  role: { type: String, enum: ['passenger','admin','super_admin'], required: true },
  name: String,
  email: String, // lowercase unique
  phone: String,
  passwordHash: String,
  status: { type: String, enum: ['active','inactive','locked'], default: 'active' },
  createdBy: ObjectId, // null for public passenger registration
  updatedBy: ObjectId,
  createdAt: Date,
  updatedAt: Date
}
```
**Indexes:** unique `{ email: 1 }`, `{ role: 1, status: 1 }`.

### 2.2 `stations`
```js
{ _id, code: String, name: String, city: String, isActive: Boolean, createdAt, updatedAt }
```
**Indexes:** unique `{ code: 1 }`.

### 2.3 `routes`
Ordered stops define segment order.
```js
{
  _id,
  name: String,
  stops: [{ stationId: ObjectId, stopOrder: Number, arrivalOffsetMinutes: Number, departureOffsetMinutes: Number }],
  isActive: Boolean,
  createdAt, updatedAt
}
```
**Rules:** `stopOrder` unique within route; minimum 2 stops.

### 2.4 `trains`
```js
{ _id, trainNumber: String, name: String, isActive: Boolean, createdAt, updatedAt }
```
**Index:** unique `{ trainNumber: 1 }`.

### 2.5 `schedules`
```js
{
  _id,
  trainId: ObjectId,
  routeId: ObjectId,
  name: String,
  operatingDays: [Number], // 0-6
  coachTemplate: [{ coachCode: String, classCode: String, seatCount: Number }],
  isActive: Boolean,
  createdBy: ObjectId,
  createdAt, updatedAt
}
```

### 2.6 `service_occurrences`
```js
{
  _id,
  scheduleId: ObjectId,
  trainId: ObjectId,
  routeId: ObjectId,
  journeyDate: String, // YYYY-MM-DD (origin departure date)
  status: { type: String, enum: ['scheduled','cancelled','completed'], default: 'scheduled' },
  createdAt, updatedAt
}
```
**Index:** unique `{ trainId: 1, routeId: 1, journeyDate: 1 }` (confirm final uniqueness).

### 2.7 `seat_inventory`
One document per physical seat per occurrence.
```js
{
  _id,
  occurrenceId: ObjectId,
  coachCode: String,
  seatNumber: String,
  classCode: String,
  seatKey: String, // `${occurrenceId}:${coachCode}:${seatNumber}`
  createdAt, updatedAt
}
```
**Indexes:** unique `{ seatKey: 1 }`, `{ occurrenceId: 1, coachCode: 1, seatNumber: 1 }`.

### 2.8 `seat_holds` (or booking-seat allocations)
Tracks segment holds/bookings for overlap checks.
```js
{
  _id,
  occurrenceId: ObjectId,
  seatId: ObjectId,
  bookingId: ObjectId,
  userId: ObjectId,
  fromStopOrder: Number,
  toStopOrder: Number,
  status: { type: String, enum: ['held','confirmed','released'], default: 'held' },
  holdExpiresAt: Date,
  idempotencyKey: String,
  createdAt, updatedAt
}
```
**Indexes:**
- `{ occurrenceId: 1, seatId: 1, status: 1 }`
- `{ bookingId: 1 }`
- `{ holdExpiresAt: 1, status: 1 }`
- unique partial/sparse for active idempotency if needed `{ userId: 1, idempotencyKey: 1 }`

**Overlap rule (application query):** active allocation conflicts when same seat and `requested.fromStopOrder < existing.toStopOrder && requested.toStopOrder > existing.fromStopOrder` and status in [`held` not expired, `confirmed`].

### 2.9 `bookings`
```js
{
  _id,
  bookingRef: String, // unique human-friendly ref
  userId: ObjectId,
  occurrenceId: ObjectId,
  scheduleId: ObjectId,
  fromStationId: ObjectId,
  toStationId: ObjectId,
  fromStopOrder: Number,
  toStopOrder: Number,
  seats: [{ seatId: ObjectId, coachCode: String, seatNumber: String, classCode: String, fare: Number }],
  passengerName: String,
  passengerPhone: String,
  totalAmount: Number,
  currency: String,
  status: { type: String, enum: ['pending_payment','confirmed','cancelled','expired'], default: 'pending_payment' },
  refundStatus: { type: String, enum: ['not_requested','requested','processing','refunded','failed','not_eligible'], default: 'not_requested' },
  holdExpiresAt: Date,
  idempotencyKey: String,
  confirmedAt: Date,
  cancelledAt: Date,
  cancelReason: String,
  createdAt, updatedAt
}
```
**Indexes:** unique `{ bookingRef: 1 }`, `{ userId: 1, createdAt: -1 }`, `{ occurrenceId: 1, status: 1 }`, unique sparse `{ userId: 1, idempotencyKey: 1 }`.

### 2.10 `payments`
```js
{
  _id,
  bookingId: ObjectId,
  userId: ObjectId,
  provider: String,
  providerOrderId: String,
  providerPaymentId: String,
  providerEventId: String,
  amount: Number,
  currency: String,
  status: { type: String, enum: ['initiated','pending_verification','paid','failed','cancelled','refunded'], default: 'initiated' },
  idempotencyKey: String,
  verifiedAt: Date,
  failureReason: String,
  createdAt, updatedAt
}
```
**Indexes:** `{ bookingId: 1 }`, unique sparse `{ provider: 1, providerOrderId: 1 }`, unique sparse `{ provider: 1, providerPaymentId: 1 }`, unique sparse `{ provider: 1, providerEventId: 1 }`.

### 2.11 `tickets`
```js
{
  _id,
  ticketRef: String, // unique
  bookingId: ObjectId,
  userId: ObjectId,
  occurrenceId: ObjectId,
  qrTokenHash: String, // hash/opaque token reference; not raw secret
  status: { type: String, enum: ['active','cancelled','used'], default: 'active' },
  issuedAt: Date,
  createdAt, updatedAt
}
```
**Indexes:** unique `{ ticketRef: 1 }`, unique `{ bookingId: 1 }`.

### 2.12 `audit_logs`
```js
{
  _id,
  actorUserId: ObjectId,
  actorRole: String,
  action: String,
  entityType: String,
  entityId: ObjectId,
  before: Object,
  after: Object,
  metadata: Object,
  requestId: String,
  createdAt: Date
}
```
**Indexes:** `{ entityType: 1, entityId: 1, createdAt: -1 }`, `{ actorUserId: 1, createdAt: -1 }`.

### 2.13 `system_settings`
```js
{ _id, key: String, value: mongoose.Schema.Types.Mixed, updatedBy: ObjectId, updatedAt: Date }
```
**Index:** unique `{ key: 1 }`.

## 3) Transaction boundaries (Mongoose sessions)

### Hold/create booking
Transaction:
1. Validate occurrence, segment, seats.
2. Check overlapping active holds/bookings for selected seats.
3. Create booking (`pending_payment`, holdExpiresAt).
4. Create seat_hold rows (`held`).
5. Commit; on conflict abort and return 409.

### Confirm payment
Transaction (idempotent):
1. Verify provider payment server-side/webhook signature.
2. Lock/find booking by id + status.
3. Mark payment `paid`.
4. Mark booking `confirmed`.
5. Mark seat_holds `confirmed`.
6. Create ticket.
7. Commit.

### Expire/cancel
Transaction:
1. Mark booking expired/cancelled (valid transition only).
2. Release seat_holds.
3. Update refund/payment status as needed.
4. Audit log.

## 4) Concurrency and integrity rules
- Unique `seatKey` prevents duplicate seat inventory rows.
- Segment overlap query prevents same-seat double booking on overlapping segments.
- Transaction + conditional status checks prevent race conditions.
- `idempotencyKey` prevents duplicate booking/payment actions on retries.
- Webhook dedupe via unique provider event ID.
- State machine enforced in service layer.

## 5) Assumptions
- Seat fares are simple fixed values per class/route or schedule config (MVP).
- One ticket per booking (group seat booking uses one booking/ticket record).
- Journey date stored as `YYYY-MM-DD` string for simple matching.

## 6) Unresolved decisions
- Final uniqueness for `service_occurrences` when multiple schedules exist.
- Whether to store seat holds in booking subdocument vs separate `seat_holds` collection (separate collection recommended for overlap queries).
- Fare model details (per seat class fixed vs per route-segment).
- Gateway-specific payment fields.