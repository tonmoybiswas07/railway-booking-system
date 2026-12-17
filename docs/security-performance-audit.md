# Security & Performance Audit Report

## Status
- **Audit type:** Senior Security Engineer + Performance Engineer review (documentation + workspace audit)
- **Date:** 2026-12-17
- **Audited workspace:** `/Users/tonmoybiswas/web14/Projects/railway-ticket-system`
- **Code modified:** No (read-only audit)

## Scope and evidence
Inspected the entire workspace and all available project documentation.

**Files found (complete):**
- `docs/08-system-architecture.md`
- `docs/14-deployment-guide.md`

**Not found:** no application source code, no `package.json`, no server/API code, no frontend code, no database schema/migrations, no worker code, no CI workflow files (`.github/workflows`), no Docker/IaC/Vercel config files, no test files, no dependency lockfiles.

Because the Railway Ticket Booking System is **not implemented in this workspace**, this audit covers:
1. **Documented architecture/deployment controls** (what is specified).
2. **Missing/verifiable controls** (what cannot be confirmed due to absent implementation).
3. **Security/performance risks** implied by the current design gaps.

> **Important:** Items marked “Not verifiable (no implementation)” are reported as risks because the control cannot be confirmed. They should be re-audited once code exists.

## Executive summary (prioritized)
The workspace contains architecture/deployment documentation only. There is no implemented system to validate. The highest-risk areas for a railway ticket booking system are **booking concurrency/double-booking prevention**, **payment webhook security/idempotency**, **authentication/RBAC enforcement**, and **input validation/rate limiting**—none of which are implemented or specified at an enforceable level. The documented Vercel serverless + separate worker architecture is directionally sound, but it introduces concrete security/performance constraints (connection storms, timeouts, env isolation, statelessness) that require explicit implementation controls.

**Severity counts (findings):** Critical: 5, High: 8, Medium: 8, Low: 3.

---

## Findings

### 1. No application code or security controls implemented
- **Severity:** Critical
- **Affected file or module:** Entire workspace (no source code). Evidence: only `docs/08-system-architecture.md`, `docs/14-deployment-guide.md` exist.
- **Why it is a problem:** Authentication, authorization, validation, booking integrity, payment handling, logging redaction, and performance controls cannot exist or be verified. Any deployment based on current state would have no enforceable security boundary.
- **Recommended fix:** Implement the system per approved architecture; add security/performance acceptance criteria and a follow-up code audit before production. Add minimum baseline: auth, RBAC, schema validation, rate limiting, transaction-safe booking flow, webhook verification/idempotency, tests, CI checks.

### 2. Authentication design is unspecified (no concrete auth model)
- **Severity:** Critical
- **Affected file or module:** `docs/08-system-architecture.md` (Security/Environment sections), `docs/14-deployment-guide.md` (env vars list includes `JWT_SECRET` only); no auth module/code.
- **Why it is a problem:** “JWT/session secrets” is mentioned but there is no defined authentication mechanism (JWT vs session), token lifetime/rotation, refresh strategy, logout/revocation, password storage, MFA/admin protection, or account lockout. Weak/undefined auth leads to account takeover and unauthorized booking/payment actions.
- **Recommended fix:** Specify and implement: password hashing (Argon2id/bcrypt with strong params), access+refresh token strategy or secure server sessions, short-lived access tokens, refresh rotation/revocation, logout invalidation, rate-limited login, account lockout/captcha on abuse, secure password reset flow, and audited admin authentication. Document token claims, TTLs, and key rotation.

### 3. Role-based authorization (RBAC) is not defined or enforceable
- **Severity:** Critical
- **Affected file or module:** `docs/08-system-architecture.md` (API responsibilities mention “admin operations” but no RBAC model); no code.
- **Why it is a problem:** Without an explicit role/permission matrix and server-side enforcement, users may access admin endpoints (train/schedule management, refunds, user data) or other users’ bookings. Client-side checks alone are bypassable.
- **Recommended fix:** Define roles (e.g., `customer`, `admin`, `support`/`operator` as needed) and a permission matrix per endpoint/action. Enforce authorization server-side on every API handler; deny by default. Add ownership checks for booking/payment resources (`booking.userId === auth.userId`). Add integration tests for privilege escalation and IDOR.

### 4. Booking concurrency / double-booking prevention is only high-level
- **Severity:** Critical
- **Affected file or module:** `docs/08-system-architecture.md` (“Transactional booking flow” example); no booking code/schema.
- **Why it is a problem:** The doc states “use MongoDB transactions” but does not define the concrete seat-locking/reservation model, unique constraints, idempotency keys, conflict handling, or hold expiry. In a railway booking system this can cause double-booked seats, oversold inventory, lost updates, or inconsistent payment/booking state under concurrent requests.
- **Recommended fix:** Design and implement an explicit concurrency strategy:
  - Model seat inventory with atomic conditional updates (e.g., decrement available seats only when `available >= requested`).
  - Use MongoDB replica-set transactions for multi-document invariants (seat hold + booking + payment state).
  - Add unique indexes to prevent duplicates (e.g., one active seat allocation per seat/train/date/coach; unique booking reference; unique payment provider event/intent ID).
  - Use idempotency keys for booking creation/payment confirmation endpoints.
  - Implement seat-hold TTL/expiry and reconciliation worker.
  - Retry transient transaction errors with bounded backoff; return conflict (409) on inventory contention.
  - Load-test concurrent booking scenarios.

### 5. Payment webhook security and idempotency are not specified
- **Severity:** Critical
- **Affected file or module:** No payment module/webhook handlers; `docs/08-system-architecture.md` mentions “payments/order orchestration” and workers only generally.
- **Why it is a problem:** Payment webhooks are a common attack/fragility vector. Without signature verification, replay protection, idempotency, and state-machine validation, attackers can forge payment events, replay old events, or cause duplicate booking confirmation/refunds.
- **Recommended fix:** For the chosen payment provider:
  - Verify webhook signatures using the provider’s official scheme and raw request body.
  - Enforce timestamp/tolerance checks to prevent replay.
  - Store and enforce idempotency on provider event ID (unique index); process exactly once.
  - Validate event amount/currency/booking ID against stored intent.
  - Use a strict booking/payment state machine (no invalid transitions).
  - Process webhook side effects transactionally where possible; enqueue async follow-up work.
  - Log verification failures without leaking secrets.

### 6. API input validation is not specified/implemented
- **Severity:** High
- **Affected file or module:** `docs/08-system-architecture.md` (“validation” mentioned generally); no API routes/schemas.
- **Why it is a problem:** Unvalidated input enables injection, type confusion, mass assignment, malformed booking requests, and DoS via large payloads. Booking systems handle IDs, dates, seat counts, and payment references that must be strictly validated.
- **Recommended fix:** Add schema validation at API boundaries (e.g., Zod/Joi) for params/query/body/headers. Enforce types, length limits, enums, date formats, ObjectId format, numeric ranges, and allowlists. Reject unknown fields where appropriate. Centralize validation middleware and return consistent 4xx errors.

### 7. Rate limiting and abuse protection are not implemented
- **Severity:** High
- **Affected file or module:** `docs/08-system-architecture.md` mentions “Apply rate limiting (Redis-backed where appropriate)”; no implementation/config.
- **Why it is a problem:** Without rate limiting, login, booking search, booking creation, and webhook-adjacent endpoints are vulnerable to brute force, credential stuffing, scraping, inventory denial, and cost amplification (serverless invocations/DB load).
- **Recommended fix:** Implement Redis-backed rate limits (or Upstash-compatible) per IP/user/route class. Add stricter limits for auth endpoints, booking creation, and password reset. Add bot protection/captcha where appropriate. Return `429` with retry headers. Monitor rate-limit hits.

### 8. MongoDB query security controls are not specified
- **Severity:** High
- **Affected file or module:** No data-access code; `docs/08-system-architecture.md`/`docs/14-deployment-guide.md` mention MongoDB Atlas but no query-safety rules.
- **Why it is a problem:** MongoDB apps are vulnerable to NoSQL injection/operator injection (e.g., `$ne`, `$gt`, `$where`) and unsafe query construction when user input is passed directly into filters. This can expose data or bypass auth.
- **Recommended fix:** Use typed query builders/DAOs; never build queries from raw untrusted objects. Validate input types (strings/IDs) before queries. Disallow operator keys in user-controlled objects. Disable/avoid `$where`. Use least-privilege DB users and projection limits. Add tests for operator-injection payloads.

### 9. MongoDB indexes and performance-critical query plan are missing
- **Severity:** High
- **Affected file or module:** `docs/08-system-architecture.md` states “Indexes: required…” but none defined; no schema/migrations.
- **Why it is a problem:** Booking/search flows will degrade rapidly without indexes. Missing unique indexes also undermine double-booking/idempotency guarantees. Slow queries increase Vercel timeout risk and Atlas load/cost.
- **Recommended fix:** Define and create indexes for actual query patterns before launch, including (examples, to confirm with schema):
  - users: unique `email`.
  - trains/routes/schedules: search keys (origin, destination, date/time), unique schedule identifiers.
  - seat inventory: unique seat/train/date (or equivalent) + availability lookup index.
  - bookings: `userId + createdAt`, booking reference unique, status/date indexes.
  - payments/webhooks: unique provider payment/event IDs, bookingId index.
  - idempotency keys: unique key + scope + expiry.
  Use `explain()` and load tests; monitor slow queries.

### 10. Secret/environment variable exposure risks (configuration incomplete)
- **Severity:** High
- **Affected file or module:** `docs/14-deployment-guide.md` env table; no `.env.example`, no secret scanning, no runtime config validation.
- **Why it is a problem:** The env list is incomplete for a real booking/payment system (missing webhook secrets, CORS origins, cookie/session config, encryption keys, CSRF/config as applicable). No startup validation means misconfiguration can fail open or leak errors. No secret scanning/rotation process increases leak risk.
- **Recommended fix:** Create `.env.example` (no secrets), implement startup env validation (fail fast). Add required vars: payment webhook secret(s), allowed origins, session/cookie settings, token TTLs, encryption key (if storing sensitive data), queue/worker credentials. Add secret scanning in CI, least-privilege access, and rotation procedures.

### 11. CSRF protection is not addressed
- **Severity:** High
- **Affected file or module:** No frontend/API auth implementation; docs do not mention CSRF.
- **Why it is a problem:** If cookie-based auth is used (possible given “JWT/session secrets” ambiguity), state-changing endpoints (booking, cancel, profile, admin actions) are vulnerable to CSRF. Even with JWT, storing tokens in cookies without CSRF defenses is risky.
- **Recommended fix:** Decide auth transport explicitly. If cookies are used: `HttpOnly`, `Secure`, `SameSite=Lax/Strict` as appropriate, CSRF tokens/double-submit for state-changing requests, and strict Origin/Referer checks. If bearer tokens are used in headers, do not store them in insecure storage; still protect against XSS.

### 12. XSS and frontend output-safety controls are not verifiable
- **Severity:** High
- **Affected file or module:** No frontend code.
- **Why it is a problem:** Ticketing apps display user and booking data; unsafe rendering can lead to XSS, session/token theft, and fraudulent actions. Next.js reduces some risk, but `dangerouslySetInnerHTML`, unsafe markdown, or leaking tokens to client JS can reintroduce it.
- **Recommended fix:** Avoid `dangerouslySetInnerHTML`; sanitize any rich HTML/markdown. Use strict Content-Security-Policy, secure cookie settings, escape user content by default, and avoid storing sensitive tokens in localStorage. Add frontend security linting and tests.

### 13. No transport/security headers or CORS policy is defined
- **Severity:** Medium
- **Affected file or module:** `docs/08-system-architecture.md` mentions “CORS configuration” generally; no implementation.
- **Why it is a problem:** Overly permissive CORS (`*` with credentials) or missing security headers increases exposure to browser-based attacks and data exfiltration.
- **Recommended fix:** Define explicit CORS allowlist per environment (preview/prod domains only), allowed methods/headers, and credential policy. Add security headers (CSP, HSTS via platform, `X-Content-Type-Options`, `Referrer-Policy`, frame protections as applicable). Do not use wildcard origins with credentials.

### 14. Sensitive data exposure in logs/errors is not controlled
- **Severity:** Medium
- **Affected file or module:** `docs/08-system-architecture.md`/`docs/14-deployment-guide.md` require structured logs but no redaction policy; no code.
- **Why it is a problem:** Logs/monitoring can leak passwords, JWTs, webhook payloads/signatures, card/payment PII, personal data, and DB URIs. This creates compliance and incident-response risk.
- **Recommended fix:** Define a logging redaction policy. Never log secrets, auth headers, cookies, raw webhook signatures, or full payment payloads. Mask PII. Use structured error codes; return safe client-facing errors. Scrub Sentry breadcrumbs/contexts. Audit logs for admin/payment actions.

### 15. Health/readiness endpoints may leak operational details if implemented naively
- **Severity:** Medium
- **Affected file or module:** `docs/08-system-architecture.md`, `docs/14-deployment-guide.md` (`/api/health`, `/api/health/ready`).
- **Why it is a problem:** Readiness checks often leak dependency errors, connection strings, versions, or internal topology when over-detailed. Public exposure can aid attackers and cause information disclosure.
- **Recommended fix:** Keep liveness public/minimal. Protect readiness (auth, internal-only, or minimal response) and return coarse status (`ok/degraded/down`) without secrets/stack traces. Rate-limit health endpoints and monitor separately.

### 16. Vercel serverless connection management is a performance/reliability risk
- **Severity:** Medium
- **Affected file or module:** `docs/08-system-architecture.md` and `docs/14-deployment-guide.md` (connection reuse noted) ; no implementation.
- **Why it is a problem:** Each warm/cold function instance can create MongoDB/Redis connections. Without global caching, max-pool limits, and timeouts, traffic spikes can exhaust Atlas connections, causing booking failures and high latency.
- **Recommended fix:** Implement singleton Mongo client/pool cached in module scope. Set conservative pool sizes per function, connection/server selection timeouts, and retryable reads/writes where safe. Use Upstash HTTP Redis or a serverless-safe Redis client pattern. Load-test connection behavior.

### 17. No API timeout/budget/idempotent async pattern for heavy operations
- **Severity:** Medium
- **Affected file or module:** `docs/08-system-architecture.md` (limitations mention offloading), `docs/14-deployment-guide.md`; no code.
- **Why it is a problem:** Search, reporting, bulk admin actions, or ticket generation can exceed Vercel function duration/memory limits, causing timeouts and partial work. Retried requests may duplicate side effects without idempotency.
- **Recommended fix:** Define per-endpoint latency budgets. Use pagination/cursoring for list/search endpoints. Offload heavy work to workers with `202 Accepted` + job status. Add idempotency keys for POST operations and safe retry semantics.

### 18. Preview/production environment isolation is documented but not technically enforced
- **Severity:** Medium
- **Affected file or module:** `docs/14-deployment-guide.md` (Preview/Production sections); no actual Vercel/GitHub/Atlas config.
- **Why it is a problem:** Preview deployments can accidentally use production DB/Redis/secrets if env scopes are misconfigured. This risks data corruption, test-data pollution, and secret exposure in less-controlled branches.
- **Recommended fix:** Enforce separate Atlas projects/clusters (or DBs) and Redis namespaces/instances for preview and production. Use distinct credentials with least privilege. Restrict preview access (Vercel Authentication/Protection) where possible. Add startup guardrails (e.g., refuse to start if `APP_ENV=preview` points to prod DB name/host pattern).

### 19. CI/CD security gates are described but not present
- **Severity:** Medium
- **Affected file or module:** No `.github/workflows/`; `docs/14-deployment-guide.md` describes CI/CD.
- **Why it is a problem:** Without enforced CI checks, vulnerable or broken code can be deployed. Missing dependency scanning/secret scanning increases supply-chain and leak risk.
- **Recommended fix:** Add GitHub Actions workflows for lint/typecheck/tests/build. Add SAST/dependency audit (`npm audit`/OSV), secret scanning, and branch protection required checks. Protect main/production branch and require reviews.

### 20. Dependency and supply-chain security cannot be assessed
- **Severity:** Medium
- **Affected file or module:** No `package.json`, lockfile, or dependency manifests.
- **Why it is a problem:** Vulnerable/outdated packages (auth, HTTP, MongoDB, payment SDKs) are a major risk. Without lockfiles and audits, builds are non-reproducible and susceptible to supply-chain compromise.
- **Recommended fix:** Use lockfiles, pinned versions, automated dependency updates (Dependabot/Renovate), CI audit, and SBOM/provenance where feasible. Review payment/auth SDK versions carefully.

### 21. Accessibility and frontend performance are not verifiable
- **Severity:** Low
- **Affected file or module:** No frontend code.
- **Why it is a problem:** Booking flows must be usable on low-end devices and assistive technologies. Poor semantics, focus handling, contrast, or heavy client bundles reduce conversion and can exclude users.
- **Recommended fix:** When implementing UI: use semantic HTML, labeled form controls, keyboard navigation, focus management, ARIA only where needed, color-contrast compliance, error summaries, and responsive layouts. Measure Core Web Vitals, bundle size, and server/client component boundaries in Next.js.

### 22. Observability is planned but missing concrete privacy/performance SLOs
- **Severity:** Low
- **Affected file or module:** `docs/08-system-architecture.md`, `docs/14-deployment-guide.md`.
- **Why it is a problem:** Logs/metrics without SLOs, alert thresholds, and redaction rules produce noisy data and can miss real incidents (double-booking spikes, webhook failures, DB saturation).
- **Recommended fix:** Define SLOs (availability, p95 latency for search/booking, booking success rate, webhook processing lag). Add alerts for 5xx/timeout spikes, DB connection saturation, transaction conflicts, queue backlog, and payment reconciliation mismatches. Include dashboards and runbooks.

### 23. Backup/restore and disaster recovery are under-specified
- **Severity:** Low
- **Affected file or module:** `docs/14-deployment-guide.md` mentions “automated backups” for Atlas; no restore/runbook details.
- **Why it is a problem:** Booking/payment data is business-critical. Without tested restore procedures, accidental deletion, bad migrations, or fraud response can cause irreversible data loss.
- **Recommended fix:** Define RPO/RTO, enable Atlas backups/PITR as needed, document restore drills, migration rollback plans, and incident runbooks. Test backup restoration periodically.

---

## Requested audit area coverage (quick map)

| Audit area | Result | Key findings |
|---|---|---|
| Authentication and role-based authorization | Not implemented / unspecified | #1, #2, #3 |
| API validation and rate limiting | Not implemented / partially documented | #1, #6, #7 |
| MongoDB query security and indexes | Not implemented / partially documented | #8, #9, #16 |
| Booking concurrency and double-booking prevention | High-level only; no enforceable design | #4, #9 |
| Payment webhook security and idempotency | Not specified | #5 |
| Secret and environment variable exposure | Partially documented; controls missing | #10, #18, #20 |
| XSS, CSRF, injection and other common vulnerabilities | Not verifiable; design gaps | #6, #8, #11, #12, #13 |
| Frontend performance and accessibility | Not verifiable (no frontend) | #21 |
| API response time and database query efficiency | Not verifiable; risks identified | #9, #16, #17 |
| Logging and sensitive data exposure | Partially documented; redaction missing | #14, #15, #22 |

## Recommended remediation priority (action order)
1. **Blocker (before any implementation release):** define auth/RBAC model, booking concurrency strategy, payment webhook verification+idempotency, input validation schema, rate limiting.
2. **Blocker (before production):** implement MongoDB transaction-safe booking flow + unique indexes, secure secret/config management, CSRF/CORS/security headers, log redaction, Sentry integration.
3. **Pre-launch hardening:** CI security gates, dependency scanning/lockfiles, load tests (booking concurrency, connection pools), DR/backup drills, SLO alerts.
4. **Post-launch continuous:** monitoring tuning, slow-query review, periodic penetration testing, access reviews/secret rotation.

## Audit conclusion
**No production security/performance approval can be granted** at this stage because the system is not implemented in the workspace. The two existing docs provide a reasonable deployment direction but lack enforceable security and performance controls. After implementation, perform a code-level re-audit against this report with evidence (endpoints, schemas, indexes, tests, configs, and load-test results).

*End of report. Awaiting approval before any code changes.*