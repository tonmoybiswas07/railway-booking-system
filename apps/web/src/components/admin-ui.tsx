"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { Badge } from "./passenger-ui";
import { roleLabel, roleTone, userStatusLabel, userStatusTone } from "@/lib/admin";

export function Card({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-card sm:p-6">
      <h2 className="font-display text-xl font-semibold text-navy-950">{title}</h2>
      {description && <p className="mt-1 text-sm text-navy-700">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">{label}</span>
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

export const inputClass =
  "w-full rounded-lg border border-[#D6DDE6] bg-white px-3.5 py-2.5 text-sm text-navy-950 placeholder:text-navy-500/70 transition focus:border-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-950/10 disabled:bg-ivory-100";
export const buttonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-coral-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-coral-600 focus:outline-none focus:ring-2 focus:ring-coral-500/30 disabled:cursor-not-allowed disabled:opacity-60";
export const secondaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-[#D6DDE6] bg-white px-3.5 py-2 text-sm font-medium text-navy-800 transition hover:bg-ivory-100 focus:outline-none focus:ring-2 focus:ring-navy-950/10 disabled:cursor-not-allowed disabled:opacity-60";

export function StateBlock({
  loading,
  error,
  empty,
}: {
  loading: boolean;
  error: string | null;
  empty: boolean;
}) {
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2.5 py-8 text-sm text-navy-700">
        <span
          aria-hidden="true"
          className="h-4 w-4 animate-spin rounded-full border-2 border-navy-700/20 border-t-coral-500"
        />
        Loading...
      </div>
    );
  }
  if (error) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
        {error}
      </div>
    );
  }
  if (empty) return <p className="py-8 text-center text-sm text-navy-700">No records found.</p>;
  return null;
}

export function SuperAdminGuard({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== "super_admin") {
    return (
      <div className="rounded-2xl border border-[#E7E2DA] bg-white p-6 shadow-card sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-coral-600">Restricted</p>
        <h2 className="mt-2 font-display text-2xl font-semibold text-navy-950">
          Super admin access required
        </h2>
        <p className="mt-2 max-w-xl text-sm text-navy-700">
          Admin accounts, audit logs and system settings are available only to super admins.
          The API also rejects these requests with a 403 response.
        </p>
        <Link
          href="/admin"
          className="mt-5 inline-flex rounded-lg bg-navy-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-900"
        >
          Back to dashboard
        </Link>
      </div>
    );
  }
  return <>{children}</>;
}

export function UserStatusBadge({ status }: { status: string }) {
  return <Badge tone={userStatusTone(status)}>{userStatusLabel(status)}</Badge>;
}

export function UserRoleBadge({ role }: { role: string }) {
  return <Badge tone={roleTone(role)}>{roleLabel(role)}</Badge>;
}

export function ConfirmDialog({
  open,
  title,
  message,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#E7E2DA] bg-white p-6 shadow-elevated">
        <h3 className="font-display text-xl font-semibold text-navy-950">{title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-navy-700">{message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={secondaryButtonClass} onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Working..." : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Table({ headers, rows }: { headers: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[#E7E2DA]">
      <table className="min-w-full divide-y divide-[#E7E2DA] text-sm">
        <thead className="bg-ivory-100/90 text-left text-xs uppercase tracking-wider text-navy-700">
          <tr>
            {headers.map((h) => (
              <th key={h} className="px-4 py-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#EFEAE3] bg-white">
          {rows.map((row, i) => (
            <tr key={i} className="transition hover:bg-ivory-50/70">
              {row.map((cell, j) => (
                <td key={j} className="px-4 py-3.5 align-top text-navy-900">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({
  page,
  totalPages,
  onPage,
}: {
  page: number;
  totalPages: number;
  onPage: (p: number) => void;
}) {
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-navy-700">
      <span>
        Page <strong className="text-navy-950">{page}</strong> of{" "}
        <strong className="text-navy-950">{totalPages}</strong>
      </span>
      <div className="flex gap-2">
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
