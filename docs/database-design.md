# Database Design — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **DB:** MongoDB Atlas (replica set required for transactions)
- **ODM:** Mongoose (planned)
- **Approval:** Awaiting approval

## 1) Design principles
- MongoDB is the system of record.
- Use transactions for multi-document booking/payment-critical operations.
- Preserve historical/audit records (no silent overwrite for critical entities).
- Enforce least privilege at app layer; DB users are also least-privilege.
- Never store raw card data or secrets.

## 2) Core collections

### 2.1 `users`
Stores all authenticated principals (exactly 3 roles).

```js
{
  _id: ObjectId,
  role: "passenger" | "admin" | "super_admin", // required, enum only
  name: String,
  email: String,           // normalized lowercase
  phone: String,           // optional
  passwordHash: String,    // never plain text
  status: "active" | "inactive" | "locked",
  emailVerifiedAt: Date,
  lastLoginAt: Date,
  createdBy: ObjectId,     // null for self-registered passenger
  updatedBy: ObjectId,
  createdAt: Date,
  updatedAt: Date,
  deletedAt: Date          // optional soft delete
}
```

**Constraints/indexes:**
- unique index: `{ email: 1 }`
- index: `{ role: 1, status: 1 }`
- optional unique sparse: `{ phone: 1 }`

**Role rules (application-enforced, critical):**
- Public registration endpoint sets `role="passenger"` server-side.
- Role changes allowed only by authenticated `super_admin`.
- Prevent self-role escalation (`role` ignored on self-profile updates).
- Prevent deactivating/demoting last active `super_admin`.

### 2.2 `sessions` or `refresh_tokens` (if token auth used)
```js
{
  _id: ObjectId,
  userId: ObjectId,
  tokenHash: String,
  expiresAt: Date,
  revokedAt: Date,
  createdAt: Date,
  ipHash: String,
  userAgentHash: String
}
```
Indexes: `{ userId: 1, expiresAt: 1 }`, `{ tokenHash: 1 }` unique.

### 2.3 `stations`
```js
{ _id, code, name: { en, bn }, city, active, createdAt, updatedAt }
```
Indexes: unique `{ code: 1 }`, text/search index for names/codes.

### 2.4 `trains`
```js
{ _id, trainNumber, name, operator, active, metadata, createdAt, updatedAt }
```
Unique `{ trainNumber: 1 }`.

### 2.5 `routes`
```js
{ _id, name, stationIds: [ObjectId], stops: [{ stationId, order, arrivalOffsetMin, departureOffsetMin }], active, createdAt, updatedAt }
```

### 2.6 `schedules` / `schedule_versions`
Preserve history; do not overwrite published schedule in place.

```js
{
  _id, trainId, routeId, version, status: "draft"|"published"|"superseded",
  effectiveFrom, effectiveTo,
  departureTime, arrivalTime,
  stops: [{ stationId, arrivalTime, departureTime, platform? }],
  createdBy, approvedBy, createdAt
}
```
Indexes: `{ trainId: 1, effectiveFrom: 1 }`, `{ routeId: 1 }`.

### 2.7 `service_occurrences`
Specific train run/date.
```js
{ _id, scheduleVersionId, trainId, routeId, serviceDate, status, currentDelayMin, createdAt, updatedAt }
```
Unique/index: `{ trainId: 1, serviceDate: 1, scheduleVersionId: 1 }` (final key to confirm).

### 2.8 `seat_inventory`
```js
{
  _id, occurrenceId, coachCode, seatNumber, classCode,
  status: "available"|"held"|"booked"|"blocked",
  holdExpiresAt, bookingId, version, updatedAt
}
```
**Critical indexes:**
- unique `{ occurrenceId: 1, coachCode: 1, seatNumber: 1 }`
- `{ occurrenceId: 1, status: 1 }`
- `{ holdExpiresAt: 1 }` (for expiry worker)

### 2.9 `bookings`
```js
{
  _id, bookingRef, userId, occurrenceId, scheduleVersionId,
  status: "pending"|"confirmed"|"cancelled"|"refunded"|"partially_refunded",
  seats: [{ seatId, coachCode, seatNumber, classCode, fare }],
  passengerInfoSnapshot, totalAmount, currency,
  paymentStatus: "unpaid"|"pending"|"paid"|"failed"|"refunded",
  idempotencyKey, createdAt, updatedAt, cancelledAt
}
```
Indexes: unique `{ bookingRef: 1 }`, `{ userId: 1, createdAt: -1 }`, unique sparse `{ userId: 1, idempotencyKey: 1 }`.

### 2.10 `payments`
```js
{
  _id, bookingId, userId, provider, providerPaymentId, providerEventId,
  amount, currency, status: "initiated"|"authorized"|"captured"|"failed"|"refunded",
  verificationStatus, rawProviderEventIds: [],
  createdAt, updatedAt
}
```
Indexes: `{ bookingId: 1 }`, unique sparse `{ provider: 1, providerPaymentId: 1 }`, unique sparse `{ provider: 1, providerEventId: 1 }` (webhook idempotency).

### 2.11 `tickets`
```js
{ _id, bookingId, userId, ticketNumber, qrPayloadHash, status, issuedAt, cancelledAt }
```
Unique `{ ticketNumber: 1 }`, unique `{ bookingId: 1 }`.

### 2.12 `refunds`
```js
{
  _id, bookingId, paymentId, amount, currency, reasonCode,
  status: "requested"|"approved"|"processing"|"succeeded"|"failed"|"pending_reconciliation",
  providerRefundId, idempotencyKey, requestedBy, approvedBy, createdAt, updatedAt
}
```
Unique sparse `{ provider: 1, providerRefundId: 1 }`, unique sparse `{ idempotencyKey: 1 }`.

### 2.13 `audit_logs`
Immutable append-only records.
```js
{
  _id, actorUserId, actorRole, action, entityType, entityId,
  before, after, reason, correlationId, requestId,
  ipHash, userAgentHash, createdAt
}
```
Indexes: `{ entityType: 1, entityId: 1, createdAt: -1 }`, `{ actorUserId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }`.

### 2.14 `system_settings` (super_admin managed)
```js
{ _id, key, value, updatedBy, updatedAt, version }
```
Unique `{ key: 1 }`.

## 3) Transaction boundaries (examples)

### Booking + seat hold confirmation
Transaction:
1. Verify seat inventory rows are available/held for user.
2. Create/confirm booking.
3. Mark seat inventory booked.
4. Create payment/initiation record.
5. Append audit/event record.

### Refund
1. Validate booking/payment/refund eligibility.
2. Create refund case (idempotent).
3. Update booking/payment status as appropriate.
4. Append audit record.

## 4) Data integrity safeguards
- Unique indexes for seat allocation, booking refs, ticket numbers, provider event/payment IDs.
- Conditional updates (`status == available`) to prevent race conditions.
- Optimistic version field where needed.
- Soft delete for users; never physically erase audit/payment/booking history.
- Historical schedule versions preserved.

## 5) Sensitive data rules
- No raw card data, CVV, bank secrets.
- No plaintext passwords/tokens.
- PII minimization in audit logs; hash/mask where feasible.
- Role is enum-limited to 3 values.

## 6) Migration/index notes
- Create indexes before production traffic.
- Validate unique constraints in staging with representative data.
- Use migration scripts for schema/index changes; backward-compatible where possible.