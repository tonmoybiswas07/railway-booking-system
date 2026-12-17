# Future Roadmap — Railway Ticket Booking System

## Status
- **Document type:** Post-MVP product/engineering roadmap (proposal only)
- **Date:** 2026-12-17
- **Implementation:** None (do not implement without approval)
- **Approval:** Awaiting approval

## Basis (verified inputs)
This roadmap is based on the verified workspace documentation:

- `docs/08-system-architecture.md` (approved Vercel-targeted architecture)
- `docs/14-deployment-guide.md`
- `docs/deployment.md` / `docs/production-checklist.md`
- `docs/security-performance-audit.md`
- `docs/PROJECT_STATUS.md` (confirms no implemented/deployed application in this workspace)

**Not available in workspace:** PRD, implemented codebase, user-flow specs, analytics data, or production metrics. Where PRD/workflow details are missing, assumptions are stated explicitly.

## Current baseline (must be completed before post-MVP expansion)
Per `docs/PROJECT_STATUS.md` and the security audit, the core system is not yet implemented/deployed. Before post-MVP features, complete MVP essentials:

- Auth/RBAC with secure session/token lifecycle and ownership checks.
- Input validation, rate limiting, CORS/CSRF/XSS protections.
- MongoDB Atlas replica-set transaction-safe booking flow with idempotency and double-booking prevention.
- Payment webhook signature verification + idempotent event processing.
- Observability (structured logs, Sentry, health checks), CI/CD, backup/restore drills.
- Safe staging/production smoke tests with evidence.

---

## Priority definitions
- **P0:** Essential for trust, safety, or MVP readiness/operational viability.
- **P1:** High-value post-MVP improvement; build after MVP is stable.
- **P2:** Optional enhancement; build when justified by demand/metrics.

---

## Essential improvements (P0/P1)

### 1. Automated refund workflows
1. **User value:** Gives passengers a clear, timely refund path for cancellations, failed bookings, or service disruptions; reduces support burden and increases trust.
2. **Technical complexity:** **High.** Requires a refund state machine, idempotent payment-provider integration, reconciliation jobs, partial/full refund rules, audit trail, and admin override controls.
3. **Dependencies:** MVP booking/payment data model; payment provider refund API; webhook/event handling; MongoDB transactions; separate worker platform for async processing; admin/support RBAC.
4. **Security and operational risks:** Duplicate/incorrect refunds, refund fraud, missing idempotency causing double refunds, inconsistent booking/payment state, PII leakage in logs, manual reconciliation gaps.
5. **Priority:** **P1** (essential post-MVP for a real ticketing business; not before core booking/payment correctness).

### 2. Email and SMS notifications
1. **User value:** Confirms bookings/cancellations/payments and delivers time-sensitive updates (delays, gate/platform changes) through reliable channels.
2. **Technical complexity:** **Medium.** Template management, provider integration, opt-in/preferences, delivery status tracking, retries, and unsubscribe/compliance handling.
3. **Dependencies:** Separate worker platform (for sends/retries), notification templates, user contact verification, event triggers from booking/payment/delay systems, provider accounts (email/SMS).
4. **Security and operational risks:** PII exposure (email/phone), spam/abuse, provider outages, duplicate sends without idempotency, cost spikes, phishing/spoofing risk if templates/domains are misconfigured.
5. **Priority:** **P1** (essential for production-grade customer communication).

### 3. Live seat availability updates
1. **User value:** Reduces failed booking attempts by showing near-real-time seat changes during search/selection.
2. **Technical complexity:** **Medium-High.** Needs efficient availability queries, cache invalidation, and a safe update mechanism (polling/SSE/WebSocket). Vercel serverless limits long-lived connections.
3. **Dependencies:** Finalized seat-inventory model and indexes; booking concurrency controls; Redis/pub-sub or polling strategy; frontend state management; load testing.
4. **Security and operational risks:** Stale data causing booking conflicts, race conditions, high read load on MongoDB, DoS/cost amplification from frequent polling, leakage of inventory internals.
5. **Priority:** **P1** (high value, but only after atomic booking/inventory correctness is proven).

### 4. Train delay notifications
1. **User value:** Helps passengers react to disruptions, reducing missed trains and support contacts.
2. **Technical complexity:** **Medium.** Requires delay-event ingestion, affected-booking lookup, notification fan-out, throttling/deduplication, and user preference handling.
3. **Dependencies:** Reliable train schedule data source (manual admin input or external feed; no feed verified in workspace), notification system (email/SMS/push), worker queue, user-booking linkage.
4. **Security and operational risks:** False/late alerts from bad data source, alert storms, duplicate notifications, operational overload during major incidents.
5. **Priority:** **P1** (essential once a trustworthy delay data source exists).

### 5. Mobile-friendly PWA experience
1. **User value:** Faster repeat access, better mobile usability, and resilient behavior on weak networks for travelers.
2. **Technical complexity:** **Medium.** Responsive UI, service worker caching strategy, offline-safe pages, install manifest, and update/versioning behavior.
3. **Dependencies:** Implemented Next.js frontend; stable API contracts; UX design for mobile flows; careful caching rules for auth/booking data.
4. **Security and operational risks:** Stale cached booking/ticket data, accidental caching of sensitive responses, confusing offline states for transactional actions.
5. **Priority:** **P1** (essential for modern mobile usability; scope should exclude offline transactional booking).

### 6. Accessibility improvements
1. **User value:** Makes booking usable for passengers using keyboards, screen readers, low vision, or assistive technologies; broadens reach and reduces usability failures.
2. **Technical complexity:** **Low-Medium** (ongoing). Semantic UI, keyboard flows, focus management, ARIA where needed, contrast, form errors, and accessibility testing.
3. **Dependencies:** Implemented frontend UI; design system/component standards; automated axe/lint checks and manual screen-reader testing.
4. **Security and operational risks:** Low direct security risk; operational risk is shipping inaccessible critical flows (booking/payment) causing user harm and support/compliance issues.
5. **Priority:** **P1** (essential quality baseline; should be built into MVP UI, but listed as post-MVP improvement because no UI exists yet).

---

## Optional improvements (P2, evaluate after MVP metrics)

### 7. Real-time train tracking
1. **User value:** Lets passengers see current train position/status, improving confidence and journey planning.
2. **Technical complexity:** **High.** Requires external GPS/rail data feed integration, map/UI rendering, location update pipeline, and fallback for missing data.
3. **Dependencies:** Trusted real-time data provider/API contract; map provider; worker ingestion pipeline; caching; mobile-friendly UI.
4. **Security and operational risks:** Third-party feed outages/inaccuracy, location-data licensing constraints, API key exposure, increased cost/load, misleading status if stale.
5. **Priority:** **P2** (valuable, but depends on external data availability and operational maturity).

### 8. Advanced analytics
1. **User value:** Helps operators understand booking conversion, route demand, cancellations, delays, and revenue trends for better decisions.
2. **Technical complexity:** **Medium-High.** Event schema, data pipeline/warehouse, dashboards, permissions, and data-quality controls.
3. **Dependencies:** Stable domain events and data model; logging/event collection; analytics store/tool (e.g., warehouse/BI); RBAC for admin analytics.
4. **Security and operational risks:** PII over-collection, improper access to business/user data, metric inconsistency, compliance/retention issues.
5. **Priority:** **P2** (useful after MVP has real traffic and clean event definitions).

### 9. Passenger loyalty and reward points
1. **User value:** Encourages repeat bookings through points, tiers, and rewards.
2. **Technical complexity:** **High.** Points ledger, accrual/redemption rules, expiry, fraud controls, reversals on refunds/cancellations, and customer support tooling.
3. **Dependencies:** Stable user/booking/payment/refund systems; immutable ledger-style data model; admin/config tools; anti-fraud monitoring.
4. **Security and operational risks:** Points fraud/abuse, accounting inconsistencies, race conditions on accrual/redemption, costly rollback/reconciliation errors.
5. **Priority:** **P2** (business-growth feature; avoid before core transactional correctness).

### 10. Multi-language support
1. **User value:** Expands accessibility/usability for passengers in different languages/locales.
2. **Technical complexity:** **Medium.** i18n framework, translation keys, locale routing/formatting, content workflow, and QA across languages.
3. **Dependencies:** Implemented frontend and user-facing message catalog; translation process; locale-aware date/time/number formatting; support for multilingual notifications.
4. **Security and operational risks:** Missing/incorrect translations in critical flows (refund/payment/errors), fallback bugs, increased QA/support complexity.
5. **Priority:** **P2** (important for specific markets; prioritize based on target users).

### 11. Multiple currencies
1. **User value:** Improves clarity and conversion for users paying in local currencies.
2. **Technical complexity:** **High.** Currency conversion/display rules, FX source, rounding, tax/fee handling, settlement currency strategy, and reporting consistency.
3. **Dependencies:** Payment provider multi-currency support; pricing rules; accounting/reporting model; careful booking/payment schema design.
4. **Security and operational risks:** Rounding/FX errors, mismatched charge vs. displayed amount, refund currency mismatch, reconciliation/audit complexity, regulatory/tax exposure.
5. **Priority:** **P2** (only if market requires it; high operational risk).

---

## Recommended sequencing (post-MVP)
1. **MVP hardening (P0 prerequisites):** complete items listed in "Current baseline" and security audit blockers.
2. **P1 essentials:** Accessibility improvements + mobile-friendly PWA baseline + email/SMS notifications.
3. **P1 transactional/operations:** Live seat availability updates (after inventory correctness/load tests) + train delay notifications (after reliable data source) + automated refund workflows.
4. **P2 growth/expansion:** Advanced analytics, loyalty/rewards, multi-language, real-time tracking, multiple currencies (market-driven).

## Decision notes
- Do not start P1/P2 features until MVP booking/payment integrity, auth/RBAC, and observability are implemented and verified.
- Features involving external providers (SMS/email/payment/refund/maps/train feeds/FX) require provider selection, cost modeling, and legal/compliance review before implementation.
- Any feature that adds real-time behavior must respect the approved Vercel serverless architecture (no persistent workers on Vercel Functions).

*End of roadmap. Awaiting approval.*