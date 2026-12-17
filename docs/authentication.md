# Authentication & Authorization Design — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **Type:** Design baseline (no implementation)
- **Approval:** Awaiting approval

## 1) Roles (exactly 3)
1. `passenger`
2. `admin`
3. `super_admin`

No additional roles are allowed.

## 2) Authentication model (proposed)

### Option A (recommended for web): server-managed sessions / secure HttpOnly cookies
- Access session (short-lived) + refresh/session rotation.
- Cookies: `HttpOnly`, `Secure`, `SameSite=Lax` (or Strict where possible), `__Host-` prefix in production.
- CSRF protection required for cookie-auth state-changing requests.

### Option B: JWT access + refresh tokens
- Short-lived access token, rotating refresh token.
- Store refresh token securely (HttpOnly cookie preferred); never store sensitive tokens in localStorage.
- Server-side revocation list/state for logout/compromise.

**Final choice:** TBD before implementation; either option must satisfy the same RBAC and audit requirements.

## 3) Registration and account lifecycle

### Public registration
- Endpoint accepts only passenger-safe fields (name, email, phone, password).
- Server ignores any incoming `role` field.
- Server creates user with `role="passenger"`, `status="active"` (or pending verification per policy).

### Admin account creation
- Only `super_admin` can create admin accounts.
- Created role is `admin` unless a separate, explicitly approved super_admin-creation flow is used.
- Action is audit logged.

### Deactivation/reactivation
- `super_admin` may deactivate/reactivate `admin` accounts.
- `super_admin` may deactivate/demote a `super_admin` only if at least one other active `super_admin` remains.
- System blocks last-active-super_admin removal.

## 4) Authorization (RBAC)

### Backend enforcement
- Authenticate request.
- Load user status and role from trusted server-side source.
- Authorize by endpoint permission and resource ownership.
- Deny by default.
- Return 401 (unauthenticated) / 403 (forbidden).

### Frontend
- Frontend may hide/show UI based on role for UX.
- Frontend checks are not security controls.

### Object-level authorization
- `passenger`: only own profile/bookings/payments/tickets.
- `admin`/`super_admin`: may access others' records only through authorized admin endpoints.

## 5) Privilege-escalation protections
- Reject role changes from non-super_admin actors.
- Reject role changes in self-service profile endpoints.
- Reject mass assignment / unknown role values.
- Validate all role inputs against enum [`passenger`,`admin`,`super_admin`].
- Log every role change attempt (success/failure).

## 6) Session/token security
- Password hashing: Argon2id (preferred) or bcrypt with strong params.
- Rate limit login/reset endpoints.
- Account lockout/cooldown after repeated failures.
- Rotate refresh tokens on use; revoke on logout/password reset/compromise.
- Invalidate sessions on role downgrade/deactivation.

## 7) Audit logging (required for privileged actions)
Audit events must be recorded for:
- admin account create/update/deactivate/reactivate
- role assignment/revocation
- super_admin deactivation/demotion attempts (including blocked)
- system settings changes
- privileged booking/payment/refund overrides
- sensitive exports/report access

Audit record fields: actorUserId, actorRole, action, targetEntity, targetId, before/after (redacted), reason, requestId/correlationId, IP hash/userAgent hash, timestamp UTC.

## 8) Last-active-super_admin safeguard
Before deactivating/demoting a `super_admin`:
1. Start transaction.
2. Count active `super_admin` users.
3. If target is active `super_admin` and count <= 1, reject with 409/422 business-rule error.
4. Otherwise apply change and write audit log.
5. Commit.

This check must be server-side and transaction-safe.

## 9) API mapping
- Public: `POST /api/v1/auth/register` (forces passenger), `POST /api/v1/auth/login`
- Self: `GET/PATCH /api/v1/users/me` (no role changes)
- Super admin: `/api/v1/admin/users/admins*`, `/api/v1/admin/settings*`, `/api/v1/admin/reports/*`
- Admin+super_admin: `/api/v1/admin/trains|stations|routes|schedules|bookings|payments|refunds|passengers*`

## 10) Security tests required before implementation sign-off
- Public registration cannot set role.
- Passenger cannot access admin endpoints.
- Admin cannot access super-admin endpoints.
- Admin cannot assign/revoke roles.
- Super admin can assign/revoke admin role.
- Last active super_admin cannot be deactivated/demoted.
- Role downgrade invalidates sessions/tokens.
- Audit logs emitted for privileged actions.