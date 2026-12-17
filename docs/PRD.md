# Product Requirements Document (PRD) — Railway Ticket Booking System

## Status
- **Version:** 1.0 (draft, documentation baseline)
- **Date:** 2026-12-17
- **Implementation status:** Not implemented (workspace contains documentation only)
- **Approval:** Awaiting approval

## 1) Product summary
The Railway Ticket Booking System is a web platform for passengers to search trains, view seat availability, book seats, pay, and manage their own tickets/bookings. It also provides privileged operational/administrative capabilities for railway staff.

## 2) Goals
- Enable passengers to complete booking flows safely and clearly.
- Protect booking/payment integrity (no double booking, no inconsistent payment state).
- Provide controlled administrative operations with strict role-based access.
- Support auditable privileged actions and operational traceability.

## 3) Non-goals (MVP)
- Real-time GPS train tracking.
- Multi-currency pricing/conversion.
- Loyalty/rewards.
- Native mobile apps (PWA/responsive considered separately).

## 4) Roles (exactly 3)
The system has **exactly three roles**. No other roles are permitted.

1. **`passenger`**
2. **`admin`**
3. **`super_admin`**

### Role principles
- Public registration always creates a `passenger` account.
- Role changes are backend-controlled and auditable.
- Users cannot self-assign privileged roles.
- `super_admin` privileges are protected from regular `admin`.

## 5) Permissions

### 5.1 Passenger
- Search trains.
- View availability.
- Book seats.
- Make payments.
- View and cancel own bookings.
- Access own tickets and profile.

**Restrictions:** cannot access other users' data; cannot access admin/super-admin endpoints.

### 5.2 Admin
- Manage trains, stations, routes and schedules.
- Manage bookings and operational records.
- View payment and refund records.
- Manage passenger accounts with restricted permissions.

**Restrictions:**
- Cannot create/update/deactivate admin accounts.
- Cannot assign/revoke admin roles.
- Cannot manage system settings.
- Cannot access super-admin-only reports/actions.
- Cannot grant themselves `super_admin`.

### 5.3 Super Admin
- All admin permissions.
- Create, update and deactivate admin accounts.
- Assign and revoke admin roles.
- Manage system settings.
- Access system-wide reports.

**Safeguards:**
- Cannot be demoted/deactivated if they are the last active `super_admin`.
- Privileged actions are audit logged.

## 6) Core user journeys

### Passenger
1. Register/login as passenger.
2. Search trains by route/date.
3. View seat availability.
4. Book seat(s) and pay.
5. View ticket/booking history.
6. Cancel own booking (policy permitting).

### Admin
1. Login (admin account created by super_admin).
2. Manage trains/stations/routes/schedules.
3. Manage bookings/operational records.
4. View payment/refund records.
5. Assist/manage passenger accounts within restricted permissions.

### Super Admin
1. Login.
2. Perform all admin functions.
3. Create/update/deactivate admin accounts.
4. Assign/revoke admin roles.
5. Manage system settings.
6. View system-wide reports.

## 7) Functional requirements
- **Auth:** secure registration/login/logout/password reset; backend RBAC enforcement.
- **Booking:** atomic seat reservation/booking; no double booking.
- **Payments:** server-side verification; webhook signature verification; idempotent processing; no raw card storage.
- **Tickets:** digital ticket for own booking; QR verification flow (design).
- **Admin ops:** CRUD/management workflows for operational entities.
- **Audit:** immutable audit records for privileged actions.

## 8) Non-functional requirements
- Security: RBAC, validation, rate limiting, CSRF/CORS protections, secret management.
- Reliability: MongoDB Atlas replica set transactions, idempotent handlers, backups/DR.
- Performance: indexed search/booking queries, serverless-safe connection handling.
- Accessibility/i18n: WCAG 2.2 AA target; English/Bengali planned.
- Observability: structured logs, Sentry, health checks, alerts.

## 9) Acceptance criteria (high level)
- Exactly 3 roles exist and are enforced server-side.
- Public registration cannot create admin/super_admin.
- Admin cannot manage admin roles/accounts or system settings.
- Super admin can manage admin accounts/roles/settings/system-wide reports.
- Last active super_admin cannot be removed.
- Privileged actions appear in audit logs.
- Passengers can only access own bookings/tickets/profile.

## 10) Dependencies / open decisions
- Auth mechanism (JWT/session/cookie) finalization.
- Payment provider selection.
- Passenger account restriction scope for admins (exact allowed actions).
- Booking cancellation/refund policy.

## 11) Related docs
- `docs/authentication.md`
- `docs/permission-matrix.md`
- `docs/database-design.md`
- `docs/api-contracts.md`
- `docs/08-system-architecture.md`