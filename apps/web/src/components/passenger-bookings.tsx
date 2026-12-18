"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Pager, inputClass, secondaryButtonClass } from "@/components/admin-ui";
import {
  BookingStatusBadge,
  EmptyState,
  JourneySummary,
  LoadingState,
  Notice,
  PageHeading,
  RefundStatusBadge,
  ResponsiveTableShell,
  SeatChips,
} from "@/components/passenger-ui";
import {
  formatDateTime,
  formatJourneyDate,
  formatMoney,
  paymentStatusLabel,
  refundStatusLabel,
  type PaginationMeta,
  type PassengerBooking,
} from "@/lib/passenger";

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "pending_payment", label: "Pending payment" },
  { value: "confirmed", label: "Confirmed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "expired", label: "Expired" },
];

type ListResponse = { data: PassengerBooking[]; meta: PaginationMeta };

export function PassengerBookingsView({ detailBase = "/dashboard/bookings" }: { detailBase?: string }) {
  const [bookings, setBookings] = useState<PassengerBooking[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 8, total: 0, totalPages: 1 });
  const [status, setStatus] = useState("");
  const [journeyDate, setJourneyDate] = useState("");
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const [cancelTarget, setCancelTarget] = useState<PassengerBooking | null>(null);
  const [cancelReason, setCancelReason] = useState("Cancelled by passenger");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "8" });
      if (status) params.set("status", status);
      if (journeyDate) params.set("journeyDate", journeyDate);
      const res = await apiFetch<ListResponse>(`/bookings/me?${params.toString()}`);
      setBookings(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load bookings");
    } finally {
      setLoading(false);
    }
  }, [page, status, journeyDate]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  function changeStatus(value: string) {
    setStatus(value);
    setPage(1);
  }

  function changeDate(value: string) {
    setJourneyDate(value);
    setPage(1);
  }

  function clearFilters() {
    setStatus("");
    setJourneyDate("");
    setPage(1);
  }

  async function submitCancel() {
    if (!cancelTarget) return;
    if (cancelReason.trim().length > 0 && cancelReason.trim().length < 2) {
      setCancelError("Please provide a cancellation reason of at least 2 characters.");
      return;
    }
    setCancelBusy(true);
    setCancelError(null);
    try {
      const trimmed = cancelReason.trim();
      await apiFetch(`/bookings/${cancelTarget._id}/cancel`, {
        method: "POST",
        body: JSON.stringify(trimmed ? { reason: trimmed } : {}),
      });
      const refundRequested = cancelTarget.cancellation.refundEligible;
      setNotice({
        tone: "success",
        text: refundRequested
          ? `Booking ${cancelTarget.bookingRef} cancelled. Refund request submitted and is now tracked in your payment history.`
          : `Booking ${cancelTarget.bookingRef} cancelled.`,
      });
      setCancelTarget(null);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      setCancelError(e instanceof Error ? e.message : "Cancellation failed");
    } finally {
      setCancelBusy(false);
    }
  }

  const hasFilters = Boolean(status || journeyDate);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="My bookings"
        title="Booking history"
        description="Filter reservations by status or journey date, review booking details and cancel eligible bookings."
        actions={
          <Link
            href="/search"
            className="rounded-md bg-coral-500 px-4 py-2.5 text-sm font-medium text-white hover:bg-coral-600"
          >
            New booking
          </Link>
        }
      />

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-navy-700">
            Booking status
            <select className={`${inputClass} min-w-[170px]`} value={status} onChange={(e) => changeStatus(e.target.value)}>
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-navy-700">
            Journey date
            <input
              type="date"
              className={`${inputClass} min-w-[160px]`}
              value={journeyDate}
              onChange={(e) => changeDate(e.target.value)}
            />
          </label>
          {hasFilters && (
            <button type="button" className={secondaryButtonClass} onClick={clearFilters}>
              Clear filters
            </button>
          )}
          <span className="ml-auto text-sm text-navy-700">
            {loading ? "Loading..." : `${meta.total} booking${meta.total === 1 ? "" : "s"}`}
          </span>
        </div>
      </section>

      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => setRefreshKey((k) => k + 1)}>
            Retry
          </button>
        </Notice>
      )}

      {loading ? (
        <LoadingState label="Loading bookings..." />
      ) : bookings.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No bookings match your filters" : "No bookings yet"}
          description={
            hasFilters
              ? "Try a different status or journey date, or clear the filters."
              : "Search for a train and reserve seats to create your first booking."
          }
          actionHref={hasFilters ? undefined : "/search"}
          actionLabel={hasFilters ? undefined : "Search trains"}
        />
      ) : (
        <>
          <div className="grid gap-4 md:hidden">
            {bookings.map((booking) => (
              <article key={booking._id} className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-navy-950">{booking.bookingRef}</p>
                    <p className="text-xs text-navy-700">Booked {formatDateTime(booking.createdAt)}</p>
                  </div>
                  <BookingStatusBadge status={booking.status} />
                </div>
                <div className="mt-3">
                  <JourneySummary journey={booking.journey} />
                  <p className="mt-1 text-xs text-navy-700">{formatJourneyDate(booking.journeyDate)}</p>
                </div>
                <div className="mt-3">
                  <SeatChips seats={booking.seats} />
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#EFEAE3] pt-3 text-sm">
                  <span className="font-semibold text-navy-950">
                    {formatMoney(booking.totalAmountMinor, booking.currency)}
                  </span>
                  <div className="flex items-center gap-2">
                    <RefundStatusBadge status={booking.refundStatus} />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link
                    href={`${detailBase}/${booking._id}`}
                    className="rounded-md border border-[#D6DDE6] px-3 py-2 text-xs font-medium text-navy-900 hover:bg-ivory-100"
                  >
                    View details
                  </Link>
                  {booking.cancellation.eligible && (
                    <button
                      type="button"
                      className="rounded-md border border-red-200 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
                      onClick={() => {
                        setCancelTarget(booking);
                        setCancelReason("Cancelled by passenger");
                        setCancelError(null);
                      }}
                    >
                      Cancel booking
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>

          <div className="hidden md:block">
            <ResponsiveTableShell>
              <table className="min-w-full text-left text-sm">
                <thead className="bg-ivory-100 text-xs uppercase tracking-wide text-navy-700">
                  <tr>
                    <th className="px-4 py-3">Booking</th>
                    <th className="px-4 py-3">Journey</th>
                    <th className="px-4 py-3">Seats</th>
                    <th className="px-4 py-3">Fare</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Refund</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEAE3]">
                  {bookings.map((booking) => (
                    <tr key={booking._id} className="align-top hover:bg-ivory-50/60">
                      <td className="px-4 py-3">
                        <p className="font-medium text-navy-950">{booking.bookingRef}</p>
                        <p className="mt-1 text-xs text-navy-700">Booked {formatDateTime(booking.createdAt)}</p>
                        <p className="mt-1 text-xs text-navy-700">Payment: {paymentStatusLabel(booking.paymentStatus)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <JourneySummary journey={booking.journey} />
                        <p className="mt-1 text-xs text-navy-700">{formatJourneyDate(booking.journeyDate)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <SeatChips seats={booking.seats} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-navy-900">
                        {formatMoney(booking.totalAmountMinor, booking.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <BookingStatusBadge status={booking.status} />
                        {booking.status === "pending_payment" && (
                          <p className="mt-1 text-xs text-navy-700">
                            Hold until {formatDateTime(booking.holdExpiresAt)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <RefundStatusBadge status={booking.refundStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          <Link
                            href={`${detailBase}/${booking._id}`}
                            className="rounded-md border border-[#D6DDE6] px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-ivory-100"
                          >
                            View
                          </Link>
                          {booking.cancellation.eligible && (
                            <button
                              type="button"
                              className="rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                              onClick={() => {
                                setCancelTarget(booking);
                                setCancelReason("Cancelled by passenger");
                                setCancelError(null);
                              }}
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                        {!booking.cancellation.eligible && booking.status === "confirmed" && (
                          <p className="mt-2 max-w-[180px] text-right text-[11px] leading-snug text-navy-700">
                            {booking.cancellation.reason}
                          </p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTableShell>
          </div>

          <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}

      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="cancel-dialog-title">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-coral-600">Cancellation</p>
            <h2 id="cancel-dialog-title" className="mt-1 font-display text-2xl font-semibold text-navy-950">
              Cancel {cancelTarget.bookingRef}?
            </h2>
            <div className="mt-3 rounded-xl bg-ivory-100 p-3 text-sm text-navy-800">
              <p>{cancelTarget.cancellation.reason}</p>
              <p className="mt-2 text-xs text-navy-700">
                Refund status after cancellation:{" "}
                <span className="font-semibold text-navy-900">
                  {refundStatusLabel(
                    cancelTarget.cancellation.refundEligible ? "requested" : "not_eligible",
                  )}
                </span>
              </p>
            </div>
            <label className="mt-4 block text-sm font-medium text-navy-900">
              Reason (optional)
              <textarea
                className={`${inputClass} mt-1 min-h-[72px]`}
                value={cancelReason}
                maxLength={300}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </label>
            {cancelError && (
              <div className="mt-3">
                <Notice tone="error">{cancelError}</Notice>
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={cancelBusy}
                onClick={() => setCancelTarget(null)}
              >
                Keep booking
              </button>
              <button
                type="button"
                className="rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
                disabled={cancelBusy}
                onClick={() => void submitCancel()}
              >
                {cancelBusy ? "Cancelling..." : "Confirm cancellation"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
