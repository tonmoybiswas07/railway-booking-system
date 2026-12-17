# Operations API Proposal — Design Proposal

## Status
- **Document type:** API design proposal (no implementation)
- **Date:** 2026-12-17
- **Related:** `docs/railway-operations.md`, `docs/operations-workflows.md`
- **Approval:** Awaiting approval

## 1) Conventions

### Base
- Base path: `/api/ops/*` (internal/operations) and selected `/api/public/*` read endpoints.
- JSON request/response.
- All mutating endpoints require `Idempotency-Key` header.
- All mutating endpoints require authenticated user + RBAC permission.
- All responses include `requestId`; audit events include `correlationId`.

### Versioning and compatibility
- Use explicit API version (`/api/v1/...`) at implementation time.
- Additive changes preferred; breaking changes require new version.

### Safety rules
- No endpoint silently rewrites confirmed passenger journeys.
- Schedule/history records are append/versioned; no destructive overwrite.
- Refund/reschedule actions create auditable cases.

## 2) Common models (conceptual)

```json
{
  "DelayEvent": {"id":"...","occurrenceId":"...","type":"DEPARTURE","minutesDelayed":45,"reasonCode":"SIGNAL","source":"STATION","estimatedTime":"2026-12-18T10:30:00Z"},
  "CancellationEvent": {"id":"...","occurrenceId":"...","scope":"SEGMENT","fromStationId":"...","toStationId":"...","reasonCode":"TRACK_BLOCK","status":"APPROVED"},
  "ScheduleVersion": {"id":"...","scheduleId":"...","versionNo":3,"status":"PUBLISHED","stops":[]},
  "BookingImpact": {"id":"...","bookingId":"...","impactType":"SCHEDULE_CHANGE","severity":"HIGH","state":"NOTIFIED"},
  "RefundCase": {"id":"...","bookingId":"...","amount":1200,"currency":"BDT","status":"PENDING_RECONCILIATION","idempotencyKey":"..."}
}
```

## 3) Endpoint proposals by feature

### 3.1 Train delay management
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| POST | `/api/ops/occurrences/:occurrenceId/delays` | Create delay event | `ops.delay.write` |
| GET | `/api/ops/occurrences/:occurrenceId/delays` | List delay history | `ops.delay.read` |
| POST | `/api/ops/delays/:delayId/publish` | Publish delay and trigger impacts/notifications | `ops.delay.publish` |
| GET | `/api/public/occurrences/:occurrenceId/status` | Public/passenger status view | public (rate-limited) |

**Request (create delay):**
```json
{ "type":"DEPARTURE", "minutesDelayed":35, "reasonCode":"WEATHER", "estimatedTime":"2026-12-18T09:45:00Z", "source":"STATION", "notes":"Heavy rain" }
```
**Errors:** 400 validation, 401/403 authz, 404 occurrence, 409 stale update.

### 3.2 Train cancellation management
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| POST | `/api/ops/occurrences/:occurrenceId/cancellations` | Propose cancellation | `ops.cancellation.write` |
| POST | `/api/ops/cancellations/:id/approve` | Approve and activate cancellation | `ops.cancellation.approve` |
| GET | `/api/ops/cancellations/:id` | Get cancellation details | `ops.cancellation.read` |
| POST | `/api/ops/cancellations/:id/impacts/identify` | Start affected-booking identification | `ops.impact.run` |

**Request (propose):**
```json
{ "scope":"SEGMENT", "fromStationId":"STN_A", "toStationId":"STN_C", "reasonCode":"TRACK_BLOCK", "effectiveAt":"2026-12-18T08:00:00Z" }
```
**Errors:** 409 overlapping active cancellation, 422 invalid segment.

### 3.3 Platform assignment
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| PUT | `/api/ops/occurrences/:occurrenceId/platforms/:stationId` | Assign/change platform | `ops.platform.write` |
| GET | `/api/ops/occurrences/:occurrenceId/platforms` | List platform history | `ops.platform.read` |
| GET | `/api/public/occurrences/:occurrenceId/platforms` | Published platform view | public (rate-limited) |

**Request:** `{ "platformCode":"3", "effectiveFrom":"2026-12-18T08:10:00Z", "reasonCode":"OPERATIONAL" }`

### 3.4 Schedule modification
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| POST | `/api/ops/schedules/:scheduleId/versions` | Create draft schedule version | `ops.schedule.write` |
| POST | `/api/ops/schedule-versions/:id/approve` | Approve draft version | `ops.schedule.approve` |
| POST | `/api/ops/occurrences/:occurrenceId/apply-schedule-version` | Apply version to occurrence | `ops.schedule.apply` |
| GET | `/api/ops/schedules/:scheduleId/versions` | Version history | `ops.schedule.read` |

**Request (apply):** `{ "scheduleVersionId":"...", "reasonCode":"TIMETABLE_UPDATE", "notifyPassengers":true }`
**Rule:** original schedule version reference remains on booking history.

### 3.5 Route disruption management
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| POST | `/api/ops/disruptions` | Create disruption | `ops.disruption.write` |
| POST | `/api/ops/disruptions/:id/approve` | Approve/publish disruption | `ops.disruption.approve` |
| POST | `/api/ops/disruptions/:id/impacts/identify` | Identify affected occurrences/bookings | `ops.impact.run` |
| GET | `/api/ops/disruptions/:id` | Disruption details | `ops.disruption.read` |
| GET | `/api/public/disruptions` | Public disruption feed | public (rate-limited) |

### 3.6 Coach composition changes
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| POST | `/api/ops/occurrences/:occurrenceId/coach-composition` | Propose/apply composition version | `ops.coach.write` |
| GET | `/api/ops/occurrences/:occurrenceId/coach-composition` | Current + history | `ops.coach.read` |
| GET | `/api/ops/occurrences/:occurrenceId/seat-impacts` | List impacted seat cases | `ops.seat_impact.read` |
| POST | `/api/ops/seat-impacts/:id/resolve` | Resolve seat impact case | `ops.seat_impact.resolve` |

**Rule:** no silent seat reassignment; resolution requires auditable remedy action.

### 3.7 Passenger notification workflows
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| POST | `/api/ops/notifications/preview` | Preview recipients/content | `ops.notification.read` |
| POST | `/api/ops/notifications/send` | Queue notifications for impact batch | `ops.notification.send` |
| GET | `/api/ops/notifications` | Query notification logs | `ops.notification.read` |
| POST | `/api/ops/notifications/:id/retry` | Retry failed notification (idempotent) | `ops.notification.send` |

**Request (send):** `{ "impactBatchId":"...", "channels":["EMAIL","SMS"], "templateKey":"delay_update_v1" }`

### 3.8 Affected booking identification
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| POST | `/api/ops/impacts/identify` | Dry-run or create impact batch | `ops.impact.run` |
| GET | `/api/ops/impacts/batches/:id` | Batch summary | `ops.impact.read` |
| GET | `/api/ops/impacts/batches/:id/items` | Impacted bookings (paged) | `ops.impact.read` |

**Request:** `{ "occurrenceId":"...", "impactType":"CANCELLATION", "scope":{...}, "dryRun":true }`

### 3.9 Refund and rescheduling workflows
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| POST | `/api/ops/refunds` | Create/approve/execute refund case | `ops.refund.write` |
| GET | `/api/ops/refunds/:id` | Refund case status | `ops.refund.read` |
| POST | `/api/ops/reschedules` | Create reschedule case | `ops.reschedule.write` |
| POST | `/api/ops/reschedules/:id/confirm` | Confirm reschedule after seat/payment checks | `ops.reschedule.write` |
| GET | `/api/ops/bookings/:bookingId/remedies` | List remedy options/cases | `ops.remedy.read` |
| POST | `/api/payments/refunds/webhook` | Provider refund webhook (idempotent) | provider signature (no user session) |

**Refund request:** `{ "bookingId":"...", "impactId":"...", "amount":1200, "currency":"BDT", "reasonCode":"TRAIN_CANCELLED", "idempotencyKey":"..." }`

### 3.10 Operational audit history
| Method | Endpoint | Purpose | Permission |
|---|---|---|---|
| GET | `/api/ops/audit-events` | Query audit events | `ops.audit.read` |
| GET | `/api/ops/audit-events/:entityType/:entityId` | Entity timeline | `ops.audit.read` |
| POST | `/api/ops/audit-events/export` | Create audited export job | `ops.audit.export` |

**Audit event shape:**
```json
{ "id":"...", "entityType":"BookingImpact", "entityId":"...", "action":"STATE_CHANGE", "actorId":"...", "actorRole":"ops_manager", "reasonCode":"CANCELLATION", "before":{}, "after":{}, "correlationId":"...", "createdAt":"..." }
```

## 4) Permission matrix (aligned to 3-role system)

> **System roles are exactly:** `passenger`, `admin`, `super_admin` (see `docs/permission-matrix.md`).  
> Earlier draft roles (station operator/ops manager/support lead/finance ops/compliance) are **not system roles**. They map to operational responsibilities within `admin` and `super_admin`.

| System role | Operations permissions (proposal) |
|---|---|
| `passenger` | Public status endpoints only; self-service remedy endpoints limited to own eligible bookings (authenticated + ownership check). |
| `admin` | Operational management within approved scope: delays, platform assignment, schedule/route/coach ops records, affected-booking identification, notifications, booking/payment/refund record handling, and support actions. No admin-account/role management, no system settings, no system-wide reports. |
| `super_admin` | All admin operations permissions plus system settings, admin account/role management, system-wide reports, and full audit/export access. |

**Enforcement:** backend RBAC only; frontend checks are UX only. Privileged operations actions require audit logs. Admin cannot escalate to `super_admin`.

## 5) Non-functional API requirements
- **Idempotency:** required for all POST/PUT/PATCH ops mutations and webhooks.
- **Rate limiting:** public endpoints and notification triggers.
- **Validation:** strict schema validation; reject unknown fields for ops mutations.
- **Pagination/filtering:** all list endpoints.
- **Auditability:** mutation APIs emit audit events.
- **Serverless safety:** long-running identify/notify/remedy batches enqueue worker jobs and return 202 + job/batch ID.
- **Observability:** requestId/correlationId, structured logs, metrics per endpoint.

## 6) Failure handling (API-level)
- 400 invalid payload/scope
- 401 unauthenticated
- 403 unauthorized
- 404 entity not found
- 409 state conflict/idempotency conflict/stale version
- 422 business rule violation (e.g., ineligible refund)
- 429 rate limited
- 500 unexpected (redacted; logged with correlation ID)

## 7) Risks
- Missing idempotency/unique indexes can cause duplicate remedies/notifications.
- Over-broad ops permissions create fraud/abuse risk.
- Synchronous batch endpoints may timeout on Vercel serverless.
- Public status endpoints can leak sensitive operational details if not filtered.
- Without policy engine clarity, refund/reschedule behavior will be inconsistent.

*End of API proposal. No code implemented.*