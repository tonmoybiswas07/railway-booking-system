# Fraud & Abuse Prevention Strategy — Railway Ticket Booking System

## Status
- **Document type:** Security design proposal (no implementation)
- **Date:** 2026-12-17
- **Author role:** Senior Application Security Engineer
- **Approval:** Awaiting approval

## 1) Purpose
Define a fraud and abuse prevention strategy for the Railway Ticket Booking System covering booking bots, account abuse, payment fraud indicators, seat-hold abuse, API protection, and admin investigation workflows.

## 2) Verified baseline
- Workspace is documentation-only; no application code is implemented (`docs/PROJECT_STATUS.md`).
- Approved architecture: Next.js + Express API on Vercel serverless, MongoDB Atlas replica set, managed Redis, separate worker platform (`docs/08-system-architecture.md`).
- Security audit identified missing auth/RBAC, validation, rate limiting, idempotency, webhook verification, and logging controls (`docs/security-performance-audit.md`).

## 3) Core principles (non-negotiable)
- **No automatic accusation or permanent ban on weak signals.** Weak signals only increase monitoring/risk score or trigger soft controls (CAPTCHA, throttling, step-up verification).
- **Never store raw card information.** Use payment provider tokens/IDs only; PCI-sensitive data stays with provider.
- **Protect passenger privacy.** Minimize PII in logs/alerts; use internal IDs, masking, and role-based access.
- **Keep payment verification server-side.** Never trust client-side payment success; verify via provider API/webhook signatures and server-side state.
- **Defense in depth.** Combine identity, device/session, rate limits, booking integrity, payment verification, and human review.
- **Explainable decisions.** Risk actions must have reason codes and audit records.

## 4) Threats and abuse cases evaluated

| Area | Abuse scenario | Primary controls |
|---|---|---|
| Automated booking bots | Scripted search/hold/booking to hoard seats | Rate limits, bot challenge, velocity rules, device/session reputation |
| Repeated failed booking attempts | Card testing, inventory probing, auth abuse | Failure thresholds, backoff, temporary throttles, alerting |
| Suspicious account activity | Account takeover, anomalous login/booking behavior | Step-up auth, session risk scoring, IP/device anomaly checks |
| Multiple account abuse | Same actor creates many accounts to bypass limits | Fingerprint/linkage signals (weak), dedupe heuristics, manual review |
| Unusual booking patterns | Rapid route hopping, mass bookings, improbable travel patterns | Velocity/rule scoring, hold limits, review queue |
| Payment fraud indicators | Failed verification, mismatched details, webhook anomalies | Server-side verification, provider risk signals, idempotency, manual review |
| Duplicate booking attempts | Retries causing duplicate holds/charges/bookings | Idempotency keys, unique constraints, safe retry responses |
| Seat-hold abuse | Hold seats without completing purchase | Hold TTL, per-user/IP limits, release on expiry, abuse scoring |
| API abuse | Scraping, credential stuffing, endpoint flooding | WAF/rate limits, auth throttling, schema validation |
| Admin fraud | Insider misuse of refunds/overrides | RBAC, approvals, immutable audit logs, least privilege |

## 5) Detection rules and signals

### 5.1 Automated booking bot detection
- **Signals (weak/medium):** high request velocity, missing/abnormal browser signals, identical timing patterns, headless automation indicators, many searches with no purchase, rapid seat-map traversal.
- **Rules:** trigger soft challenge when velocity exceeds per-session/IP thresholds; block request only on strong verified automation + abuse pattern.
- **Action:** CAPTCHA/JS challenge (accessible), throttle, require authenticated session for booking actions.

### 5.2 Repeated failed booking attempts
- **Signals:** repeated 4xx/5xx booking failures, payment declines, invalid seat selection, repeated idempotency conflicts.
- **Rules:** per account/IP/device sliding-window thresholds; distinguish user error vs systematic abuse.
- **Action:** progressive backoff, temporary booking cooldown, show clear user guidance.

### 5.3 Suspicious account activity
- **Signals:** new device + geo anomaly + password reset + immediate high-value booking, impossible travel/login patterns, multiple failed logins.
- **Rules:** risk score increase; no permanent ban.
- **Action:** step-up verification (email/OTP), session invalidation, notify user.

### 5.4 Multiple account abuse
- **Signals (weak):** shared device fingerprint, IP, payment token, phone/email pattern, delivery contact overlap.
- **Rules:** never auto-ban on shared IP/device alone (public Wi-Fi/family). Require corroborating signals.
- **Action:** link accounts for analyst review; apply limits to abusive cluster only after review.

### 5.5 Unusual booking patterns
- **Signals:** many bookings in short window, same-seat contention attempts, conflicting itineraries, high cancellation/refund ratio.
- **Rules:** compare to baseline per route/time window; flag anomalies.
- **Action:** hold review for high-risk cases, limit concurrent holds, manual confirmation.

### 5.6 Payment fraud indicators
- **Signals:** provider decline codes, AVS/CVV mismatch indicators from provider (no raw card data), repeated failed payments, webhook signature mismatch, amount/currency mismatch, refund abuse.
- **Rules:** server-side verification required; mismatch on amount/currency/booking ID = reject and alert.
- **Action:** block transaction attempt, require alternative payment method, analyst review.

### 5.7 Duplicate booking attempts
- **Signals:** same idempotency key reused with same payload, rapid retries, duplicate webhook events.
- **Rules:** idempotent create-booking and webhook handlers; same key+same payload returns original result; same key+different payload returns conflict.
- **Action:** safe dedupe, no duplicate charge/seat allocation.

### 5.8 Seat-hold abuse
- **Signals:** repeated holds without checkout, holds near departure to block inventory, many expired holds.
- **Rules:** max active holds per user/account/IP/device; hold TTL; cooldown after repeated expiries.
- **Action:** auto-expire holds, temporary hold restriction, review queue.

### 5.9 API rate limiting
- **Signals:** requests/minute by IP, user, route, auth state.
- **Rules:** tiered limits (see below) with Redis-backed counters; stricter for auth/booking/payment endpoints.
- **Action:** 429 with Retry-After; progressive block for sustained abuse.

### 5.10 Admin fraud investigation tools
- **Capabilities:** search by booking/user/payment/event ID; view risk timeline, linked signals, audit logs, refund/booking actions; case notes; approval workflow.
- **Controls:** RBAC, least privilege, immutable audit, export logging, no raw card/secret display.

## 6) Risk scoring approach

### Model (initial, rule-based)
Use explainable rule-based scoring before ML (no training data exists).

- **Score range:** 0-100 per event/session/account.
- **Bands:**
  - 0-29 Low: normal.
  - 30-59 Medium: soft controls (throttle/CAPTCHA/step-up).
  - 60-79 High: restrict risky actions, queue for review.
  - 80-100 Critical: block specific action (not account-wide permanent ban) pending review.

### Example signal weights (starting point; tune with data)
| Signal | Weight | Confidence |
|---|---:|---|
| Velocity exceeds route threshold | +10 to +25 | Medium |
| Repeated failed bookings (5/10 min) | +15 | Medium |
| Repeated failed logins (5/10 min) | +15 | Medium |
| Webhook signature invalid | +40 | High |
| Payment amount/currency mismatch | +40 | High |
| Duplicate idempotency key replay (same payload) | 0 (safe dedupe) | High |
| Conflicting idempotency payload | +20 | High |
| Multiple expired seat holds (>=3/hour) | +15 | Medium |
| New account + rapid high-value bookings | +10 | Weak |
| Shared IP only | +2 | Weak |

### Scoring rules
- Weak signals alone cannot produce Critical.
- Strong cryptographic/payment-integrity signals (invalid signature, amount mismatch) can trigger immediate action for that event.
- Scores decay over time.
- All score changes logged with reason codes.

## 7) Rate-limit policies (initial)

| Endpoint class | Key | Limit | Window | Action |
|---|---|---:|---:|---|
| Public search/availability | IP | 60 req | 1 min | 429, backoff |
| Auth login | IP + account | 10 attempts | 10 min | 429 + cooldown |
| Password reset | IP + account | 5 attempts | 30 min | 429 + generic response |
| Booking create | user + IP | 10 attempts | 10 min | 429/cooldown |
| Seat hold | user + IP | 30 actions | 10 min | 429 + hold cap |
| Payment initiate | user | 10 attempts | 10 min | 429 + review |
| Webhook | provider source + route | 120 req | 1 min | 429; never drop valid signed events silently |
| Admin APIs | user + role | 60 req | 1 min | 429 + audit |

Use Redis-backed distributed counters (serverless-safe). Return `Retry-After`.

## 8) Audit requirements
- Immutable audit events for: auth failures/success anomalies, rate-limit triggers, risk-score changes, booking/hold failures, payment verification outcomes, webhook signature results, admin actions, case decisions.
- Fields: timestamp UTC, actor/user ID (internal), role, IP (masked/truncated as policy allows), user agent hash, route/action, reason codes, correlation/request ID, outcome.
- Never log raw card data, passwords, tokens, secrets, full PII.
- Retain security/audit logs per `docs/observability.md` (proposed 180 days minimum).

## 9) False-positive handling
- Use soft controls first for weak/medium signals.
- Provide clear user messages ("Please try again later", "Additional verification required") without accusing fraud.
- Maintain allowlist/suppression rules for known safe patterns (internal tests, trusted partners) with expiry and approval.
- Monitor false-positive rate by action type.
- Analyst review required before account-level restrictions.

## 10) User appeal and recovery workflow
1. User encounters restriction (cooldown/step-up/blocked action).
2. UI shows neutral message and next steps (wait, verify identity, contact support).
3. User submits appeal via support channel; ticket created with correlation ID.
4. Support/analyst reviews risk timeline, signals, and audit evidence.
5. Decision: uphold, remove restriction, reset step-up, or adjust limits.
6. User notified of outcome; internal decision reason recorded (not exposed as sensitive detection logic).
7. All actions auditable; no permanent ban without manual review and policy approval.

## 11) Privacy and data protection
- No raw card numbers/CVV/PAN storage.
- Payment data limited to provider IDs, masked metadata from provider, status, amount/currency.
- PII minimization: internal IDs in logs; mask contact details.
- Access to investigation tools is RBAC-controlled and audited.
- Data retention and deletion follow approved policy.

## 12) Risks and limitations
- IP/device signals produce false positives (shared networks/devices).
- Serverless IP variability can reduce IP-only signal quality.
- Redis outage affects distributed rate limiting (define fail-open/fail-closed per endpoint class).
- Insufficient telemetry before MVP means thresholds are provisional.
- Provider risk signals vary by payment gateway.
- Overly aggressive controls harm legitimate users during peak booking windows.

*No code implemented. Awaiting approval.*