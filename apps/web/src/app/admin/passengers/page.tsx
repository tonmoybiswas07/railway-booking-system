"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import {
  Field,
  Pager,
  Table,
  UserRoleBadge,
  UserStatusBadge,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";
import { EmptyState, LoadingState, Notice, PageHeading } from "@/components/passenger-ui";
import { formatDateTime, type PaginationMeta } from "@/lib/passenger";
import type { AdminPassenger, AdminUserListResponse } from "@/lib/admin";

const STATUS_FILTERS = [
  { value: "", label: "All account statuses" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "locked", label: "Locked" },
];

export default function AdminPassengersPage() {
  const [passengers, setPassengers] = useState<AdminPassenger[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      const res = await apiFetch<AdminUserListResponse>(
        `/admin/passengers?${params.toString()}`,
      );
      setPassengers(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load passengers");
    } finally {
      setLoading(false);
    }
  }, [page, q, status]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = Boolean(q.trim() || status);

  function clearFilters() {
    setQ("");
    setStatus("");
    setPage(1);
  }

  const rows = passengers.map((passenger) => [
    <div key="passenger" className="min-w-[190px]">
      <p className="font-semibold text-navy-950">{passenger.name}</p>
      <p className="mt-1 text-xs text-navy-700">{passenger.email}</p>
    </div>,
    <span key="phone" className="text-xs text-navy-700">
      {passenger.phone || "—"}
    </span>,
    <div key="badges" className="flex flex-wrap gap-1.5">
      <UserStatusBadge status={passenger.status} />
      <UserRoleBadge role={passenger.role} />
    </div>,
    <span key="last-login" className="whitespace-nowrap text-xs text-navy-700">
      {formatDateTime(passenger.lastLoginAt)}
    </span>,
    <span key="created" className="whitespace-nowrap text-xs text-navy-700">
      {formatDateTime(passenger.createdAt)}
    </span>,
    <Link
      key="action"
      href={`/admin/passengers/${passenger.id}`}
      className="inline-flex rounded-md bg-navy-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-900"
    >
      Manage
    </Link>,
  ]);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Passengers"
        title="Passenger support"
        description="Search passenger accounts, inspect recent booking history and perform approved account support actions. Sensitive credentials are never shown and every update is audited."
      />

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Search passengers">
            <input
              className={inputClass}
              placeholder="Name, email or phone"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </Field>
          <Field label="Account status">
            <select
              className={inputClass}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              {STATUS_FILTERS.map((opt) => (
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
            {loading ? "Loading..." : `${meta.total} passenger${meta.total === 1 ? "" : "s"}`}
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
        <LoadingState label="Loading passengers..." />
      ) : error ? null : passengers.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No passengers match these filters" : "No passengers yet"}
          description={
            hasFilters
              ? "Try a different search term or account status."
              : "Registered passenger accounts will appear here."
          }
        />
      ) : (
        <>
          <Table
            headers={["Passenger", "Phone", "Status & role", "Last login", "Created", "Action"]}
            rows={rows}
          />
          <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}
    </div>
  );
}
