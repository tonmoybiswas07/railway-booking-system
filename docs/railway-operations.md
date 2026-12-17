# Railway Operations Module — Design Proposal

## Status
- **Document type:** Architecture/design proposal (no implementation)
- **Date:** 2026-12-17
- **Author role:** Senior Railway Systems Architect
- **Approval:** Awaiting approval

## 1) Purpose
Define an advanced railway operations module for the Railway Ticket Booking System covering disruptions, schedule/platform/coach changes, passenger impact handling, notifications, refunds/rescheduling, and auditability.

## 2) Existing baseline (verified)
This proposal builds on the approved architecture/docs in this workspace:
- Next.js + Express API (Vercel serverless) + MongoDB Atlas (replica set/transactions) + managed Redis + separate worker platform (`docs/08-system-architecture.md`).
- No application code/PRD implemented in workspace (`docs/PROJECT_STATUS.md`).
- Future roadmap already identifies delay notifications/refunds as post-MVP candidates (`docs/future-roadmap.md`).

### Role model alignment (required)
The system has **exactly 3 roles**: `passenger`, `admin`, `super_admin` (see `docs/authentication.md`, `docs/permission-matrix.md`).  
Any operational job titles mentioned below (e.g., station operator, operations manager, planner, support lead) describe **business responsibilities**, not separate system roles. In implementation they map to `admin` or `super_admin` permissions enforced server-side.

## 3) Core design principles (non-negotiable)
- **Protect confirmed bookings during schedule changes.** Existing confirmed tickets remain valid unless an explicit, auditable operational action is taken with passenger options.
- **Never silently change passenger journeys.** Any material change (time, station, platform after departure context, coach/seat, route, cancellation) requires recorded impact assessment and passenger notification.
- **Refunds and rescheduling are auditable.** Every decision, calculation input, approval, payment provider action, and outcome is immutable in audit logs.
- **Preserve historical schedule information.** Schedules are versioned; never overwrite historical timetable data. Bookings reference the schedule version effective at purchase and any subsequent operational versions.
- **Idempotent operations.** Operational actions, notifications, and refund/reschedule commands must be safe to retry.
- **Separation of duties.** Operations actions require role-based permissions and approval for high-impact actions.

## 4) Module scope

| Feature | Goal |
|---|---|
| Train delay management | Record/publish delays; manage downstream impacts. |
| Train cancellation management | Cancel services safely with passenger options. |
| Platform assignment | Assign/change platforms with controlled passenger updates. |
| Schedule modification | Version timetable changes without breaking bookings. |
| Route disruption management | Handle partial route blocks, diversions, short-turns. |
| Coach composition changes | Manage coach/seat inventory changes with passenger protection. |
| Passenger notification workflows | Deliver auditable, multilingual notifications. |
| Affected booking identification | Deterministically find impacted passengers/bookings. |
| Refund and rescheduling workflows | Controlled, auditable passenger remedies. |
| Operational audit history | Immutable record of who changed what and why. |

## 5) Feature definitions

### 5.1 Train delay management

#### Business rules
- Delay is recorded as an operational event against a specific train schedule occurrence (date + schedule version).
- Delay types: departure delay, arrival delay, en-route hold, estimated/actual.
- A delay update creates a new delay record; previous records retained.
- Passenger-visible ETA updates require operations role; "actual" timestamps require station/ops confirmation.
- If delay exceeds configured thresholds (e.g., 60/120/180 min), system flags affected bookings for notification and remedy eligibility.
- Delay must not auto-cancel bookings.

#### Data model changes
- `TrainServiceOccurrence` (scheduleId, serviceDate, trainId, status, currentScheduleVersionId).
- `DelayEvent` (occurrenceId, type, minutesDelayed, reasonCode, source, estimatedTime, actualTime, createdBy, createdAt).
- `ServiceStatusSnapshot` (occurrenceId, lastKnownStatus, lastPublishedAt).
- Booking link: `booking.serviceOccurrenceId`, `booking.snapshotScheduleVersionId`.

#### API requirements
- `POST /api/ops/occurrences/:id/delays` (create delay event)
- `GET /api/ops/occurrences/:id/delays` (history)
- `GET /api/public/occurrences/:id/status` (passenger-facing status)
- `POST /api/ops/occurrences/:id/delays/:eventId/publish` (publish notification trigger)

#### User permissions
- View: ops viewer, support, admin.
- Create/update/publish: station operator, operations manager, admin.
- Delete: not allowed; use correction event.

#### Passenger impact
- Updated departure/arrival ETA shown on ticket/booking status.
- Notifications for material delays (threshold-based).
- Possible eligibility for reschedule/refund per policy.

#### Failure scenarios
- Conflicting delay reports from stations -> require latest authoritative source + audit trail.
- External feed stale/wrong -> manual override with reason and approval.
- Notification fan-out partial failure -> retry/dead-letter; do not lose event.

### 5.2 Train cancellation management

#### Business rules
- Cancellation applies to a service occurrence (full) or defined segment (partial) — never ambiguous.
- Cancellation requires reason code, effective scope, and authorized approver.
- Confirmed bookings are protected: system marks impacted bookings and offers eligible remedies (refund/reschedule) per policy; no silent auto-reassignment.
- No new bookings accepted for cancelled scope.
- Cancellation cannot erase original schedule; it creates an operational status overlay.

#### Data model changes
- `CancellationEvent` (occurrenceId, scope: FULL|SEGMENT, fromStationId, toStationId, reasonCode, approvedBy, effectiveAt, status).
- `BookingImpact` (bookingId, occurrenceId, impactType=CANCELLATION, severity, remedyOptions, state).
- `RemedyCase` (bookingId, impactId, type, status, createdAt).

#### API requirements
- `POST /api/ops/occurrences/:id/cancellations`
- `POST /api/ops/cancellations/:id/approve`
- `GET /api/ops/cancellations/:id/impacted-bookings`
- `POST /api/ops/cancellations/:id/remedies/initiate`

#### User permissions
- Propose: station operator/operations manager.
- Approve/execute: operations manager/admin.
- View: support/ops viewer/admin.

#### Passenger impact
- Booking marked "affected by cancellation"; journey not silently changed.
- Passenger receives notification with options (refund/reschedule where eligible).

#### Failure scenarios
- Cancellation after partial boarding/near departure -> require station confirmation and restricted window rules.
- Duplicate cancellation command -> idempotent no-op with same result.
- Remedy initiation fails mid-way -> resumable batch with audit.

### 5.3 Platform assignment

#### Business rules
- Platform assignment is per occurrence + station stop.
- Changes create a new assignment event; history retained.
- Platform change before departure is publishable; after departure may be marked informational only.
- Assignment must not conflict with station platform occupancy (if occupancy data available); otherwise warning + override reason.

#### Data model changes
- `PlatformAssignment` (occurrenceId, stationId, platformCode, effectiveFrom, source, assignedBy, status).
- `StationPlatform` (stationId, platformCode, attributes, active).

#### API requirements
- `PUT /api/ops/occurrences/:id/platforms/:stationId`
- `GET /api/ops/occurrences/:id/platforms`
- `GET /api/public/occurrences/:id/platforms`

#### User permissions
- Assign/update: station operator, operations manager.
- View: ops viewer/support/admin/public (published only).

#### Passenger impact
- Ticket/status page shows current platform and "changed from X to Y" indicator.
- Material platform changes trigger notification (configurable).

#### Failure scenarios
- Platform conflict/double assignment -> warn/block based on station config.
- Late platform change -> notify only passengers not yet marked boarded (if boarding data exists).

### 5.4 Schedule modification

#### Business rules
- Never mutate historical published schedule in place for ticketed occurrences.
- Create a new `ScheduleVersion` with diff, effective time, reason, approver.
- Existing bookings retain `originalScheduleVersionId`; impacted bookings get `currentScheduleVersionId` link and impact record.
- Material changes (departure/arrival time > threshold, station change, day change) require passenger notification and remedy eligibility evaluation.
- Minor non-material changes (metadata) may not require passenger remedy but still audited.

#### Data model changes
- `ScheduleVersion` (scheduleId, versionNo, validFrom, stops[], departureTimes[], arrivalTimes[], status, createdBy, approvedBy).
- `ScheduleChangeEvent` (occurrenceId, fromVersionId, toVersionId, changeType, diffSummary, reasonCode).
- `BookingImpact` (impactType=SCHEDULE_CHANGE).

#### API requirements
- `POST /api/ops/schedules/:id/versions` (draft new version)
- `POST /api/ops/schedule-changes/:id/approve`
- `POST /api/ops/schedule-changes/:id/apply-occurrence`
- `GET /api/ops/schedules/:id/versions`

#### User permissions
- Draft: operations planner.
- Approve/apply: operations manager/admin.
- View: ops viewer/support/admin.

#### Passenger impact
- Passenger sees original vs updated times; no silent replacement.
- Options may include accept change, reschedule, or refund depending on policy.

#### Failure scenarios
- Version applied to wrong occurrence date -> compensating version event; no delete.
- Change conflicts with active boarding -> block unless emergency override with admin approval.

### 5.5 Route disruption management

#### Business rules
- Disruption types: block, diversion, short-turn, skipped stop, speed restriction.
- Disruption has geographic/segment scope and time window.
- Affected occurrences are identified by route segment overlap and time.
- Passenger journey changes (skipped stop/diversion) require explicit impact records and remedy options; never silently reroute passenger tickets.

#### Data model changes
- `RouteDisruption` (routeId/segmentIds, type, startAt, endAt, severity, reason, createdBy, approvedBy).
- `OccurrenceDisruption` (occurrenceId, disruptionId, impactSummary).
- `BookingImpact` (impactType=ROUTE_DISRUPTION).

#### API requirements
- `POST /api/ops/disruptions`
- `POST /api/ops/disruptions/:id/affected-occurrences`
- `POST /api/ops/disruptions/:id/notify`
- `GET /api/public/disruptions` (published)

#### User permissions
- Create/approve: operations manager/admin.
- View: ops viewer/support/admin/public (published).

#### Passenger impact
- May include missed stop, longer journey, changed boarding/alighting options.
- System offers alternatives/refund per policy; no automatic ticket rewrite.

#### Failure scenarios
- Unclear disruption end time -> use estimated end + updates; keep passengers informed.
- Overlapping disruptions -> combine impacts deterministically; prioritize highest severity.

### 5.6 Coach composition changes

#### Business rules
- Coach composition changes apply to a service occurrence, not historical master template.
- Removing/changing a coach with confirmed seats creates seat-impact cases.
- System must not auto-move passengers to different seats without recorded reassignment rule and passenger notification/acceptance path.
- If equivalent seat unavailable, offer refund/reschedule options.
- Seat inventory adjustments must be transaction-safe and auditable.

#### Data model changes
- `CoachComposition` (occurrenceId, version, coaches[]).
- `CoachChangeEvent` (occurrenceId, fromVersion, toVersion, reason, approvedBy).
- `SeatAllocation` (bookingId, seatId, state, assignedAt, supersededAt).
- `SeatImpactCase` (bookingId, oldSeatId, proposedSeatId?, status).

#### API requirements
- `POST /api/ops/occurrences/:id/coach-composition`
- `GET /api/ops/occurrences/:id/seat-impacts`
- `POST /api/ops/seat-impacts/:id/propose-remedy`
- `POST /api/ops/seat-impacts/:id/resolve`

#### User permissions
- Propose: yard/operations planner.
- Approve: operations manager/admin.
- Support can view and assist; cannot force reassignment without policy permission.

#### Passenger impact
- Seat may be lost/changed; passenger must be notified and given options.
- Ticket shows original seat and current seat status/history.

#### Failure scenarios
- Replacement coach has fewer accessible seats -> prioritize accessibility needs; manual case handling.
- Concurrent booking and composition change -> transaction/locking prevents oversell.

### 5.7 Passenger notification workflows

#### Business rules
- Notifications triggered by material operational events (delay threshold, cancellation, platform change, schedule change, disruption, seat impact).
- Notification content must include what changed, original vs new info, and available actions.
- Never send silent journey changes; notification log is mandatory.
- Deduplicate by `eventId + bookingId + channel + templateVersion`.
- Respect user locale and contact preferences; fallback channel rules configurable.

#### Data model changes
- `NotificationEvent` (impactId/eventId, bookingId, channel, templateKey, locale, payloadHash, status, providerMessageId).
- `NotificationPreference` (userId, channels, locale, optedOutNonCritical).
- `NotificationTemplate` (key, version, locale, content).

#### API requirements
- `POST /api/ops/notifications/preview`
- `POST /api/ops/notifications/send`
- `GET /api/ops/notifications/:bookingId`
- Internal worker endpoints/jobs for dispatch/retry.

#### User permissions
- Preview/send: operations manager/support lead/admin (per event type).
- View logs: support/ops/admin.
- Template management: admin/content manager.

#### Passenger impact
- Timely, auditable updates via email/SMS/push (channels as implemented).
- Clear action links/instructions (no hidden changes).

#### Failure scenarios
- Provider outage -> retry with backoff, dead-letter, alternate channel.
- Wrong template locale -> fallback to English and log defect.

### 5.8 Affected booking identification

#### Business rules
- Identification must be deterministic and reproducible from occurrence + impact scope.
- Include only bookings overlapping impacted segment/time/window.
- Exclude cancelled/refunded bookings from active remedy actions (but keep in audit).
- Generate an impact batch with counts and checksums before notifications/remedies.

#### Data model changes
- `ImpactBatch` (eventId, criteriaHash, totalCount, createdBy, createdAt).
- `ImpactBatchItem` (batchId, bookingId, passengerId, impactType, eligibility).

#### API requirements
- `POST /api/ops/impacts/identify`
- `GET /api/ops/impacts/batches/:id`
- `GET /api/ops/impacts/batches/:id/items`

#### User permissions
- Run/view: operations/support/admin.
- Export: admin/support lead with audit.

#### Passenger impact
- Ensures all affected passengers are considered; avoids missed/incorrect notifications.

#### Failure scenarios
- Criteria bug causes over/under-selection -> dry-run preview, count thresholds, approval before execute.
- Large batch timeout on serverless -> run in worker batch job.

### 5.9 Refund and rescheduling workflows

#### Business rules
- Refund/reschedule eligibility is policy-driven based on impact type, delay threshold, cancellation scope, and fare rules.
- No automatic refund execution without auditable eligibility decision (auto-eligibility allowed, execution still recorded).
- Refunds/reschedules are idempotent and linked to booking, impact, and payment provider IDs.
- Partial refunds require amount calculation record.
- Rescheduling creates a new booking/schedule link while preserving original booking history; never overwrite original.
- Passenger consent/choice is recorded when required.

#### Data model changes
- `RemedyOption` (impactId, bookingId, type: REFUND|RESCHEDULE|NONE, eligibilityReason, expiresAt).
- `RefundCase` (bookingId, paymentId, amount, currency, reason, status, providerRefundId, idempotencyKey).
- `RescheduleCase` (originalBookingId, newBookingId?, targetOccurrenceId, status, fareDifference).
- `FinancialLedgerEntry` immutable audit entries.

#### API requirements
- `POST /api/ops/refunds`
- `POST /api/ops/reschedules`
- `GET /api/ops/bookings/:id/remedies`
- `POST /api/payments/refunds/webhook` (provider callbacks, idempotent)

#### User permissions
- Propose: support/ops.
- Approve/execute: support lead/finance ops/admin per limits.
- Passenger self-service: only for eligible cases.

#### Passenger impact
- Clear options and status; no hidden rebooking or silent money movement.

#### Failure scenarios
- Provider refund fails/unknown -> pending reconciliation state; no duplicate retry side effects.
- Reschedule target sells out -> offer alternate options/refund.
- Fare difference disputes -> store calculation snapshot.

### 5.10 Operational audit history

#### Business rules
- All operational mutations create immutable audit events.
- Audit records include actor, role, timestamp (UTC), before/after summary, reason, correlation/request IDs.
- No hard delete of operational records; corrections via compensating events.
- Audit log access is read-only except system append.

#### Data model changes
- `OperationalAuditEvent` (entityType, entityId, action, actorId, actorRole, reasonCode, before, after, correlationId, createdAt).
- Optional hash chain/signature for tamper evidence.

#### API requirements
- `GET /api/ops/audit`
- `GET /api/ops/audit/:entityType/:entityId`
- Admin export endpoint (audited).

#### User permissions
- View: ops manager/support lead/admin/compliance.
- Append: system only.
- Export: admin/compliance.

#### Passenger impact
- Indirect: enables trustworthy dispute resolution and support.

#### Failure scenarios
- Audit write failure -> fail the mutation (atomic where possible) or queue compensating audit with alert.
- Excessive log volume -> archive/index strategy.

## 6) Cross-cutting data model notes
- Use MongoDB transactions for multi-document mutations (schedule version + impact batch + audit event where feasible).
- All state machines explicit: occurrences, impacts, remedies, notifications, refunds.
- Store UTC timestamps; render locale-aware in UI.
- Preserve original booking snapshot and schedule version references.

## 7) Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Silent journey changes | Trust/legal harm | No auto passenger mutation; notification + consent/choice records. |
| Overwriting schedule history | Loss of evidence | Versioned schedules + immutable events. |
| Double refunds/duplicate notifications | Financial/support damage | Idempotency keys, unique indexes, dedupe logs. |
| Serverless long batch jobs | Timeouts/incomplete impact processing | Worker-based batch processing. |
| Partial failure across DB/payment/notification | Inconsistent state | State machines, retries, reconciliation, audit events. |
| Unauthorized ops actions | Fraud/operational chaos | RBAC, approvals, separation of duties. |
| Bad disruption data source | Wrong passenger messaging | Source labeling, manual approval, correction events. |
| High fan-out during major disruption | Queue backlog/cost | Rate limiting, batching, prioritized channels. |

## 8) Open decisions (approval required)
1. Remedy policy matrix (delay thresholds, refund eligibility, reschedule fees/fare difference).
2. Which roles exist (station operator, ops manager, support lead, finance ops, admin).
3. Data source for real-time train status/platforms (manual only vs external feed).
4. Passenger self-service scope for reschedule/refund.
5. Notification channels at launch (email/SMS/push).
6. Whether platform changes always notify or threshold-based.
7. Retention period for audit/operational events. 

*End of proposal. No code implemented.*