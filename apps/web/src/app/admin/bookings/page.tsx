"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Field, Pager, Table, inputClass, secondaryButtonClass } from "@/components/admin-ui";
import {
  BookingStatusBadge,
  EmptyState,
  JourneySummary,
  LoadingState,
  Notice,
  PageHeading,
  PaymentStatusBadge,
  SeatChips,
} from "@/components/passenger-ui";
import {
  formatDateTime,
  formatMoney,
  type PaginationMeta,
} from "@/lib/passenger";
import { BOOKING_STATUS_OPTIONS, type AdminBooking } from "@/lib/admin";

type TrainOption = { _id: string; trainNumber: string; name: string };

export default function AdminBookingsPage() {
  const [bookings, setBookings] = useState<AdminBooking[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [journeyDate, setJourneyDate] = useState("");
  const [trainId, setTrainId] = useState("");
  const [trains, setTrains] = useState<TrainOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ data: TrainOption[] }>("/admin/trains?limit=100")
      .then((res) => setTrains(res.data))
      .catch(() => setTrains([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      if (journeyDate) params.set("journeyDate", journeyDate);
      if (trainId) params.set("trainId", trainId);
      const res = await apiFetch<{ data: AdminBooking[]; meta: PaginationMeta }>(
        `/admin/bookings?${params.toString()}`,
      );
      setBookings(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load bookings");
    } finally {
      setLoading(false);
    }
  }, [page, q, status, journeyDate, trainId]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = Boolean(q.trim() || status || journeyDate || trainId);

  function clearFilters() {
    setQ("");
    setStatus("");
    setJourneyDate("");
    setTrainId("");
    setPage(1);
  }

  const rows = bookings.map((booking) => [
    <div key="ref">
      <Link
        href={`/admin/bookings/${booking._id}`}
        className="font-semibold text-navy-950 hover:text-coral-600 hover:underline"
      >
        {booking.bookingRef}
      </Link>
      <p className="mt-1 text-xs text-navy-700">Created {formatDateTime(booking.createdAt)}</p>
    </div>,
    <div key="customer" className="text-xs">
      <p className="font-medium text-navy-950">{booking.customer?.name ?? "Unknown passenger"}</p>
      <p className="text-navy-700">{booking.customer?.email ?? booking.userId}</p>
      {booking.customer?.phone && <p className="text-navy-700">{booking.customer.phone}</p>}
    </div>,
    <div key="journey" className="min-w-[220px] space-y-2">
      <JourneySummary journey={booking.journey} />
      <SeatChips seats={booking.seats} />
    </div>,
    <div key="status" className="space-y-1">
      <BookingStatusBadge status={booking.status} />
      {booking.refundStatus && booking.refundStatus !== "not_requested" && (
        <p className="text-[11px] capitalize text-navy-700">
          Refund: {booking.refundStatus.replace("_", " ")}
        </p>
      )}
    </div>,
    <div key="payment" className="space-y-1">
      <PaymentStatusBadge status={booking.paymentStatus} />
      {booking.cancelReason && (
        <p className="max-w-[160px] text-[11px] text-navy-700">Reason: {booking.cancelReason}</p>
      )}
    </div>,
    <span key="amount" className="whitespace-nowrap font-semibold text-navy-950">
      {formatMoney(booking.totalAmountMinor, booking.currency)}
    </span>,
    <Link
      key="action"
      href={`/admin/bookings/${booking._id}`}
      className="inline-flex rounded-md bg-navy-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-navy-900"
    >
      Manage
    </Link>,
  ]);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Bookings"
        title="Booking management"
        description="Search bookings, filter by status, journey date or train, inspect passenger details and handle eligible operational cancellations."
      />

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="Search">
            <input
              className={inputClass}
              placeholder="Booking ref, customer name, email or phone"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </Field>
          <Field label="Booking status">
            <select
              className={inputClass}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              {BOOKING_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Journey date">
            <input
              className={inputClass}
              type="date"
              value={journeyDate}
              onChange={(e) => {
                setJourneyDate(e.target.value);
                setPage(1);
              }}
            />
          </Field>
          <Field label="Train">
            <select
              className={inputClass}
              value={trainId}
              onChange={(e) => {
                setTrainId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All trains</option>
              {trains.map((train) => (
                <option key={train._id} value={train._id}>
                  {train.trainNumber} — {train.name}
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
            {loading ? "Loading..." : `${meta.total} booking${meta.total === 1 ? "" : "s"}`}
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
        <LoadingState label="Loading bookings..." />
      ) : error ? null : bookings.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No bookings match these filters" : "No bookings yet"}
          description={
            hasFilters
              ? "Try another status, date, train or search term."
              : "Passenger bookings will appear here as soon as they are created."
          }
        />
      ) : (
        <>
          <Table
            headers={["Booking", "Customer", "Journey & seats", "Status", "Payment", "Amount", "Action"]}
            rows={rows}
          />
          <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}
    </div>
  );
}
