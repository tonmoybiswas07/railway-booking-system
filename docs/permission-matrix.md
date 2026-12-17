# Permission Matrix — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **Version:** 1.1 (MVP business rules aligned)
- **Roles (exactly 3):** `passenger`, `admin`, `super_admin`
- **Enforcement:** Backend/server-side only (frontend checks are UX only)
- **Approval:** Awaiting approval

## 1) Role definitions

| Role | Description |
|---|---|
| `passenger` | Public end-user. Created by public registration. |
| `admin` | Privileged staff user for operations/catalog/bookings and restricted passenger support. Created/managed by `super_admin`. |
| `super_admin` | Highest-privilege system administrator. All admin permissions plus admin/role/system/report management. |

## 2) MVP permission matrix

Legend: ✅ allowed, ❌ denied

| Capability | passenger | admin | super_admin | Notes |
|---|:---:|:---:|:---:|---|
| **Public/Auth** |  |  |  |  |
| Public registration | ✅ | ✅ (public flow creates passenger only) | ✅ (public flow creates passenger only) | Server forces `role=passenger`. |
| Login/logout/password reset (self) | ✅ | ✅ | ✅ |  |
| View/update own profile (safe fields) | ✅ | ✅ | ✅ | No role/status escalation. |
| **Passenger booking flow** |  |  |  |  |
| Search trains | ✅ | ✅ | ✅ |  |
| View seat availability | ✅ | ✅ | ✅ |  |
| Hold/book seats for self | ✅ | ❌ (use passenger flow only if separate passenger account) | ❌ | MVP keeps admin actions in admin APIs; no role mixing. |
| Pay for own booking | ✅ | ❌ | ❌ | Own passenger booking only. |
| View own bookings/tickets | ✅ | ✅ | ✅ | Own only. |
| Cancel own eligible booking | ✅ | ✅ | ✅ | Own only; eligibility rules apply. |
| **Catalog / operations (admin APIs)** |  |  |  |  |
| Manage stations | ❌ | ✅ | ✅ | CRUD/deactivate. |
| Manage routes | ❌ | ✅ | ✅ |  |
| Manage trains | ❌ | ✅ | ✅ |  |
| Manage schedules/service occurrences | ❌ | ✅ | ✅ | Future-versioning rules apply. |
| View/search all bookings | ❌ | ✅ | ✅ | Audited where appropriate. |
| Manage booking operations | ❌ | ✅ | ✅ | Cancel for ops reason, add notes, update allowed status fields. |
| View payment records | ❌ | ✅ | ✅ | Read access. |
| View refund records | ❌ | ✅ | ✅ |  |
| Update refund status (MVP manual processing) | ❌ | ✅ | ✅ | Audited; gateway-automated refund can replace later. |
| **Passenger account support (restricted)** |  |  |  |  |
| View passenger accounts | ❌ | ✅ | ✅ | No secrets/passwords/tokens. |
| Activate/deactivate passenger account | ❌ | ✅ | ✅ | Audited; cannot act on admin/super_admin accounts. |
| Reset passenger support flags/basic profile support fields | ❌ | ✅ | ✅ | Policy-limited fields only. |
| Change any user's role | ❌ | ❌ | ✅ | Super admin only. |
| Access/manage admin accounts | ❌ | ❌ | ✅ |  |
| Access/manage super_admin accounts | ❌ | ❌ | ✅ | Last-active-super_admin protection applies. |
| **System / super admin** |  |  |  |  |
| Create admin account | ❌ | ❌ | ✅ |  |
| Update/deactivate admin account | ❌ | ❌ | ✅ |  |
| Assign/revoke admin role | ❌ | ❌ | ✅ |  |
| Manage system settings | ❌ | ❌ | ✅ |  |
| Access system-wide reports | ❌ | ❌ | ✅ |  |
| View audit logs | ❌ | ❌ | ✅ | MVP: super_admin only. |

## 3) Mandatory enforcement rules
1. **Backend RBAC is authoritative.** Every protected endpoint checks identity + role server-side.
2. **Frontend checks are UX only.**
3. **No self-privilege escalation.** Role/status/privileged fields ignored on self-service updates.
4. **Public registration = passenger only.** Server forces `role=passenger`.
5. **Admin cannot manage admins/super_admins, roles, system settings, or system-wide reports.**
6. **Super admin protection:** reject deactivation/demotion that would leave zero active `super_admin`s.
7. **Object ownership:** passengers access only own bookings/tickets/payments/profile.
8. **Audit privileged actions:** role/admin lifecycle changes, settings changes, booking overrides, refund status updates, passenger account status changes.

## 4) Resource-level rules

| Resource | passenger | admin | super_admin |
|---|---|---|---|
| Own profile | read/update safe fields | read/update safe fields | read/update safe fields |
| Passenger account | none | restricted support management | restricted support management |
| Admin/super_admin account | none | none | manage (with safeguards) |
| Own booking/ticket/payment | read/cancel own eligible booking | read own only | read own only |
| Any booking/payment/refund record | none | read/manage via admin APIs (audited) | read/manage via admin APIs (audited) |
| System settings | none | none | manage |
| Audit logs / system-wide reports | none | none | read |

## 5) MVP simplifications
- No separate support/finance/operator roles.
- No passenger self-service refund execution; refund is tracked as status (manual/admin workflow in MVP).
- Admin and super_admin do not use admin accounts for passenger booking checkout in MVP.

## 6) Unresolved decisions
- Should admins be allowed to trigger gateway refund API (if automated) or only record refund status?
- Exact passenger support fields editable by admin (name/phone lock? email verification reset?).