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
    <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
      <h2 className="font-display text-xl font-semibold text-navy-950">{title}</h2>
      {description && <p className="mt-1 text-sm text-navy-700">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-navy-900">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

export const inputClass =
  "w-full rounded-md border border-[#D6DDE6] px-3 py-2 text-sm text-navy-950";
export const buttonClass =
  "rounded-md bg-coral-500 px-4 py-2 text-sm font-medium text-white hover:bg-coral-600 disabled:opacity-60";
export const secondaryButtonClass =
  "rounded-md border border-[#D6DDE6] px-3 py-2 text-sm text-navy-800 hover:bg-ivory-100 disabled:opacity-60";

export function StateBlock({
  loading,
  error,
  empty,
}: {
  loading: boolean;
  error: string | null;
  empty: boolean;
}) {
  if (loading) return <p className="py-6 text-center text-sm text-navy-700">Loading...</p>;
  if (error)
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        {error}
      </div>
    );
  if (empty) return <p className="py-6 text-center text-sm text-navy-700">No records found.</p>;
  return null;
}

export function SuperAdminGuard({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== "super_admin") {
    return (
      <div className="rounded-2xl border border-[#E7E2DA] bg-white p-6 shadow-sm">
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
          className="mt-5 inline-flex rounded-md bg-navy-950 px-4 py-2 text-sm font-medium text-white hover:bg-navy-900"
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h3 className="font-display text-xl font-semibold text-navy-950">{title}</h3>
        <p className="mt-2 text-sm text-navy-700">{message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className={secondaryButtonClass} onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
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
        <thead className="bg-ivory-100 text-left text-xs uppercase tracking-wide text-navy-700">
          <tr>
            {headers.map((h) => (
              <th key={h} className="px-4 py-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E7E2DA] bg-white">
          {rows.map((row, i) => (
            <tr key={i} className="hover:bg-ivory-50">
              {row.map((cell, j) => (
                <td key={j} className="px-4 py-3 align-top text-navy-900">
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
        Page {page} of {totalPages}
      </span>
      <div className="flex gap-2">
        <button
          className={secondaryButtonClass}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <button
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
