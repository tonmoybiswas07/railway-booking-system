# Permission Matrix — Railway Ticket Booking System

## Status
- **Date:** 2026-12-17
- **Roles (exactly 3):** `passenger`, `admin`, `super_admin`
- **Enforcement:** Backend/server-side only (frontend checks are UX only)
- **Approval:** Awaiting approval

## 1) Role definitions

| Role | Description |
|---|---|
| `passenger` | Public end-user. Created by public registration. |
| `admin` | Privileged staff user for operations and restricted passenger support. Created/managed by `super_admin`. |
| `super_admin` | Highest-privilege system administrator. Full admin + system/role management. |

## 2) Permission matrix

Legend: ✅ allowed, ❌ denied, ⚠️ restricted/conditional

| Capability | passenger | admin | super_admin | Notes |
|---|:---:|:---:|:---:|---|
| **Public/Auth** |  |  |  |  |
| Register public account | ✅ | ✅ (as public flow, still creates passenger) | ✅ (as public flow, still creates passenger) | Public registration always creates `passenger`. |
| Login/logout/self password reset | ✅ | ✅ | ✅ |  |
| View/update own profile | ✅ | ✅ | ✅ | Own profile only. |
| **Passenger booking** |  |  |  |  |
| Search trains | ✅ | ✅ | ✅ |  |
| View seat availability | ✅ | ✅ | ✅ |  |
| Book seats (for self) | ✅ | ⚠️ | ⚠️ | Admin/super_admin may act as passenger only if explicitly allowed by product; default deny in admin APIs. |
| Make payment for own booking | ✅ | ⚠️ | ⚠️ | Same as above. |
| View own bookings | ✅ | ✅ | ✅ | Own only. |
| Cancel own booking | ✅ | ✅ | ✅ | Own only; policy rules apply. |
| Access own tickets | ✅ | ✅ | ✅ | Own only. |
| View other users' bookings/tickets | ❌ | ⚠️ | ⚠️ | Admin/super_admin only via authorized admin workflows; audited. |
| **Operations / catalog management** |  |  |  |  |
| Manage trains | ❌ | ✅ | ✅ | CRUD/activate/deactivate. |
| Manage stations | ❌ | ✅ | ✅ |  |
| Manage routes | ❌ | ✅ | ✅ |  |
| Manage schedules | ❌ | ✅ | ✅ |  |
| Manage bookings/operational records | ❌ | ✅ | ✅ | Includes operational handling; audited. |
| View payment records | ❌ | ✅ | ✅ | Read-only unless refund workflow permitted. |
| View refund records | ❌ | ✅ | ✅ |  |
| Issue/manage refunds (operational) | ❌ | ⚠️ | ✅ | If enabled, admin requires explicit permission scope and audit; super_admin always allowed. |
| **Passenger account management** |  |  |  |  |
| View passenger accounts | ❌ | ✅ | ✅ | Restricted fields; no secrets. |
| Manage passenger accounts (restricted) | ❌ | ⚠️ | ✅ | Admin allowed limited actions (e.g., activate/deactivate/reset support flags) per policy; cannot escalate roles. |
| Create passenger account via admin support flow | ❌ | ⚠️ | ✅ | Optional; must still be role `passenger`. |
| **Admin/super-admin management** |  |  |  |  |
| Create admin accounts | ❌ | ❌ | ✅ | Created as `admin` (or promoted by super_admin flow). |
| Update admin accounts | ❌ | ❌ | ✅ |  |
| Deactivate admin accounts | ❌ | ❌ | ✅ | Audited. |
| Assign admin role | ❌ | ❌ | ✅ | Audited. |
| Revoke admin role | ❌ | ❌ | ✅ | Audited. |
| Create/promote super_admin | ❌ | ❌ | ✅ | Highly restricted; audited; optional 2-person approval. |
| Deactivate/demote super_admin | ❌ | ❌ | ⚠️ | Allowed only if not last active super_admin. |
| **System** |  |  |  |  |
| Manage system settings | ❌ | ❌ | ✅ |  |
| Access system-wide reports | ❌ | ❌ | ✅ |  |
| View own audit entries (if exposed) | ❌ | ⚠️ | ✅ | Optional. |
| View system audit logs | ❌ | ⚠️ | ✅ | Admin may see limited operational logs; super_admin full access. |

## 3) Mandatory enforcement rules
1. **Backend RBAC is authoritative.** Every API endpoint checks authenticated identity + role/permission server-side.
2. **Frontend role checks are non-authoritative** (UX only).
3. **No self-privilege escalation.** Role fields are ignored on public/self-service profile updates.
4. **Public registration = passenger only.** Server forces `role=passenger`.
5. **Admin cannot manage admins/super_admins or system settings.**
6. **Super admin protection.** System rejects deactivation/demotion/removal that would leave zero active `super_admin`s.
7. **Audit privileged actions.** Role changes, admin account lifecycle, system setting changes, refund/booking overrides, and sensitive record access are audit logged.
8. **Object-level authorization.** Passengers can access only their own bookings/tickets/payments/profile.

## 4) Resource-level rules

| Resource | passenger | admin | super_admin |
|---|---|---|---|
| Own profile | read/update (safe fields) | read/update (safe fields) | read/update (safe fields) |
| Other passenger profile | none | restricted read/manage per policy | restricted read/manage per policy |
| Admin profile | none | no role/lifecycle control | full lifecycle/role control |
| Own booking/ticket | full allowed actions | own only | own only |
| Any booking/ticket | none | manage via admin workflow (audited) | manage via admin workflow (audited) |
| Payment/refund records | own only | view/manage per policy | view/manage |
| System settings | none | none | manage |
| System-wide reports | none | none | access |

## 5) Privileged actions requiring audit log
- Admin account create/update/deactivate/reactivate.
- Role assignment/revocation.
- Super admin create/demote/deactivate attempts (including blocked attempts).
- System setting changes.
- Refund initiation/approval/execution.
- Booking override/cancellation by staff.
- Sensitive data export/report generation.

## 6) Conflicts with existing docs (to resolve)
- `docs/railway-operations.md`, `docs/operations-workflows.md`, `docs/operations-api-proposal.md` currently reference extra roles (station operator, operations manager, support lead, finance ops, etc.). These must be mapped to the approved 3-role model or explicitly removed.
- `README.md` / `docs/portfolio-presentation.md` mention "customer/admin/support/operator" as possible roles; update to exactly 3 roles.