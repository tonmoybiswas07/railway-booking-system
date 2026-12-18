"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Card, Table } from "@/components/admin-ui";
import {
  BookingStatusBadge,
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  PaymentStatusBadge,
  RefundStatusBadge,
  StatCard,
} from "@/components/passenger-ui";
import {
  formatDateTime,
  formatJourneyDate,
  formatMoney,
} from "@/lib/passenger";
import { formatMinorAmount, type AdminDashboardSummary } from "@/lib/admin";

export default function AdminPage() {
  const [summary, setSummary] = useState<AdminDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: AdminDashboardSummary }>("/admin/dashboard/summary");
      setSummary(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load dashboard summary");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-5">
        <PageHeading
          eyebrow="Overview"
          title="Operations dashboard"
          description="Monitor bookings, revenue, refunds and active railway inventory."
        />
        <LoadingState label="Loading dashboard..." />
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="space-y-5">
        <PageHeading
          eyebrow="Overview"
          title="Operations dashboard"
          description="Monitor bookings, revenue, refunds and active railway inventory."
        />
        <Notice tone="error">
          {error ?? "Dashboard data is unavailable."}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      </div>
    );
  }

  const { totals, revenue, recentBookings, pendingCancellations, system } = summary;

  const recentRows = recentBookings.map((booking) => [
    <div key="ref">
      <Link
        href={`/admin/bookings/${booking._id}`}
        className="font-semibold text-navy-950 hover:text-coral-600 hover:underline"
      >
        {booking.bookingRef}
      </Link>
      <p className="mt-1 text-xs text-navy-700">{formatJourneyDate(booking.journeyDate)}</p>
    </div>,
    <div key="customer" className="text-xs">
      <p className="font-medium text-navy-950">{booking.customer?.name ?? "Unknown passenger"}</p>
      <p className="text-navy-700">{booking.customer?.email ?? booking.userId}</p>
    </div>,
    <div key="journey" className="text-xs text-navy-700">
      {booking.journey ? (
        <>
          <p className="font-medium text-navy-950">
            {booking.journey.train
              ? `${booking.journey.train.trainNumber} · ${booking.journey.train.name}`
              : "Train details unavailable"}
          </p>
          <p className="mt-0.5">
            {booking.journey.from.code} → {booking.journey.to.code}
          </p>
        </>
      ) : (
        "Journey details unavailable"
      )}
    </div>,
    <BookingStatusBadge key="status" status={booking.status} />,
    <PaymentStatusBadge key="payment" status={booking.paymentStatus} />,
    <span key="amount" className="whitespace-nowrap font-semibold text-navy-950">
      {formatMoney(booking.totalAmountMinor, booking.currency)}
    </span>,
    <span key="created" className="whitespace-nowrap text-xs text-navy-700">
      {formatDateTime(booking.createdAt)}
    </span>,
  ]);

  const pendingRows = pendingCancellations.map((booking) => [
    <div key="ref">
      <Link
        href={`/admin/bookings/${booking._id}`}
        className="font-semibold text-navy-950 hover:text-coral-600 hover:underline"
      >
        {booking.bookingRef}
      </Link>
      <p className="mt-1 text-xs text-navy-700">{formatJourneyDate(booking.journeyDate)}</p>
    </div>,
    <div key="customer" className="text-xs">
      <p className="font-medium text-navy-950">{booking.customer?.name ?? "Unknown passenger"}</p>
      <p className="text-navy-700">{booking.customer?.email ?? booking.userId}</p>
    </div>,
    <span key="cancelled" className="whitespace-nowrap text-xs text-navy-700">
      {formatDateTime(booking.cancelledAt)}
    </span>,
    <div key="refund" className="space-y-1">
      <RefundStatusBadge status={booking.refundStatus ?? "not_requested"} />
      <p className="text-xs text-navy-700">
        {formatMoney(booking.totalAmountMinor, booking.currency)}
      </p>
    </div>,
    <span key="reason" className="block max-w-[220px] text-xs text-navy-700">
      {booking.cancelReason || "—"}
    </span>,
    <Link
      key="action"
      href={`/admin/bookings/${booking._id}`}
      className="text-xs font-semibold text-coral-600 hover:underline"
    >
      Review booking
    </Link>,
  ]);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Overview"
        title="Operations dashboard"
        description="Monitor bookings, revenue, refunds and active railway inventory. Passenger support and operational actions stay within backend RBAC."
        actions={
          <button
            type="button"
            className="rounded-md border border-[#D6DDE6] bg-white px-3 py-2 text-sm text-navy-800 hover:bg-ivory-100 disabled:opacity-60"
            onClick={() => void load()}
          >
            Refresh
          </button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total bookings"
          value={totals.bookings}
          hint={`${recentBookings.length} recent booking${recentBookings.length === 1 ? "" : "s"} shown`}
        />
        <StatCard
          label="Passenger accounts"
          value={totals.passengers}
          hint="Registered passenger profiles"
        />
        <StatCard
          label="Active trains"
          value={totals.activeTrains}
          hint={`${totals.activeStations} active stations · ${totals.activeRoutes} active routes`}
        />
        <StatCard
          label="Active schedules"
          value={totals.activeSchedules}
          hint="Schedules available for occurrences"
        />
      </div>

      <section className="overflow-hidden rounded-2xl border border-navy-950 bg-navy-950 text-ivory-50 shadow-sm">
        <div className="grid gap-6 p-5 lg:grid-cols-[280px_minmax(0,1fr)] lg:p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#C9D3DF]">
              Revenue snapshot
            </p>
            <p className="mt-2 font-display text-4xl font-semibold text-white">
              {formatMinorAmount(revenue.netRevenueMinor, revenue.currency)}
            </p>
            <p className="mt-1 text-xs text-[#C9D3DF]">
              Net after completed refunds · {revenue.currency}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
                <p className="text-[#C9D3DF]">Gross collected</p>
                <p className="mt-1 font-semibold text-white">
                  {formatMinorAmount(revenue.grossCollectedMinor, revenue.currency)}
                </p>
              </div>
              <div className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
                <p className="text-[#C9D3DF]">Refunds completed</p>
                <p className="mt-1 font-semibold text-white">
                  {formatMinorAmount(revenue.refundedAmountMinor, revenue.currency)}
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[
              {
                label: "Paid payments",
                value: revenue.paidPaymentsCount,
                hint: "Verified paid transactions",
              },
              {
                label: "Pending verification",
                value: revenue.pendingVerificationPayments,
                hint: "Needs server-side reconciliation",
              },
              {
                label: "Failed payments",
                value: revenue.failedPayments,
                hint: "Closed failed attempts",
              },
              {
                label: "Open payment attempts",
                value: revenue.pendingPayments,
                hint: "Initiated, awaiting completion",
              },
              {
                label: "Pending refund requests",
                value: revenue.pendingRefundRequests,
                hint: "Requested or processing",
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-[#C9D3DF]">
                  {item.label}
                </p>
                <p className="mt-1 font-display text-2xl font-semibold text-white">{item.value}</p>
                <p className="mt-0.5 text-[11px] text-[#C9D3DF]">{item.hint}</p>
              </div>
            ))}
            <Link
              href="/admin/payments"
              className="flex items-center justify-between rounded-xl bg-coral-500/15 p-3 text-sm font-medium text-coral-200 ring-1 ring-coral-500/40 transition hover:bg-coral-500/25"
            >
              Review payments
              <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </section>

      {system && (
        <Card
          title="System overview"
          description="System-wide metrics available to super admins only."
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { label: "Total users", value: system.totalUsers },
              { label: "Admins", value: system.totalAdmins },
              { label: "Super admins", value: system.totalSuperAdmins },
              { label: "Active sessions", value: system.activeSessions },
              { label: "Audit entries", value: system.auditLogEntries },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-[#E7E2DA] bg-ivory-50 p-3"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">
                  {item.label}
                </p>
                <p className="mt-1 font-display text-2xl font-semibold text-navy-950">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href="/admin/users"
              className="rounded-md border border-[#D6DDE6] px-3 py-2 text-sm text-navy-800 hover:bg-ivory-100"
            >
              Manage admin accounts
            </Link>
            <Link
              href="/admin/audit-logs"
              className="rounded-md border border-[#D6DDE6] px-3 py-2 text-sm text-navy-800 hover:bg-ivory-100"
            >
              View audit logs
            </Link>
            <Link
              href="/admin/settings"
              className="rounded-md border border-[#D6DDE6] px-3 py-2 text-sm text-navy-800 hover:bg-ivory-100"
            >
              System settings
            </Link>
          </div>
        </Card>
      )}

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-semibold text-navy-950">Recent bookings</h2>
            <p className="mt-1 text-sm text-navy-700">
              Latest booking activity across all passenger accounts.
            </p>
          </div>
          <Link href="/admin/bookings" className="text-sm font-semibold text-coral-600 hover:underline">
            View all bookings →
          </Link>
        </div>
        {recentBookings.length === 0 ? (
          <EmptyState
            title="No bookings yet"
            description="New passenger bookings will appear here once created."
          />
        ) : (
          <Table
            headers={["Booking", "Customer", "Journey", "Status", "Payment", "Amount", "Created"]}
            rows={recentRows}
          />
        )}
      </section>

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-semibold text-navy-950">
              Pending cancellation requests
            </h2>
            <p className="mt-1 text-sm text-navy-700">
              Cancelled bookings whose refunds still need processing or completion.
            </p>
          </div>
          <Link href="/admin/refunds" className="text-sm font-semibold text-coral-600 hover:underline">
            Open refund tracking →
          </Link>
        </div>
        {pendingCancellations.length === 0 ? (
          <EmptyState
            title="No pending cancellation requests"
            description="Cancelled bookings awaiting refund processing will appear here."
          />
        ) : (
          <Table
            headers={["Booking", "Customer", "Cancelled", "Refund", "Reason", "Action"]}
            rows={pendingRows}
          />
        )}
      </section>
    </div>
  );
}
