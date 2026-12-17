# Operations Workflows — Design Proposal

## Status
- **Document type:** Workflow design (no implementation)
- **Date:** 2026-12-17
- **Related:** `docs/railway-operations.md`, `docs/operations-api-proposal.md`
- **Approval:** Awaiting approval

## Global workflow rules
- Protect confirmed bookings during all schedule/operations changes.
- Never silently change passenger journeys.
- Every material change creates an audit event and passenger-visible impact state.
- Use idempotent commands and worker-based batch processing for large fan-out.
- Preserve original schedule/booking snapshots.

## Role model alignment (required)
System roles are exactly `passenger`, `admin`, `super_admin`. Operational job titles in workflows are business responsibilities mapped to `admin`/`super_admin` and enforced by backend RBAC (see `docs/permission-matrix.md`).

## 1) Train delay workflow

**Trigger:** Station/operations report or trusted status feed.

1. Ops user selects service occurrence (train + date).
2. System validates permissions and occurrence identity.
3. Ops submits delay event (type, minutes/ETA, reason, source).
4. System writes `DelayEvent` + `OperationalAuditEvent` (transactional where possible).
5. System evaluates thresholds (e.g., 60/120/180 min).
6. If threshold crossed: create `ImpactBatch` and affected-booking identification job.
7. Worker generates `BookingImpact` records and remedy eligibility.
8. Notification workflow sends updates (deduped, localized).
9. Passenger sees original schedule + updated ETA; booking remains valid.

**Failure handling:** invalid occurrence -> reject; feed conflict -> mark source/confidence; notification failure -> retry/dead-letter.

## 2) Train cancellation workflow

**Trigger:** Operations manager decision.

1. Ops proposes cancellation (FULL/SEGMENT, scope, reason).
2. System validates scope and blocks new bookings for affected scope.
3. Authorized approver approves cancellation.
4. System records `CancellationEvent` + audit event.
5. Worker identifies affected confirmed bookings (segment overlap).
6. System creates impact/remedy cases (refund/reschedule options per policy).
7. Notification workflow informs passengers; no silent reassignment.
8. Support/passenger selects remedy; refund/reschedule workflow executes.
9. Reconciliation confirms all impacted bookings resolved or pending with owner.

**Failure handling:** duplicate command -> idempotent; partial batch failure -> resumable; post-boarding cancellation -> station emergency procedure.

## 3) Platform assignment workflow

1. Station operator assigns platform for occurrence+station.
2. System validates station/platform master data.
3. If conflict detected: warn/block per policy; override requires reason.
4. System stores `PlatformAssignment` event (new record, no overwrite) + audit.
5. If published and material: trigger passenger notifications for affected bookings at that station.
6. Public/ticket status shows current platform and change history.

**Failure handling:** unknown platform -> reject; stale update -> reject with latest version; notification failure -> retry.

## 4) Schedule modification workflow

1. Planner drafts new `ScheduleVersion` (never edit historical version).
2. System computes diff (time/station/stop changes).
3. Ops manager approves version for specific occurrence(s).
4. System applies by linking occurrence to new version; original version retained.
5. System creates `ScheduleChangeEvent` + impact records for affected bookings.
6. Notification workflow sends original vs new schedule.
7. Remedy workflow offers accept/reschedule/refund based on policy.
8. Audit trail stores diff, approver, timestamps, reason.

**Failure handling:** wrong occurrence -> compensating event/new version link; active boarding/emergency -> restricted override.

## 5) Route disruption workflow

1. Ops creates disruption (type, segment, time window, reason).
2. System finds overlapping occurrences and affected bookings.
3. Ops reviews dry-run impact counts.
4. Approval publishes disruption.
5. Worker creates occurrence/booking impacts.
6. Notifications sent with passenger options.
7. Disruption updates/closure create new events; history preserved.

**Failure handling:** unknown end time -> estimated status + updates; overlapping disruptions -> merged deterministic impact.

## 6) Coach composition change workflow

1. Yard/ops planner proposes composition change for occurrence.
2. System compares old vs new composition and identifies removed/changed seats.
3. System locks affected inventory in transaction.
4. For confirmed seats: create `SeatImpactCase` records (no silent move).
5. Ops/support proposes remedy: equivalent seat (if available), reschedule, refund.
6. Passenger notified and accepts/selects option where required.
7. Resolution recorded; ticket shows seat history/status.
8. Audit event stored with before/after composition.

**Failure handling:** insufficient replacement seats -> refund/reschedule path; concurrent booking conflict -> transaction retry/fail safe.

## 7) Passenger notification workflow

1. Trigger event emitted (delay/cancel/platform/schedule/disruption/seat impact).
2. Worker resolves affected bookings and preferences/locale.
3. Template selected (`templateKey`, version, locale).
4. Dedupe key checked (`eventId+bookingId+channel+templateVersion`).
5. Provider send attempted; result stored (`sent/failed/retried`).
6. Retries with backoff; dead-letter on permanent failure.
7. Support can view delivery status and resend safely (idempotent).

**Failure handling:** provider outage -> alternate channel; missing locale -> fallback `en` with log.

## 8) Affected booking identification workflow

1. Ops selects event/occurrence and scope.
2. System runs dry-run query (worker for large sets).
3. Preview shows counts by segment/class/status.
4. Ops approves batch creation.
5. System stores `ImpactBatch` + items with deterministic criteria hash.
6. Downstream notification/remedy jobs consume batch.

**Failure handling:** large result -> paged worker batch; mismatch/zero-count anomaly -> block and require review.

## 9) Refund workflow

1. Impact/remedy case marked eligible (policy engine/manual approval).
2. System calculates refund amount (snapshot inputs).
3. Finance/support/authorized role approves if required.
4. System creates `RefundCase` with idempotency key.
5. Worker calls payment provider refund API (sandbox in non-prod).
6. Provider webhook/status update reconciled idempotently.
7. Booking/payment state updated transactionally/auditably.
8. Passenger notified of refund status.

**Failure handling:** provider timeout/unknown -> pending reconciliation; duplicate webhook -> ignored by event ID; partial refund dispute -> ledger/audit evidence.

## 10) Rescheduling workflow

1. Eligible booking identified.
2. System shows allowed alternatives (same route/class rules/policy).
3. Passenger/support selects target occurrence/seat.
4. System reserves new seat atomically; creates `RescheduleCase`.
5. Original booking retained; new booking linked (or same booking re-linked by policy) with history preserved.
6. Fare difference/refund calculated and processed if applicable.
7. Notification and ticket update issued.
8. Audit records capture both old and new journey.

**Failure handling:** no inventory -> waitlist/alternatives/refund; payment difference fails -> rollback/resume safely.

## 11) Operational audit history workflow

1. Any ops mutation request arrives.
2. AuthZ/permission check passes.
3. Mutation and audit record written (same transaction where possible).
4. Audit includes before/after, actor, reason, correlation ID.
5. Read/export endpoints provide filtered immutable view.
6. Corrections use compensating events (no delete/overwrite).

**Failure handling:** audit write failure -> fail mutation or raise SEV incident per policy.

## Workflow state model (simplified)

```text
Occurrence: SCHEDULED -> DELAYED/CANCELLED/DISRUPTED/COMPLETED
BookingImpact: IDENTIFIED -> NOTIFIED -> REMEDY_OFFERED -> RESOLVED/EXPIRED
RefundCase: PENDING_APPROVAL -> APPROVED -> PROCESSING -> SUCCEEDED/FAILED/PENDING_RECONCILIATION
RescheduleCase: OFFERED -> ACCEPTED -> CONFIRMED/FAILED/CANCELLED
Notification: QUEUED -> SENT/FAILED/DEAD_LETTER
``` 

All transitions are auditable and idempotent.