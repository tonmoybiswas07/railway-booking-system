# Project Status — Railway Ticket Booking System

## Date
- 2026-12-17 (auth/RBAC milestone implemented)

## Summary
- **Implementation:** foundation + authentication/RBAC milestone implemented.
- **Production ready:** no.
- **Next milestone:** Railway core management (stations/trains/routes/schedules/coaches/seats) — after remaining decisions are confirmed.

## Completed

### Foundation (previous)
- Monorepo (`apps/web`, `apps/api`, `packages/shared`), TS/ESLint/Prettier/env validation, Mongoose cached DB helper, centralized API errors, health endpoint.

### Authentication & RBAC (this milestone)
- **Auth mechanism (documented choice):** custom DB-backed secure cookie session (HttpOnly, SameSite=Lax, Secure in production), aligned with PRD “secure cookie session (recommended)”. No external auth provider added; JWT/Better Auth remain undecided in docs.
- **Backend:** User + Session Mongoose models; bcryptjs password hashing; register/login/logout/me endpoints; session creation/revocation; cookie + Bearer token support.
- **RBAC/authorization:** `requireAuth` + `requireRole` middleware; backend-protected routes; ownership-safe profile endpoints.
- **User/admin management APIs:** `GET/PATCH /api/v1/users/me`, `GET /api/v1/admin/users`, `GET/PATCH /api/v1/admin/users/:id`, `POST /api/v1/admin/users/admins` (super_admin only), `PATCH /api/v1/admin/users/:id/role` (super_admin only).
- **Safeguards:** public registration forces `role=passenger`; strict Zod schemas reject unknown fields (including role); admin cannot manage admin/super_admin accounts; role changes restricted to super_admin; self-role-change blocked; last active super_admin cannot be deactivated/demoted; sessions revoked on role change/deactivation.
- **Security:** Zod validation, rate limiting (auth + API), helmet/cors/cookie-parser, no password/token exposure in responses, centralized errors.
- **Frontend:** login/register pages, auth provider/state, protected route guard, role-aware nav, passenger dashboard, admin page, unauthorized page (Tailwind, railway palette).
- **Tests:** basic API unit tests for schema validation, role-escalation rejection, password hashing/verification, session token hashing.

## Verification results
- `npm run typecheck` ✅
- `npm run lint` ✅
- `npm run test -w @railway/api` ✅ (9 passed, 0 failed)
- `npm run build` ✅ (shared + api + web)

## Not implemented yet
- Password reset flow (no email provider/endpoint finalized; conditional)
- Audit log persistence model (safeguards enforced; audit log collection not yet implemented)
- Railway business modules (stations/trains/routes/schedules/search/booking/payment/ticket)
- Full integration/e2e tests (DB-backed)

## Remaining blockers / decisions
1. Confirm auth mechanism decision in docs (custom cookie session implemented as MVP).
2. Approve target country/currency/payment gateway and refund mode.
3. Create/approve `docs/api/openapi.yaml`.
4. Add missing `tickets` collection spec to `docs/database/collections.md`.
5. Approve/create UI/provider/deployment decision docs in repo.
6. Define fare model/currency source.
7. Approve Vercel layout (same-origin vs split projects).

## Notes
- No secrets committed. `.env.example` includes auth/session vars.
- Existing docs were not overwritten blindly; status updated only.