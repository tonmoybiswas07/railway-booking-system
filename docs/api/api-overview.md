# API Overview — Railway Ticket Booking System

## Status
- **Version:** 1.0 (contract proposal)
- **Date:** 2026-12-17
- **Base URL:** `/api/v1`
- **Format:** JSON (`Content-Type: application/json`)
- **Auth:** Bearer session/JWT token (final mechanism TBD) + server-side RBAC
- **Validation:** Zod on all inputs (body, params, query)
- **Approval:** Awaiting approval

## Global conventions

### Roles (exactly 3)
- `passenger`
- `admin`
- `super_admin`

### Authentication / authorization
- Public endpoints: auth register/login, payment webhook (signature-verified), health.
- All other endpoints require valid auth.
- RBAC enforced server-side on every endpoint. Frontend checks are not trusted.
- Ownership enforced for passenger resources (`/bookings/me`, own booking/ticket/payment).

### Common headers
- `Authorization: Bearer <token>` (protected endpoints)
- `Idempotency-Key: <uuid>` (required for critical booking/payment/refund mutations)

### Pagination (where needed)
- Query: `page` (default 1, min 1), `limit` (default 20, max 100)
- Response: `{ data: [...], meta: { page, limit, total, totalPages } }`

### Centralized error response
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": [{ "path": "email", "message": "Invalid email" }],
    "requestId": "req_..."
  }
}
```

### Common error codes
| HTTP | Code | When |
|---:|---|---|
| 400 | VALIDATION_ERROR | Zod/body/query/param invalid |
| 401 | UNAUTHORIZED | Missing/invalid auth |
| 403 | FORBIDDEN | Role/ownership denied |
| 404 | NOT_FOUND | Resource missing |
| 409 | CONFLICT | Seat conflict, duplicate/idempotency conflict, state conflict |
| 422 | BUSINESS_RULE_VIOLATION | Ineligible cancellation, expired hold, invalid transition |
| 429 | RATE_LIMITED | Too many requests |
| 500 | INTERNAL_ERROR | Unexpected server error (no sensitive details) |

### Sensitive data rules
- Never return `passwordHash`, tokens, secrets, provider raw secrets, or full card data.
- Ticket verification response returns minimal data.
- Payment responses expose only safe provider refs/status (no card numbers).

---

## 1. Authentication

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| A1 | POST | `/auth/register` | No | Public | Body: `{name,email,phone?,password}` | `201 {data:{user,accessToken}}` (shape TBD) | name 2-100, valid email, password min 8; server forces `role=passenger`; ignore any role field | 400,409 email exists |
| A2 | POST | `/auth/login` | No | Public | Body: `{email,password}` | `200 {data:{user,accessToken}}` | valid email/password required | 400,401 |
| A3 | POST | `/auth/logout` | Yes | any authenticated | none | `200 {data:{success:true}}` | invalidates session/token | 401 |
| A4 | GET | `/auth/me` | Yes | any authenticated | none | `200 {data:{user}}` | returns current user (safe fields) | 401 |

## 2. Users and role management

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| U1 | GET | `/users/me` | Yes | any | none | `200 {data:{user}}` | own profile | 401 |
| U2 | PATCH | `/users/me` | Yes | any | Body: `{name?,phone?}` | `200 {data:{user}}` | safe fields only; role/status forbidden | 400,401 |
| U3 | GET | `/admin/users` | Yes | admin, super_admin | Query: `page,limit,role?,status?,q?` | `200 {data:[users],meta}` | list users (filtered); no secrets | 401,403 |
| U4 | GET | `/admin/users/:id` | Yes | admin, super_admin | Param: `id` ObjectId | `200 {data:{user}}` | view user | 400,401,403,404 |
| U5 | PATCH | `/admin/users/:id` | Yes | admin (passenger accounts only, restricted), super_admin | Body: `{name?,phone?,status?}` | `200 {data:{user}}` | admin cannot modify admin/super_admin or roles; super_admin can manage admins per policy; audited | 400,401,403,404,409 |
| U6 | POST | `/admin/users/admins` | Yes | super_admin | Body: `{name,email,phone?,password}` | `201 {data:{user}}` | creates `role=admin`; audited | 400,401,403,409 |
| U7 | PATCH | `/admin/users/:id/role` | Yes | super_admin | Body: `{role}` | `200 {data:{user}}` | role in [`passenger`,`admin`,`super_admin`] only where allowed; cannot remove last active super_admin; audited | 400,401,403,404,409/422 |

## 3. Stations

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| S1 | POST | `/admin/stations` | Yes | admin, super_admin | Body: `{code,name,city?,isActive?}` | `201 {data:{station}}` | code uppercase 2-10 unique | 400,401,403,409 |
| S2 | GET | `/stations` | No (or Yes) | public/passenger | Query: `page,limit,q?,isActive?` | `200 {data:[stations],meta}` | list/search stations | 400 |
| S3 | GET | `/stations/:id` | No (or Yes) | public/passenger | Param id | `200 {data:{station}}` |  | 400,404 |
| S4 | PATCH | `/admin/stations/:id` | Yes | admin, super_admin | Body partial | `200 {data:{station}}` | validated fields only | 400,401,403,404,409 |
| S5 | DELETE | `/admin/stations/:id` | Yes | admin, super_admin | Param id | `200 {data:{success:true}}` | prefer soft deactivation; block if referenced (or set inactive) | 400,401,403,404,409 |

## 4. Trains

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| T1 | POST | `/admin/trains` | Yes | admin, super_admin | Body: `{trainNumber,name,isActive?}` | `201 {data:{train}}` | unique trainNumber | 400,401,403,409 |
| T2 | GET | `/admin/trains` | Yes | admin, super_admin | Query: `page,limit,q?,isActive?` | `200 {data:[trains],meta}` | admin list | 400,401,403 |
| T3 | GET | `/admin/trains/:id` | Yes | admin, super_admin | Param id | `200 {data:{train}}` |  | 400,401,403,404 |
| T4 | PATCH | `/admin/trains/:id` | Yes | admin, super_admin | Body partial | `200 {data:{train}}` |  | 400,401,403,404,409 |
| T5 | DELETE | `/admin/trains/:id` | Yes | admin, super_admin | Param id | `200 {data:{success:true}}` | soft deactivation preferred | 400,401,403,404,409 |

## 5. Routes

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| R1 | POST | `/admin/routes` | Yes | admin, super_admin | Body: `{code,name,stops:[{stationId,stopOrder,arrivalOffsetMinutes?,departureOffsetMinutes?,dayOffset}],isActive?}` | `201 {data:{route}}` | min 2 stops, unique stopOrder, valid stationIds, monotonic offsets | 400,401,403,409 |
| R2 | GET | `/admin/routes` | Yes | admin, super_admin | Query: `page,limit,q?,isActive?` | `200 {data:[routes],meta}` |  | 400,401,403 |
| R3 | GET | `/admin/routes/:id` | Yes | admin, super_admin | Param id | `200 {data:{route}}` |  | 400,401,403,404 |
| R4 | PATCH | `/admin/routes/:id` | Yes | admin, super_admin | Body partial | `200 {data:{route}}` | full stops array if replaced; validated | 400,401,403,404,409 |
| R5 | DELETE | `/admin/routes/:id` | Yes | admin, super_admin | Param id | `200 {data:{success:true}}` | soft deactivation preferred | 400,401,403,404,409 |

## 6. Schedules

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| SC1 | POST | `/admin/schedules` | Yes | admin, super_admin | Body: `{trainId,routeId,scheduleCode,departureTime,arrivalTime,operatingDays,coachTemplate:[{coachCode,classCode,seatCount}],status?}` | `201 {data:{schedule}}` | valid refs; HH:mm; days 0-6; seatCount>0 | 400,401,403,404,409 |
| SC2 | GET | `/admin/schedules` | Yes | admin, super_admin | Query: `page,limit,trainId?,routeId?,status?` | `200 {data:[schedules],meta}` |  | 400,401,403 |
| SC3 | GET | `/admin/schedules/:id` | Yes | admin, super_admin | Param id | `200 {data:{schedule}}` |  | 400,401,403,404 |
| SC4 | PATCH | `/admin/schedules/:id` | Yes | admin, super_admin | Body partial | `200 {data:{schedule}}` | future-occurrence rules apply | 400,401,403,404,409 |
| SC5 | POST | `/admin/schedules/:id/occurrences` | Yes | admin, super_admin | Body: `{journeyDate}` | `201 {data:{occurrence,seatsGenerated}}` | idempotent for same schedule/date; generates coaches/seats/occurrence | 400,401,403,404,409 |

## 7. Train search

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| TS1 | GET | `/search/trains` | Optional/Public | public (passenger flow) | Query: `fromStationId,toStationId,journeyDate,page,limit` | `200 {data:[results],meta}` | from!=to; valid date; route must contain both stops in order | 400,404 |

**Response item (safe):** occurrenceId, train, schedule, from/to stations, departure/arrival times, journeyDate, available seat summary.

## 8. Seat availability

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| SA1 | GET | `/occurrences/:occurrenceId/availability` | Optional/Public | public (passenger flow) | Query: `fromStationId,toStationId` | `200 {data:{occurrence,segment,coaches:[{coachCode,classCode,seats:[{seatId,seatNumber,status}]}]}}` | segment overlap checked against active allocations; excludes expired holds as available | 400,404 |

## 9. Bookings

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| B1 | POST | `/bookings` | Yes | passenger | Header: `Idempotency-Key`; Body: `{occurrenceId,fromStationId,toStationId,seats:[{seatId}],passenger:{fullName,phone?,age?,gender?}}` | `201 {data:{booking}}` | transaction; overlap check; max 6 seats; creates pending_payment hold (10 min) | 400,401,403,404,409,422 |
| B2 | GET | `/bookings/me` | Yes | passenger (and any own) | Query: `page,limit,status?` | `200 {data:[bookings],meta}` | own only | 401 |
| B3 | GET | `/bookings/:id` | Yes | owner passenger OR admin/super_admin | Param id | `200 {data:{booking}}` | ownership enforced for passenger | 400,401,403,404 |
| B4 | GET | `/admin/bookings` | Yes | admin, super_admin | Query: `page,limit,status?,journeyDate?,userId?,occurrenceId?` | `200 {data:[bookings],meta}` |  | 400,401,403 |
| B5 | PATCH | `/admin/bookings/:id/cancel` | Yes | admin, super_admin | Body: `{reason}` | `200 {data:{booking}}` | operational cancel; audited; releases seats | 400,401,403,404,409,422 |

## 10. Payments

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| P1 | POST | `/payments/initiate` | Yes | passenger (booking owner) | Header: `Idempotency-Key`; Body: `{bookingId,provider}` | `201 {data:{payment,checkout}}` | booking must be own pending_payment and not expired; server-side provider order; no card data | 400,401,403,404,409,422 |
| P2 | POST | `/payments/webhook/:provider` | No (signature verified) | provider callback | Raw/provider body + signature headers | `200 {data:{received:true}}` | verify signature; dedupe providerEventId; idempotent; server-side verify amount/currency/booking; transaction confirm | 400,401/403 signature,409,422 |
| P3 | GET | `/payments/:id` | Yes | owner passenger OR admin/super_admin | Param id | `200 {data:{payment}}` | safe fields only | 400,401,403,404 |
| P4 | GET | `/admin/payments` | Yes | admin, super_admin | Query: `page,limit,status?,bookingId?,userId?` | `200 {data:[payments],meta}` |  | 400,401,403 |

## 11. Tickets

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| TK1 | GET | `/tickets/me` | Yes | passenger/any own | Query: `page,limit` | `200 {data:[tickets],meta}` | own only | 401 |
| TK2 | GET | `/tickets/:id` | Yes | owner OR admin/super_admin | Param id | `200 {data:{ticket}}` | ownership enforced | 400,401,403,404 |
| TK3 | POST | `/tickets/verify` | Yes | admin, super_admin | Body: `{ticketRef,qrToken?}` | `200 {data:{valid, ticketRef, bookingRef, status, journeyDate}}` | minimal response; validates active/not cancelled/ownership context | 400,401,403,404,422 |

## 12. Cancellations and refunds

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| C1 | POST | `/bookings/:id/cancel` | Yes | passenger owner | Body: `{reason?}` | `200 {data:{booking,refund}}` | eligible only: confirmed + >2h before departure; transaction releases seats; creates refund request status | 400,401,403,404,409,422 |
| C2 | GET | `/admin/refunds` | Yes | admin, super_admin | Query: `page,limit,status?,bookingId?` | `200 {data:[refunds],meta}` |  | 400,401,403 |
| C3 | PATCH | `/admin/refunds/:id` | Yes | admin, super_admin | Header: `Idempotency-Key`; Body: `{status,providerRefundId?,note?}` | `200 {data:{refund}}` | valid transition only; audited; no raw gateway secrets | 400,401,403,404,409,422 |

## 13. Admin dashboard

| # | Method | URL | Auth | Role/Permission | Request | Response | Validation / Notes | Errors |
|---|---|---|---|---|---|---|---|---|
| D1 | GET | `/admin/dashboard/summary` | Yes | admin, super_admin | Query: `fromDate?,toDate?` | `200 {data:{bookingsCount,confirmedCount,cancelledCount,revenueMinor,activeUsers}}` | aggregate summary; simple MVP | 400,401,403 |
| D2 | GET | `/admin/reports/bookings` | Yes | super_admin | Query: `fromDate,toDate,page,limit` | `200 {data:[...],meta}` | system-wide report | 400,401,403 |
| D3 | GET | `/admin/reports/payments` | Yes | super_admin | Query: `fromDate,toDate,page,limit` | `200 {data:[...],meta}` | system-wide report | 400,401,403 |
| D4 | GET | `/admin/audit-logs` | Yes | super_admin | Query: `page,limit,entityType?,action?,actorUserId?` | `200 {data:[auditLogs],meta}` | privileged audit visibility | 400,401,403 |

## Zod validation rules (cross-cutting)
- ObjectId params: 24-hex string.
- Dates: `YYYY-MM-DD` for journeyDate; ISO datetime where needed.
- Enums: strict role/status/provider enums.
- Pagination: `page>=1`, `limit 1-100`.
- Booking seats: min 1, max 6.
- Unknown fields rejected on mutating endpoints.
- Webhook payload validated per provider schema after signature verification.

## Missing decisions affecting contracts
1. Auth mechanism (cookie session vs JWT+refresh) changes login/logout/refresh endpoint details.
2. Payment gateway selection changes initiate/webhook payloads and provider enums.
3. Refund mode (manual status update vs gateway refund API) changes C3 behavior.
4. QR format (opaque ref vs signed token) changes ticket verify request.
5. Whether public station/search endpoints require auth in MVP.
6. Fare calculation source and currency code.