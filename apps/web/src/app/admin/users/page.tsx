"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import {
  Card,
  ConfirmDialog,
  Field,
  Pager,
  SuperAdminGuard,
  Table,
  UserRoleBadge,
  UserStatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";
import { EmptyState, LoadingState, Notice, PageHeading } from "@/components/passenger-ui";
import { formatDateTime, type PaginationMeta } from "@/lib/passenger";
import { shortId, type AdminPassenger, type AdminUserListResponse } from "@/lib/admin";

const ROLE_FILTERS = [
  { value: "", label: "All roles" },
  { value: "admin", label: "Admin" },
  { value: "super_admin", label: "Super admin" },
  { value: "passenger", label: "Passenger" },
];

const STATUS_FILTERS = [
  { value: "", label: "All account statuses" },
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "locked", label: "Locked" },
];

type PendingConfirm =
  | { type: "status"; user: AdminPassenger; nextStatus: "active" | "inactive" }
  | { type: "role"; user: AdminPassenger; nextRole: "admin" | "passenger" };

export default function AdminUsersPage() {
  return (
    <SuperAdminGuard>
      <AdminUsersContent />
    </SuperAdminGuard>
  );
}

function AdminUsersContent() {
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState<AdminPassenger[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [createName, setCreateName] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createPhone, setCreatePhone] = useState("");
  const [createPassword, setCreatePassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [editUser, setEditUser] = useState<AdminPassenger | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (q.trim()) params.set("q", q.trim());
      if (roleFilter) params.set("role", roleFilter);
      if (statusFilter) params.set("status", statusFilter);
      const res = await apiFetch<AdminUserListResponse>(`/admin/users?${params.toString()}`);
      setUsers(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load accounts");
    } finally {
      setLoading(false);
    }
  }, [page, q, roleFilter, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = Boolean(q.trim() || roleFilter || statusFilter);

  function clearFilters() {
    setQ("");
    setRoleFilter("");
    setStatusFilter("");
    setPage(1);
  }

  async function createAdmin(event: React.FormEvent) {
    event.preventDefault();
    setCreateError(null);
    setNotice(null);
    setActionError(null);

    const name = createName.trim();
    const email = createEmail.trim();
    const phone = createPhone.trim();
    if (name.length < 2) {
      setCreateError("Name must be at least 2 characters.");
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setCreateError("Enter a valid email address.");
      return;
    }
    if (phone && phone.length < 5) {
      setCreateError("Phone must be at least 5 characters or left blank.");
      return;
    }
    if (createPassword.length < 8) {
      setCreateError("Password must be at least 8 characters.");
      return;
    }

    setCreating(true);
    try {
      await apiFetch<{ data: { user: AdminPassenger } }>("/admin/users/admins", {
        method: "POST",
        body: JSON.stringify({
          name,
          email,
          password: createPassword,
          ...(phone ? { phone } : {}),
        }),
      });
      setCreateName("");
      setCreateEmail("");
      setCreatePhone("");
      setCreatePassword("");
      setNotice(
        "Admin account created with the admin role. The creation was recorded in the audit log; share credentials securely.",
      );
      await load();
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : "Failed to create admin account");
    } finally {
      setCreating(false);
    }
  }

  function openEdit(user: AdminPassenger) {
    setEditUser(user);
    setEditName(user.name);
    setEditPhone(user.phone ?? "");
    setEditError(null);
    setNotice(null);
    setActionError(null);
  }

  async function saveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editUser) return;
    setEditError(null);
    const name = editName.trim();
    const phone = editPhone.trim();
    if (name.length < 2) {
      setEditError("Name must be at least 2 characters.");
      return;
    }
    if (phone.length < 5) {
      setEditError("Phone must be at least 5 characters.");
      return;
    }
    const body: { name?: string; phone?: string } = {};
    if (name !== editUser.name) body.name = name;
    if (phone !== (editUser.phone ?? "")) body.phone = phone;
    if (Object.keys(body).length === 0) {
      setEditError("No changes to save.");
      return;
    }

    setSavingEdit(true);
    try {
      await apiFetch<{ data: { user: AdminPassenger } }>(`/admin/users/${editUser.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setEditUser(null);
      setNotice(`Account details updated for ${editUser.name}. The change was recorded in the audit log.`);
      await load();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : "Failed to update account");
    } finally {
      setSavingEdit(false);
    }
  }

  async function executeConfirm() {
    if (!pendingConfirm) return;
    const pending = pendingConfirm;
    setActionError(null);
    setNotice(null);
    try {
      if (pending.type === "status") {
        await apiFetch<{ data: { user: AdminPassenger } }>(`/admin/users/${pending.user.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: pending.nextStatus }),
        });
        setNotice(
          `${pending.user.name} is now ${pending.nextStatus}. Sessions were revoked where needed and the change was audited.`,
        );
      } else {
        await apiFetch<{ data: { user: AdminPassenger } }>(
          `/admin/users/${pending.user.id}/role`,
          {
            method: "PATCH",
            body: JSON.stringify({ role: pending.nextRole }),
          },
        );
        setNotice(
          pending.nextRole === "admin"
            ? `${pending.user.name} was promoted to admin. Existing sessions were revoked and the change was audited.`
            : `${pending.user.name} is now a passenger. Admin permissions were revoked, sessions were cleared and the change was audited.`,
        );
      }
      setPendingConfirm(null);
      await load();
    } catch (e) {
      setPendingConfirm(null);
      setActionError(e instanceof Error ? e.message : "Action failed");
    }
  }

  function confirmMessage(pending: PendingConfirm): string {
    if (pending.type === "status") {
      return pending.nextStatus === "active"
        ? `Reactivate ${pending.user.name}'s account? They will be able to sign in again. The action is audited.`
        : `Deactivate ${pending.user.name}'s account? Active sessions are revoked immediately. Existing bookings and payment history are preserved. The action is audited.`;
    }
    return pending.nextRole === "admin"
      ? `Assign the admin role to ${pending.user.name}? They will gain operational console access (bookings, payments, refunds, passenger support). Existing sessions are revoked and the change is audited.`
      : `Revoke admin access from ${pending.user.name} and set their role to passenger? Existing sessions are revoked and the change is audited.`;
  }

  function roleActionLabel(user: AdminPassenger): string {
    return user.role === "admin" ? "Revoke admin" : "Make admin";
  }

  function statusActionLabel(user: AdminPassenger): string {
    return user.status === "active" ? "Deactivate" : "Activate";
  }

  const rows = users.map((user) => {
    const isSelf = currentUser?.id === user.id;
    const isSuper = user.role === "super_admin";
    const protectedAccount = isSelf || isSuper;
    return [
      <div key="account" className="min-w-[180px]">
        <p className="font-semibold text-navy-950">{user.name}</p>
        <p className="mt-1 text-xs text-navy-700">{user.email}</p>
        {isSelf && <p className="mt-1 text-[11px] font-semibold text-coral-600">Current account</p>}
      </div>,
      <span key="phone" className="text-xs text-navy-700">
        {user.phone || "—"}
      </span>,
      <div key="role" className="space-y-1">
        <UserRoleBadge role={user.role} />
        <p className="text-[11px] text-navy-700">{shortId(user.id)}</p>
      </div>,
      <UserStatusBadge key="status" status={user.status} />,
      <span key="last-login" className="whitespace-nowrap text-xs text-navy-700">
        {formatDateTime(user.lastLoginAt)}
      </span>,
      <span key="created" className="whitespace-nowrap text-xs text-navy-700">
        {formatDateTime(user.createdAt)}
      </span>,
      <div key="actions" className="flex min-w-[210px] flex-wrap gap-2">
        <button
          type="button"
          className="rounded-md border border-[#D6DDE6] px-2.5 py-1.5 text-xs text-navy-800 hover:bg-ivory-100 disabled:opacity-50"
          onClick={() => openEdit(user)}
        >
          Edit
        </button>
        {isSuper ? (
          <span className="self-center text-[11px] text-navy-700">Protected role &amp; status</span>
        ) : (
          <>
            <button
              type="button"
              className="rounded-md border border-[#D6DDE6] px-2.5 py-1.5 text-xs text-navy-800 hover:bg-ivory-100 disabled:opacity-50"
              disabled={isSelf}
              title={isSelf ? "You cannot change your own role" : undefined}
              onClick={() =>
                setPendingConfirm({
                  type: "role",
                  user,
                  nextRole: user.role === "admin" ? "passenger" : "admin",
                })
              }
            >
              {roleActionLabel(user)}
            </button>
            <button
              type="button"
              className={`${
                user.status === "active"
                  ? "border-red-300 text-red-700 hover:bg-red-50"
                  : "border-[#D6DDE6] text-navy-800 hover:bg-ivory-100"
              } rounded-md border px-2.5 py-1.5 text-xs disabled:opacity-50`}
              disabled={isSelf || protectedAccount}
              title={isSelf ? "You cannot change your own status" : undefined}
              onClick={() =>
                setPendingConfirm({
                  type: "status",
                  user,
                  nextStatus: user.status === "active" ? "inactive" : "active",
                })
              }
            >
              {statusActionLabel(user)}
            </button>
          </>
        )}
      </div>,
    ];
  });

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Super admin"
        title="Admin accounts & permissions"
        description="Create admin accounts, promote or revoke admin access, and activate or deactivate accounts. Only super admins can manage roles; super_admin accounts are protected from role and status changes here, and the last active super_admin cannot be demoted or deactivated."
      />

      {notice && <Notice tone="success">{notice}</Notice>}
      {actionError && <Notice tone="error">{actionError}</Notice>}

      <Card
        title="Create admin account"
        description="New accounts are always created with the admin role and active status. Super admin privileges cannot be assigned from this screen."
      >
        {createError && (
          <div className="mb-4">
            <Notice tone="error">{createError}</Notice>
          </div>
        )}
        <form onSubmit={createAdmin} className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <input
              className={inputClass}
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder="e.g. Operations Admin"
              disabled={creating}
            />
          </Field>
          <Field label="Email">
            <input
              className={inputClass}
              type="email"
              value={createEmail}
              onChange={(e) => setCreateEmail(e.target.value)}
              placeholder="admin@example.com"
              disabled={creating}
            />
          </Field>
          <Field label="Phone (optional)">
            <input
              className={inputClass}
              value={createPhone}
              onChange={(e) => setCreatePhone(e.target.value)}
              placeholder="01XXXXXXXXX"
              disabled={creating}
            />
          </Field>
          <Field label="Initial password (min 8 characters)">
            <input
              className={inputClass}
              type="password"
              autoComplete="new-password"
              value={createPassword}
              onChange={(e) => setCreatePassword(e.target.value)}
              disabled={creating}
            />
          </Field>
          <div className="sm:col-span-2">
            <button type="submit" className={buttonClass} disabled={creating}>
              {creating ? "Creating..." : "Create admin account"}
            </button>
          </div>
        </form>
      </Card>

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Search accounts">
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
          <Field label="Role">
            <select
              className={inputClass}
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
            >
              {ROLE_FILTERS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select
              className={inputClass}
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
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
            {loading ? "Loading..." : `${meta.total} account${meta.total === 1 ? "" : "s"}`}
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
        <LoadingState label="Loading accounts..." />
      ) : error ? null : users.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No accounts match these filters" : "No accounts yet"}
          description={
            hasFilters
              ? "Try a different role, status or search term."
              : "Create an admin account or wait for passengers to register."
          }
        />
      ) : (
        <>
          <Table
            headers={["Account", "Phone", "Role", "Status", "Last login", "Created", "Actions"]}
            rows={rows}
          />
          <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}

      {editUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit account"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="font-display text-xl font-semibold text-navy-950">Edit account details</h3>
            <p className="mt-2 text-sm text-navy-700">
              Update profile details for <span className="font-semibold text-navy-950">{editUser.email}</span>.
              Role and status use dedicated confirmed actions.
            </p>
            {editError && (
              <div className="mt-3">
                <Notice tone="error">{editError}</Notice>
              </div>
            )}
            <form onSubmit={saveEdit} className="mt-4 space-y-4">
              <Field label="Full name">
                <input
                  className={inputClass}
                  value={editName}
                  maxLength={100}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={savingEdit}
                />
              </Field>
              <Field label="Phone">
                <input
                  className={inputClass}
                  value={editPhone}
                  maxLength={30}
                  onChange={(e) => setEditPhone(e.target.value)}
                  disabled={savingEdit}
                />
              </Field>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => setEditUser(null)}
                  disabled={savingEdit}
                >
                  Cancel
                </button>
                <button type="submit" className={buttonClass} disabled={savingEdit}>
                  {savingEdit ? "Saving..." : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={
          pendingConfirm?.type === "role"
            ? pendingConfirm.nextRole === "admin"
              ? "Assign admin role?"
              : "Revoke admin access?"
            : pendingConfirm?.nextStatus === "active"
              ? "Activate account?"
              : "Deactivate account?"
        }
        message={pendingConfirm ? confirmMessage(pendingConfirm) : ""}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={executeConfirm}
      />
    </div>
  );
}
