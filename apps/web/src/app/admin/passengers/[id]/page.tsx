"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import {
  Card,
  ConfirmDialog,
  Field,
  Table,
  UserRoleBadge,
  UserStatusBadge,
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";
import {
  BookingStatusBadge,
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  PaymentStatusBadge,
  RefundStatusBadge,
} from "@/components/passenger-ui";
import { formatDateTime, formatJourneyDate, formatMoney } from "@/lib/passenger";
import type { AdminPassengerDetail } from "@/lib/admin";

type StatusValue = "active" | "inactive" | "locked";

const STATUS_OPTIONS: Array<{ value: StatusValue; label: string }> = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "locked", label: "Locked" },
];

export default function AdminPassengerDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [detail, setDetail] = useState<AdminPassengerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<StatusValue>("active");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmStatus, setConfirmStatus] = useState<StatusValue | null>(null);

  const applyDetail = useCallback((next: AdminPassengerDetail) => {
    setDetail(next);
    setName(next.passenger.name);
    setPhone(next.passenger.phone ?? "");
    setStatus(next.passenger.status);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: AdminPassengerDetail }>(`/admin/passengers/${id}`);
      applyDetail(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load passenger");
    } finally {
      setLoading(false);
    }
  }, [id, applyDetail]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveProfile() {
    if (!detail) return;
    const current = detail.passenger;
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();

    if (trimmedName.length < 2) {
      setFormError("Name must be at least 2 characters.");
      return;
    }
    if (trimmedPhone.length < 5) {
      setFormError("Phone must be at least 5 characters.");
      return;
    }

    const body: { name?: string; phone?: string; status?: StatusValue } = {};
    if (trimmedName !== current.name) body.name = trimmedName;
    if (trimmedPhone !== (current.phone ?? "")) body.phone = trimmedPhone;
    if (status !== current.status) body.status = status;

    if (Object.keys(body).length === 0) {
      setFormError("No changes to save.");
      setNotice(null);
      return;
    }

    if (body.status === "inactive" || body.status === "locked") {
      setFormError(null);
      setConfirmStatus(body.status);
      return;
    }

    await sendUpdate(body);
  }

  async function sendUpdate(body: { name?: string; phone?: string; status?: StatusValue }) {
    setSaving(true);
    setFormError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ data: { passenger: AdminPassengerDetail["passenger"] } }>(
        `/admin/passengers/${id}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        },
      );
      const updatedPassenger = res.data.passenger;
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              passenger: updatedPassenger,
              bookings: prev.bookings,
            }
          : prev,
      );
      setName(updatedPassenger.name);
      setPhone(updatedPassenger.phone ?? "");
      setStatus(updatedPassenger.status);
      setNotice(
        body.status && body.status !== "active"
          ? "Passenger account updated and active sessions revoked where needed. This action is recorded in the audit log."
          : "Passenger account updated. This action is recorded in the audit log.",
      );
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to update passenger");
    } finally {
      setConfirmStatus(null);
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-5">
        <div>
          <Link href="/admin/passengers" className="text-sm text-coral-600 hover:underline">
            ← Back to passengers
          </Link>
        </div>
        <LoadingState label="Loading passenger..." />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-5">
        <div>
          <Link href="/admin/passengers" className="text-sm text-coral-600 hover:underline">
            ← Back to passengers
          </Link>
        </div>
        <Notice tone="error">
          {error ?? "Passenger not found."}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      </div>
    );
  }

  const { passenger, bookings } = detail;

  const bookingRows = bookings.map((booking) => [
    <div key="booking" className="min-w-[140px]">
      <Link
        href={`/admin/bookings/${booking.id}`}
        className="font-semibold text-navy-950 hover:text-coral-600 hover:underline"
      >
        {booking.bookingRef}
      </Link>
      <p className="mt-1 text-xs text-navy-700">{formatJourneyDate(booking.journeyDate)}</p>
    </div>,
    <div key="status" className="space-y-1">
      <BookingStatusBadge status={booking.status} />
      <PaymentStatusBadge status={booking.paymentStatus} />
    </div>,
    <div key="refund" className="space-y-1">
      <RefundStatusBadge status={booking.refundStatus} />
      {booking.cancelledAt && (
        <p className="text-[11px] text-navy-700">Cancelled {formatDateTime(booking.cancelledAt)}</p>
      )}
      {booking.cancelReason && (
        <p className="max-w-[170px] text-[11px] text-navy-700">{booking.cancelReason}</p>
      )}
    </div>,
    <span key="amount" className="whitespace-nowrap font-semibold text-navy-950">
      {formatMoney(booking.totalAmountMinor, booking.currency)}
    </span>,
    <span key="created" className="whitespace-nowrap text-xs text-navy-700">
      {formatDateTime(booking.createdAt)}
    </span>,
    <Link
      key="view"
      href={`/admin/bookings/${booking.id}`}
      className="text-xs font-semibold text-coral-600 hover:underline"
    >
      View booking
    </Link>,
  ]);

  return (
    <div className="space-y-5">
      <div>
        <Link href="/admin/passengers" className="text-sm text-coral-600 hover:underline">
          ← Back to passengers
        </Link>
      </div>

      <PageHeading
        eyebrow="Passenger detail"
        title={passenger.name}
        description={`${passenger.email} · Passenger support actions are recorded in the audit log.`}
        actions={
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => void load()}
            disabled={loading}
          >
            Refresh
          </button>
        }
      />

      {notice && <Notice tone="success">{notice}</Notice>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Account overview">
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              <UserStatusBadge status={passenger.status} />
              <UserRoleBadge role={passenger.role} />
            </div>
            <dl className="space-y-2 text-xs text-navy-700">
              <div>
                <dt>Email</dt>
                <dd className="mt-0.5 break-all font-medium text-navy-950">{passenger.email}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd className="mt-0.5 font-medium text-navy-950">{passenger.phone || "—"}</dd>
              </div>
              <div>
                <dt>Last login</dt>
                <dd className="mt-0.5 font-medium text-navy-950">
                  {formatDateTime(passenger.lastLoginAt)}
                </dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd className="mt-0.5 font-medium text-navy-950">
                  {formatDateTime(passenger.createdAt)}
                </dd>
              </div>
            </dl>
          </div>
        </Card>

        <div className="lg:col-span-2">
          <Card
            title="Support details"
            description="Only approved fields can be changed: name, phone and account status. Email, role and password cannot be modified here."
          >
            {formError && (
              <div className="mb-4">
                <Notice tone="error">{formError}</Notice>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name">
                <input
                  className={inputClass}
                  value={name}
                  maxLength={100}
                  onChange={(e) => setName(e.target.value)}
                  disabled={saving}
                />
              </Field>
              <Field label="Phone">
                <input
                  className={inputClass}
                  value={phone}
                  maxLength={30}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={saving}
                />
              </Field>
              <Field label="Account status">
                <select
                  className={inputClass}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as StatusValue)}
                  disabled={saving}
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="flex items-end">
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => void saveProfile()}
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save changes"}
                </button>
              </div>
            </div>
            <p className="mt-3 text-xs text-navy-700">
              Setting an account to inactive or locked revokes active sessions. Every update is
              audited with actor, before/after values and request ID.
            </p>
          </Card>
        </div>
      </div>

      <Card
        title="Recent booking history"
        description="Latest 20 bookings for this passenger account."
      >
        {bookings.length === 0 ? (
          <EmptyState
            title="No bookings for this passenger"
            description="Booking history will appear here once the passenger creates a booking."
          />
        ) : (
          <Table
            headers={["Booking", "Status", "Refund", "Amount", "Created", "Action"]}
            rows={bookingRows}
          />
        )}
      </Card>

      <ConfirmDialog
        open={confirmStatus !== null}
        title={confirmStatus === "locked" ? "Lock passenger account?" : "Deactivate passenger account?"}
        message={`This will set ${passenger.name}'s account to ${confirmStatus ?? "inactive"} and revoke active sessions. Existing bookings and payment history are preserved. The action is audited.`}
        onCancel={() => setConfirmStatus(null)}
        onConfirm={async () => {
          if (!confirmStatus) return;
          await sendUpdate({ status: confirmStatus });
        }}
      />
    </div>
  );
}
