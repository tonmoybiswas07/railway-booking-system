# Pre-Coding Audit — Railway Ticket Booking System

## Audit metadata
- **Date:** 2026-12-17
- **Role:** Principal Software Architect (pre-coding readiness audit)
- **Scope audited:** Entire workspace (`/Users/tonmoybiswas/web14/Projects/railway-ticket-system`) — documentation only, no application code.
- **Stack (target):** Next.js + TypeScript, Express.js + TypeScript, MongoDB + Mongoose, Vercel, GitHub.
- **Roles (approved baseline):** `passenger`, `admin`, `super_admin` (exactly 3).
- **Code changes:** None.

## Evidence reviewed
- `docs/PRD.md`
- `docs/permission-matrix.md`
- `docs/database-design.md`
- `docs/08-system-architecture.md`
- `docs/14-deployment-guide.md`
- `docs/deployment.md`
- `docs/api-contracts.md`
- `docs/authentication.md`
- `docs/security-performance-audit.md`
- `docs/PROJECT_STATUS.md`
- `docs/railway-operations.md`, `docs/operations-api-proposal.md` (conflict check)
- `README.md` (conflict check)

---

## 1) Readiness audit (10 required items)

### 1. Final PRD and MVP scope
- **Status:** **Incomplete**
- **Existing document or file:** `docs/PRD.md`
- **What needs to be decided or fixed:**
  - PRD is a draft baseline (v1.0), not marked final/approved.
  - MVP scope is mixed with post-MVP/advanced items (payments/refunds/tickets/QR/ops are listed but not prioritized as MVP vs phase 2).
  - No explicit MVP acceptance criteria, user stories, out-of-scope list per release, or success metrics.
  - "Passenger account management with restricted permissions" for admin is undefined (which actions are allowed?).
  - Booking cancellation/refund policy is not defined (time window, fees, eligibility).
  - No PRD sign-off.

### 2. Role and permission matrix
- **Status:** **Incomplete** (strong draft exists)
- **Existing document or file:** `docs/permission-matrix.md`, `docs/authentication.md`, `docs/PRD.md`
- **What needs to be decided or fixed:**
  - Matrix is clear for the 3 roles but still draft/awaiting approval.
  - Several cells are ambiguous (`⚠️`): can admin/super_admin book as passengers? can admin issue refunds? which passenger-management actions are allowed for admin?
  - "Manage operational records" is too broad for MVP.
  - Super-admin creation/promotion flow is optional/undecided.
  - Need a final endpoint-to-permission mapping (API-level enforcement list).

### 3. MongoDB database design
- **Status:** **Incomplete**
- **Existing document or file:** `docs/database-design.md`, `docs/08-system-architecture.md`
- **What needs to be decided or fixed:**
  - Good baseline collections/indexes exist, but not final for MVP.
  - Missing concrete field-level schema for key booking domain objects (fare classes, coach layout, seat map, station stop times, booking passenger details, payment provider fields).
  - `service_occurrences` unique key is marked "final key to confirm".
  - No migration/versioning strategy, seed strategy, or index-creation plan tied to code.
  - No explicit concurrency-control schema for seat holds (hold owner, TTL cleanup, transaction pattern).
  - Payment/refund schema lacks provider-specific fields (gateway choice unknown).
  - No data retention/PII classification decision.

### 4. System architecture
- **Status:** **Incomplete**
- **Existing document or file:** `docs/08-system-architecture.md`, `docs/14-deployment-guide.md`, `docs/deployment.md`
- **What needs to be decided or fixed:**
  - High-level architecture is solid and Vercel-aware, but not final for implementation.
  - Repo layout undecided (single app vs monorepo; where Next.js/Express/shared code live).
  - Express-on-Vercel adapter pattern is decided conceptually but no concrete project structure.
  - Worker platform not selected (Railway/Render/Fly.io/ECS).
  - Redis provider not selected (Upstash/Redis Cloud/Vercel Marketplace).
  - Queue/job mechanism not selected (Mongo-backed jobs, Redis queue, BullMQ-compatible, etc.).
  - Local dev runtime (`vercel dev` vs separate servers) not defined.

### 5. REST API contracts
- **Status:** **Incomplete**
- **Existing document or file:** `docs/api-contracts.md` (baseline), `docs/operations-api-proposal.md` (operations proposal)
- **What needs to be decided or fixed:**
  - Baseline endpoints exist, but not a final contract/spec (no OpenAPI, no full request/response schemas, no validation rules).
  - Missing error code catalog, pagination/filtering conventions, idempotency header rules per endpoint.
  - Booking/cancel/payment/ticket endpoints lack detailed state transitions and edge cases.
  - Admin passenger-management "restricted actions" are undefined.
  - Operations API proposal is broad and partially conflicts with MVP simplicity.
  - No versioning/deprecation policy beyond `/api/v1` prefix.

### 6. UI screen specifications
- **Status:** **Missing**
- **Existing document or file:** None. (Only `docs/accessibility-audit.md` and `docs/internationalization.md` provide future UI requirements; no screen specs.)
- **What needs to be decided or fixed:**
  - Define MVP screens and flows for `passenger`, `admin`, `super_admin`.
  - Required minimum: auth (register/login/reset), train search, availability/seat selection, booking checkout, payment status, my bookings, ticket view, profile, admin dashboard/catalog management, super-admin admin management/settings/reports.
  - Specify navigation, form fields, validation states, empty/error/loading states, responsive behavior, and role-based visibility.
  - Decide seat-selection UX (list/map/both) and ticket/QR presentation.

### 7. Authentication strategy
- **Status:** **Incomplete**
- **Existing document or file:** `docs/authentication.md`, `docs/permission-matrix.md`, `docs/api-contracts.md`
- **What needs to be decided or fixed:**
  - Two options documented (cookie session vs JWT+refresh) but **no final selection**.
  - CSRF strategy depends on auth choice (mandatory for cookie auth).
  - Token/session TTLs, rotation, revocation store, and password-reset flow not finalized.
  - MFA/step-up auth for super_admin not decided.
  - Email verification requirement not decided.
  - Session invalidation on role downgrade/deactivation is required but mechanism not chosen.

### 8. Payment gateway strategy
- **Status:** **Missing**
- **Existing document or file:** None dedicated. (`docs/api-contracts.md` and `docs/database-design.md` mention provider-agnostic webhooks/refunds; `docs/deployment.md` mentions `PAYMENT_WEBHOOK_SECRET`.)
- **What needs to be decided or fixed:**
  - Select payment gateway (e.g., Stripe/Razorpay/SSLCommerz/etc.) based on target market/currency.
  - Define supported payment methods, currency, sandbox strategy, and test-mode policy.
  - Define payment flow: client redirect/embedded vs server-initiated; server-side verification sequence.
  - Define webhook events, signature verification scheme, idempotency keys, retry handling.
  - Define refund flow, partial refunds, reconciliation, and failure states.
  - Confirm no raw card data storage (policy exists, gateway integration must enforce).

### 9. Seat booking and concurrency rules
- **Status:** **Incomplete**
- **Existing document or file:** `docs/database-design.md`, `docs/08-system-architecture.md`, `docs/security-performance-audit.md`, `docs/api-contracts.md`
- **What needs to be decided or fixed:**
  - Core rules are stated (transactions, unique indexes, idempotency, no double booking) but not finalized as an implementable spec.
  - Decide seat-hold model: hold TTL, hold ownership, max holds per user, expiry worker behavior.
  - Define exact transaction boundary for reserve -> pay -> confirm/cancel/expire.
  - Define conflict response (`409`), retry policy for transient Mongo transaction errors, and idempotency-key scope/TTL.
  - Define cancellation rules and inventory release semantics.
  - Define source of truth for seat inventory (per occurrence + coach + seat) and booking confirmation state machine.
  - Define handling for payment success but booking confirmation failure (and vice versa).

### 10. Deployment architecture
- **Status:** **Incomplete**
- **Existing document or file:** `docs/08-system-architecture.md`, `docs/14-deployment-guide.md`, `docs/deployment.md`, `docs/production-checklist.md`
- **What needs to be decided or fixed:**
  - Architecture is well documented, but operational choices are unresolved.
  - Worker platform not selected.
  - Redis provider not selected.
  - MongoDB Atlas tier/networking strategy not selected (M0/M10+, Vercel connectivity method).
  - Vercel project layout not decided (single project/monorepo).
  - No actual env/config files, CI workflows, or IaC manifests exist.
  - Domain/DNS/Sentry/log sink not selected.
  - Preview/prod data isolation policy needs concrete resource names/rules.

---

## 2) Conflicting decisions / inconsistencies

| # | Conflict | Evidence | Impact | Recommended resolution |
|---|---|---|---|---|
| C1 | Role model inconsistency (3-role approved vs older multi-role wording) | `docs/permission-matrix.md`/`docs/authentication.md` define exactly 3 roles; `docs/operations-api-proposal.md` previously listed other roles (partially patched), `docs/security-performance-audit.md` suggests `customer/admin/support/operator`, `docs/railway-operations.md` still contains job-title role names | Implementers may create wrong RBAC model | Treat `docs/authentication.md` + `docs/permission-matrix.md` as source of truth; mark older role mentions as business titles, update audit/portfolio wording later with approval. |
| C2 | PRD says "Not implemented" but earlier prompts described "completed system" / "final verification" | `docs/PRD.md`, `docs/PROJECT_STATUS.md` vs earlier audit/verification task framing | Confusion about actual readiness | Keep `docs/PROJECT_STATUS.md` as source of truth: not implemented, not production-ready. |
| C3 | Auth mechanism undecided | `docs/authentication.md` offers cookie session or JWT+refresh | Affects CSRF, storage, middleware, API contracts | Make one decision before coding. |
| C4 | Payment strategy missing but payment endpoints/fields appear in docs | `docs/api-contracts.md`, `docs/database-design.md`, `docs/deployment.md` | Cannot implement or test payments safely | Select gateway and define contract before payment coding. |
| C5 | Operations module scope is much larger than "Simple-to-Medium" MVP | `docs/railway-operations.md`, `docs/operations-workflows.md`, `docs/operations-api-proposal.md` | Scope creep/risk | Defer operations module to post-MVP unless explicitly approved. |
| C6 | Admin permissions include broad "manage passenger accounts" / "issue refunds" without policy | `docs/PRD.md`, `docs/permission-matrix.md` | Unclear backend authorization rules | Define explicit allowed actions and approval rules. |
| C7 | Architecture assumes Vercel serverless + separate worker, but queue/worker platform undefined | `docs/08-system-architecture.md`, `docs/deployment.md` | Cannot implement background jobs/retries | Decide worker platform + queue mechanism. |
| C8 | README/portfolio contain stale "planned" role text | `README.md` updated partially; `docs/portfolio-presentation.md` generic | Minor documentation drift | Align after MVP decisions finalized. |

## 3) Missing requirements (blocking or high-risk)

### Blocking before coding
- Final MVP scope and explicit out-of-scope list.
- Final auth decision (cookie session vs JWT+refresh) + CSRF/session rules.
- Payment gateway selection and payment/webhook/refund flow.
- Seat booking concurrency spec (holds, TTL, transaction flow, idempotency, state machine).
- Concrete API request/response schemas (minimum OpenAPI or endpoint schema doc).
- UI screen specs/wireframe-level flow for MVP.
- Repo structure decision (monorepo/single app) and local dev workflow.

### High-risk but can follow initial scaffolding decision
- Worker platform + queue mechanism.
- Redis provider + usage boundaries.
- Atlas tier/networking and migration/index strategy.
- Admin passenger-management policy (exact allowed actions).
- Refund/cancellation policy.
- Observability accounts/tooling (Sentry/log drain) and secret-management process.
- CI workflow definitions (after repo structure exists).

## 4) Prioritized action plan (before coding)

### P0 — Decisions required (block coding)
1. **Finalize MVP scope** (1-page): include only passenger auth/search/availability/booking/payment/ticket/cancel-own + minimal admin/super_admin management; defer advanced operations module.
2. **Approve role/permission matrix** with no ambiguous `⚠️` cells for MVP endpoints.
3. **Choose auth strategy** (recommend: secure HttpOnly cookie session for web + CSRF) and document token/session lifecycle.
4. **Choose payment gateway** (market-driven) and define sandbox/webhook/idempotency/refund flow.
5. **Write seat-booking concurrency spec** (seat inventory model, hold TTL, transaction boundaries, idempotency key rules, conflict handling, expiry/cancel behavior).
6. **Define MVP API contract** (endpoint list + request/response schema + error codes + state transitions) aligned to 3 roles.

### P1 — Design artifacts required (before feature implementation)
7. **Create UI screen specifications** for MVP passenger/admin/super_admin flows (can be simple low-fidelity spec; no code).
8. **Finalize DB schema for MVP** (collections, indexes, enums, state machines, migration plan).
9. **Decide deployment implementation choices**: repo layout, Vercel project structure, Redis provider, worker platform, queue approach.
10. **Define local dev/test strategy** (`vercel dev`/services, env var template, seed data, test plan).

### P2 — Ready-to-code gate
11. **Resolve doc conflicts** (mark operations module post-MVP; align stale role wording in audit/portfolio if approved).
12. **Create implementation backlog** from approved MVP spec (epics/tasks with acceptance criteria).
13. **Coding gate checklist:** PRD approved, RBAC approved, auth chosen, payment chosen, concurrency spec approved, API schemas approved, UI specs approved, DB MVP schema approved.

## 5) Audit conclusion
**Not ready to start coding yet.**  
The workspace has useful architecture and security planning docs, and the 3-role auth/RBAC baseline is now documented, but key implementation decisions are still missing (final MVP scope, auth choice, payment gateway, concurrency spec, UI screen specs, and final API/DB schemas). Coding now would create rework and security/integrity risk.

**Recommended next step:** complete P0 decisions and produce approved MVP-spec docs, then run a short "code-start readiness" review.

*Awaiting approval. No application code written. No unnecessary documentation created. No approved decisions changed.*