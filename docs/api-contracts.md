# API Contracts — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **Type:** Proposed contract baseline (no implementation)
- **Auth:** Server-side JWT/session auth (final mechanism TBD) + RBAC
- **Roles (exactly 3):** `passenger`, `admin`, `super_admin`
- **Approval:** Awaiting approval

## 1) Global conventions
- Base: `/api/v1`
- JSON requests/responses.
- HTTPS only in production.
- Server-side authentication and RBAC on every protected endpoint.
- Frontend role checks are UX only; never trusted.
- Public registration always creates `passenger`.
- Mutating endpoints support `Idempotency-Key` where specified.
- Standard errors: `400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`.

### Standard error shape
```json
{ "error": { "code": "FORBIDDEN", "message": "Access denied", "requestId": "..." } }
```

## 2) Authentication

| Method | Endpoint | Auth | Role | Description |
|---|---|---|---|---|
| POST | `/auth/register` | Public | N/A | Register new account. Server forces `role=passenger`. |
| POST | `/auth/login` | Public | N/A | Login. |
| POST | `/auth/logout` | Authenticated | all | Logout/invalidate session/token. |
| POST | `/auth/refresh` | Refresh token/session | all | Refresh access token. |
| POST | `/auth/password/forgot` | Public | N/A | Start reset flow (generic response). |
| POST | `/auth/password/reset` | Public/reset token | N/A | Complete reset. |
| GET | `/auth/me` | Authenticated | all | Current user profile/role. |

**Register request (example):**
```json
{ "name":"...", "email":"...", "phone":"...", "password":"..." }
```
**Server behavior:** ignores any `role` field if supplied.

## 3) Passenger/self-service (authenticated)

| Method | Endpoint | Role | Description |
|---|---|---|---|
| GET | `/users/me` | all | Own profile |
| PATCH | `/users/me` | all | Update own safe profile fields (no role/status escalation) |
| GET | `/trains/search` | passenger/admin/super_admin | Search trains |
| GET | `/schedules/:id/availability` | passenger/admin/super_admin | Seat availability |
| POST | `/bookings` | passenger (default) | Create booking (idempotent). |
| GET | `/bookings/me` | passenger/admin/super_admin | Own bookings |
| GET | `/bookings/:id` | owner or admin/super_admin via admin path | Own booking detail |
| POST | `/bookings/:id/cancel` | owner (or admin workflow) | Cancel own booking (policy-based) |
| POST | `/payments/initiate` | owner | Initiate payment for own booking (server-side) |
| POST | `/payments/webhook/:provider` | provider signature | Webhook verification/idempotent processing |
| GET | `/tickets/me` | passenger/admin/super_admin | Own tickets |
| GET | `/tickets/:id` | owner or admin/super_admin | Own ticket |

## 4) Admin operations (admin, super_admin)

| Method | Endpoint | Role | Description |
|---|---|---|---|
| POST/GET/PATCH | `/admin/trains` | admin, super_admin | Manage trains |
| POST/GET/PATCH | `/admin/stations` | admin, super_admin | Manage stations |
| POST/GET/PATCH | `/admin/routes` | admin, super_admin | Manage routes |
| POST/GET/PATCH | `/admin/schedules` | admin, super_admin | Manage schedules |
| GET/PATCH | `/admin/bookings` | admin, super_admin | Manage bookings/operational records |
| GET | `/admin/payments` | admin, super_admin | View payment records |
| GET | `/admin/refunds` | admin, super_admin | View refund records |
| POST | `/admin/refunds` | admin (restricted policy) / super_admin | Create/process refund workflow (audited, idempotent) |
| GET | `/admin/passengers` | admin, super_admin | View passenger accounts |
| PATCH | `/admin/passengers/:id` | admin (restricted), super_admin | Restricted passenger account management (no role escalation) |

**Admin passenger-management restriction (server-enforced):**
- Admin may perform approved support actions only (e.g., activate/deactivate passenger, update support notes/status fields defined by policy).
- Admin cannot change any user's role.
- Admin cannot access/manage admin or super_admin accounts.

## 5) Super-admin-only endpoints

| Method | Endpoint | Role | Description |
|---|---|---|---|
| POST | `/admin/users/admins` | super_admin | Create admin account (role=`admin`) |
| GET | `/admin/users/admins` | super_admin | List admin/super_admin accounts |
| PATCH | `/admin/users/admins/:id` | super_admin | Update/deactivate admin account |
| POST | `/admin/users/admins/:id/role` | super_admin | Assign/revoke admin role (allowed transitions only) |
| GET | `/admin/settings` | super_admin | View system settings |
| PATCH | `/admin/settings/:key` | super_admin | Update system setting |
| GET | `/admin/reports/*` | super_admin | System-wide reports |
| GET | `/admin/audit-logs` | super_admin (or limited admin read per policy) | Audit log access |

### Role management contract
```json
{ "role": "admin" }
```
Allowed role targets via this endpoint: `admin` or `passenger` (demotion) only as policy allows. `super_admin` assignment requires explicit separate, highly restricted flow (if enabled) and is audited.

**Server protections:**
- Reject if actor is not `super_admin`.
- Reject if target is last active `super_admin` and action would deactivate/demote/remove it.
- Reject self-deactivation/demotion when it would remove last active super_admin.
- Record audit event for attempt/success/failure.

## 6) Authorization rules (must implement server-side)
- Resolve user identity from validated token/session.
- Load current role/status from DB (or trusted signed claims + server-side revocation check).
- Check endpoint permission + object ownership.
- Deny by default.
- Log privileged actions to audit log.

## 7) Payment/webhook contract notes
- Payment initiation and verification are server-side only.
- Webhook endpoint verifies provider signature using raw body and secret.
- Webhook processing is idempotent by provider event ID.
- Amount/currency/booking ID must match internal records before state transition.

## 8) Observability/health
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/health` | Public/internal | Liveness |
| GET | `/health/ready` | Internal/protected | Readiness (DB/Redis checks) |

## 9) Conflicts with existing proposals
- `docs/operations-api-proposal.md` currently defines granular roles (station operator, ops manager, etc.). It must be mapped to exactly 3 roles (`admin`/`super_admin` for ops endpoints; `passenger` for public). This is a required consistency fix before implementation.