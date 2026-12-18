"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import {
  Card,
  Field,
  Pager,
  SuperAdminGuard,
  Table,
  UserRoleBadge,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";
import { EmptyState, LoadingState, Notice, PageHeading } from "@/components/passenger-ui";
import { formatDateTime, type PaginationMeta } from "@/lib/passenger";
import {
  AUDIT_ACTIONS,
  AUDIT_ACTION_LABELS,
  auditActionLabel,
  entityTypeLabel,
  formatAuditValue,
  shortId,
  type AuditLogEntry,
} from "@/lib/admin";

const ACTOR_ROLE_FILTERS = [
  { value: "", label: "All actor roles" },
  { value: "super_admin", label: "Super admin" },
  { value: "admin", label: "Admin" },
  { value: "passenger", label: "Passenger" },
  { value: "system", label: "System" },
];

const ENTITY_FILTERS = [
  { value: "", label: "All entity types" },
  { value: "user", label: "User account" },
  { value: "booking", label: "Booking" },
  { value: "refund", label: "Refund" },
  { value: "system_setting", label: "System setting" },
];

export default function AdminAuditLogsPage() {
  return (
    <SuperAdminGuard>
      <AdminAuditLogsContent />
    </SuperAdminGuard>
  );
}

function AdminAuditLogsContent() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("");
  const [actorRole, setActorRole] = useState("");
  const [entityType, setEntityType] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (action) params.set("action", action);
      if (actorRole) params.set("actorRole", actorRole);
      if (entityType) params.set("entityType", entityType);
      const res = await apiFetch<{ data: AuditLogEntry[]; meta: PaginationMeta }>(
        `/admin/audit-logs?${params.toString()}`,
      );
      setLogs(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load audit logs");
    } finally {
      setLoading(false);
    }
  }, [page, action, actorRole, entityType]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = Boolean(action || actorRole || entityType);

  function clearFilters() {
    setAction("");
    setActorRole("");
    setEntityType("");
    setExpandedId(null);
    setPage(1);
  }

  const expandedLog = logs.find((log) => log.id === expandedId) ?? null;

  const rows = logs.map((log) => [
    <span key="time" className="whitespace-nowrap text-xs text-navy-700">
      {formatDateTime(log.createdAt)}
    </span>,
    <div key="actor" className="space-y-1">
      <UserRoleBadge role={log.actorRole} />
      <p className="text-[11px] text-navy-700">
        {log.actorUserId ? shortId(log.actorUserId) : "No actor ID"}
      </p>
    </div>,
    <div key="action" className="min-w-[170px]">
      <p className="font-medium text-navy-950">{auditActionLabel(log.action)}</p>
      <p className="mt-0.5 text-[11px] text-navy-700">{log.action}</p>
    </div>,
    <div key="entity" className="min-w-[130px] text-xs">
      <p className="font-medium text-navy-950">{entityTypeLabel(log.entityType)}</p>
      <p className="mt-0.5 text-navy-700">{shortId(log.entityId)}</p>
    </div>,
    <span key="request" className="text-xs text-navy-700">
      {log.requestId || "—"}
    </span>,
    <button
      key="details"
      type="button"
      className="rounded-md border border-[#D6DDE6] px-2.5 py-1.5 text-xs text-navy-800 hover:bg-ivory-100"
      onClick={() => setExpandedId(expandedId === log.id ? null : log.id)}
    >
      {expandedId === log.id ? "Hide details" : "View details"}
    </button>,
  ]);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Super admin"
        title="Audit logs"
        description="Inspect privileged account, booking, refund and system setting actions. Entries are append-only, and sensitive keys are redacted before storage."
      />

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Action">
            <select
              className={inputClass}
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setExpandedId(null);
                setPage(1);
              }}
            >
              <option value="">All actions</option>
              {AUDIT_ACTIONS.map((item) => (
                <option key={item} value={item}>
                  {AUDIT_ACTION_LABELS[item] ?? item}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Actor role">
            <select
              className={inputClass}
              value={actorRole}
              onChange={(e) => {
                setActorRole(e.target.value);
                setExpandedId(null);
                setPage(1);
              }}
            >
              {ACTOR_ROLE_FILTERS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Entity type">
            <select
              className={inputClass}
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                setExpandedId(null);
                setPage(1);
              }}
            >
              {ENTITY_FILTERS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => void load()}
            disabled={loading}
          >
            Refresh
          </button>
          {hasFilters && (
            <button type="button" className={secondaryButtonClass} onClick={clearFilters}>
              Clear filters
            </button>
          )}
          <span className="text-sm text-navy-700 sm:ml-auto">
            {loading ? "Loading..." : `${meta.total} audit entr${meta.total === 1 ? "y" : "ies"}`}
          </span>
        </div>
      </section>

      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      )}

      {loading ? (
        <LoadingState label="Loading audit logs..." />
      ) : error ? null : logs.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No audit entries match these filters" : "No audit entries yet"}
          description={
            hasFilters
              ? "Try a different action, actor role or entity type."
              : "Privileged actions will appear here as admins and super admins work."
          }
        />
      ) : (
        <>
          <Table
            headers={["Time", "Actor", "Action", "Entity", "Request ID", "Details"]}
            rows={rows}
          />
          <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}

      {expandedLog && (
        <Card
          title="Audit entry details"
          description={`${auditActionLabel(expandedLog.action)} · ${formatDateTime(expandedLog.createdAt)}`}
        >
          <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-navy-700">Action</p>
              <p className="mt-1 break-all font-medium text-navy-950">{expandedLog.action}</p>
            </div>
            <div>
              <p className="text-navy-700">Actor</p>
              <p className="mt-1 break-all font-medium text-navy-950">
                <UserRoleBadge role={expandedLog.actorRole} />{" "}
                {expandedLog.actorUserId || "No actor ID"}
              </p>
            </div>
            <div>
              <p className="text-navy-700">Entity</p>
              <p className="mt-1 break-all font-medium text-navy-950">
                {entityTypeLabel(expandedLog.entityType)} · {expandedLog.entityId}
              </p>
            </div>
            <div>
              <p className="text-navy-700">Request ID</p>
              <p className="mt-1 break-all font-medium text-navy-950">
                {expandedLog.requestId || "—"}
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">Before</p>
              <pre className="mt-2 max-h-72 overflow-auto rounded-xl border border-[#E7E2DA] bg-ivory-50 p-3 text-xs text-navy-950">
                {formatAuditValue(expandedLog.before)}
              </pre>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">After</p>
              <pre className="mt-2 max-h-72 overflow-auto rounded-xl border border-[#E7E2DA] bg-ivory-50 p-3 text-xs text-navy-950">
                {formatAuditValue(expandedLog.after)}
              </pre>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">Metadata</p>
              <pre className="mt-2 max-h-72 overflow-auto rounded-xl border border-[#E7E2DA] bg-ivory-50 p-3 text-xs text-navy-950">
                {formatAuditValue(expandedLog.metadata)}
              </pre>
            </div>
          </div>
          <div className="mt-4">
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => setExpandedId(null)}
            >
              Hide details
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}
