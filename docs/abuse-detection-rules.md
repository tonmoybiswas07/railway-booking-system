# Abuse Detection Rules — Railway Ticket Booking System

## Status
- **Document type:** Detection rules proposal (no implementation)
- **Date:** 2026-12-17
- **Related:** `docs/fraud-prevention.md`
- **Approval:** Awaiting approval

## 1) Rule design principles
- Rules are explainable and versioned (`ruleId`, `version`).
- Weak signals => score/soft control only. Strong integrity signals => block specific event.
- No automatic permanent ban from weak signals.
- All rule hits generate audit events (redacted).
- Use server-side verification for payments/webhooks.

## 2) Rule catalog

| Rule ID | Abuse case | Signal / condition | Severity | Score | Action | Notes |
|---|---|---|---|---:|---:|---|
| R-001 | API scraping/bot | >60 search requests/IP/min | Medium | +15 | 429 + throttle | Allow burst margin; tune for peak. |
| R-002 | Bot booking | >10 booking attempts/user/10 min | Medium | +20 | Cooldown 10 min | Combine with R-003/R-004. |
| R-003 | Seat probing | >20 seat-map/availability calls/session/min | Medium | +10 | Soft throttle | Weak signal alone. |
| R-004 | Automation pattern | Uniform request intervals + no normal UI sequence (where telemetry exists) | Medium | +15 | Accessible challenge | Needs client telemetry; optional. |
| R-010 | Failed login abuse | >10 failed logins/IP/10 min or >5/account/10 min | High | +20 | Temp lockout/cooldown | Generic error messages. |
| R-011 | Password reset abuse | >5 reset requests/account/30 min | Medium | +10 | 429 + generic response | Prevent enumeration. |
| R-020 | Repeated failed bookings | >5 failed booking creates/user/10 min | Medium | +15 | Cooldown + guidance | Distinguish validation errors. |
| R-021 | Seat-hold abuse | >3 expired holds/user/hour | Medium | +15 | Hold cooldown 30 min | Do not ban. |
| R-022 | Active hold cap | >3 active holds/user (or configured) | Low | +5 | Reject new hold | Inventory protection. |
| R-023 | Duplicate booking retry | Same idempotency key + same payload | Info | 0 | Return original result | Safe dedupe; no penalty. |
| R-024 | Idempotency conflict | Same idempotency key + different payload | High | +20 | 409 + audit | Possible replay/tamper. |
| R-030 | Suspicious account activity | New device + geo anomaly + high-value booking within 15 min of login/reset | Medium | +15 | Step-up verification | Weak/medium combination only. |
| R-031 | Session anomaly | Session/token used from impossible geo velocity | High | +25 | Re-auth + session review | Needs geo telemetry. |
| R-040 | Multiple account linkage | Shared payment token/device fingerprint across >=3 accounts | Medium | +15 | Manual review queue | Shared IP alone insufficient. |
| R-041 | Multi-account velocity | Same device/IP creates >=3 accounts/hour | Medium | +10 | Throttle/signup challenge | Weak signal. |
| R-050 | Unusual booking pattern | >5 confirmed bookings/user/day on unrelated routes | Medium | +15 | Review queue | Tune by market. |
| R-051 | Cancel/refund anomaly | Refund/cancel ratio > 70% over 30 days (min 5 bookings) | Medium | +10 | Manual review | No auto-accusation. |
| R-060 | Payment verification failure | Provider confirms failure/decline repeatedly >3/10 min/user | Medium | +15 | Cooldown + alternate method | No raw card data. |
| R-061 | Invalid webhook signature | Signature verification fails | Critical | +40 | Reject event (401/400), alert | Strong integrity signal. |
| R-062 | Payment amount/currency mismatch | Webhook/provider amount or currency != booking/payment intent | Critical | +40 | Reject processing, SEV alert | Server-side verification only. |
| R-063 | Duplicate webhook event | Same provider event ID received again | Info | 0 | Idempotent ACK | Expected retry behavior. |
| R-064 | Unknown webhook order/state | Event not valid for current state | High | +10 | Park for reconciliation | Do not mutate blindly. |
| R-070 | Admin anomaly | Admin issues refunds/overrides above threshold or outside hours pattern | High | +25 | Require approval + alert | Insider/fraud control. |
| R-071 | Admin bulk export | Large data export by admin/support | Medium | +10 | Audit + approval | Privacy protection. |

## 3) Risk scoring bands and actions

| Score band | Classification | Default action |
|---:|---|---|
| 0-29 | Low | Allow; normal logging |
| 30-59 | Medium | Soft controls: rate limit/CAPTCHA/step-up/cooldown |
| 60-79 | High | Restrict risky action, create review case, notify ops |
| 80-100 | Critical | Block specific event/action, alert security, require manual review |

### Hard-stop events (action-specific, not permanent user ban)
- R-061 invalid webhook signature: reject event.
- R-062 amount/currency mismatch: reject processing + reconcile.
- Confirmed data-integrity violation (double allocation): pause affected flow (ops action).

## 4) Rate-limit policies (enforcement)

```text
search:        60/min/IP
availability:  120/min/IP
login:         10/10min/IP+account
register:      5/10min/IP
passwordReset: 5/30min/IP+account
bookingCreate: 10/10min/user+IP
seatHold:      30/10min/user+IP, max 3 active holds/user
paymentInit:   10/10min/user
webhook:       120/min/source (plus signature verification)
admin:         60/min/user
```

Implementation note (future): Redis-backed counters in serverless environment; fail closed for booking/payment mutation abuse when limits cannot be evaluated safely, fail open for low-risk read endpoints with alerting.

## 5) Audit requirements per rule hit

Every rule hit records:
- `ruleId`, `ruleVersion`, `scoreDelta`, `totalScore`
- `eventType`, `timestampUtc`, `correlationId`, `requestId`
- `actorUserId` (internal) or anonymous session ID
- `ipPrefix`/masked IP, `userAgentHash`
- `actionTaken` (`allow`, `throttle`, `challenge`, `step_up`, `block_event`, `review_case`)
- `outcome`

**Never store:** raw card data, CVV, passwords, tokens, secrets, full unmasked PII.

## 6) False-positive handling

| Scenario | False-positive risk | Handling |
|---|---|---|
| Shared IP (campus/train station/hotel) | High | Do not block on IP alone; combine with account/session signals. |
| Family/shared device | Medium | Use as weak signal only; manual review before account restriction. |
| Legitimate peak booking rush | Medium | Route-specific burst limits; queue/cooldown UX; monitor conversion impact. |
| User retries after timeout | Medium | Idempotency returns safe result; no penalty. |
| Provider webhook retries | None | Dedupe by event ID; expected. |

Controls:
- Soft actions before hard actions for weak signals.
- Analyst review for High/Critical user restrictions.
- Suppression allowlists with owner, expiry, reason.
- Monthly tuning review of rule hit rates and appeal outcomes.

## 7) User appeal and recovery workflow

1. **Trigger:** user hits cooldown/challenge/step-up/restricted action.
2. **User message:** neutral, no fraud accusation.
3. **Self-recovery:** wait for cooldown, complete step-up verification, retry safely.
4. **Appeal:** user contacts support with booking/account reference.
5. **Case review:** analyst checks audit timeline, rule hits, payment/booking evidence.
6. **Decision:** remove restriction / keep restriction / require verification / escalate security.
7. **Communication:** user receives outcome; internal reason codes retained.
8. **Audit:** decision, actor, timestamp, evidence references recorded.

SLA targets (proposed): High-risk booking block review within 4 business hours; standard appeal within 2 business days.

## 8) Admin investigation requirements
- RBAC-limited investigation console (future).
- Views: risk timeline, rule hits, booking attempts, hold history, payment/webhook outcomes, linked accounts (confidence-labeled).
- Actions: add case note, request step-up verification, lift cooldown, escalate, mark false positive.
- Mandatory audit for every admin view/export/action.
- No access to raw secrets or card data.

## 9) Open risks
- Thresholds are provisional without real traffic data.
- Bot detection quality limited without client telemetry.
- Serverless environment limits in-memory state; Redis dependency required for distributed limits.
- Payment provider-specific fraud signals may vary.
- Overblocking during Tatkal-like peaks can harm legitimate users.

*No code implemented. Awaiting approval.*