"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { Card, Field, Table, inputClass, secondaryButtonClass } from "@/components/admin-ui";
import {
  BookingStatusBadge,
  EmptyState,
  JourneySummary,
  LoadingState,
  Notice,
  PageHeading,
  PaymentStatusBadge,
  RefundStatusBadge,
  SeatChips,
  TicketStatusBadge,
} from "@/components/passenger-ui";
import { formatDateTime, formatJourneyDate, formatMoney } from "@/lib/passenger";
import type { AdminBookingDetail } from "@/lib/admin";

export default function AdminBookingDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [detail, setDetail] = useState<AdminBookingDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: AdminBookingDetail }>(`/admin/bookings/${id}`);
      setDetail(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load booking");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitCancellation() {
    const trimmed = reason.trim();
    if (trimmed.length < 2) {
      setCancelError("Please provide a cancellation reason (at least 2 characters).");
      return;
    }
    if (trimmed.length > 300) {
      setCancelError("Reason must be 300 characters or fewer.");
      return;
    }
    setCancelling(true);
    setCancelError(null);
    setActionError(null);
    setNotice(null);
    try {
      await apiFetch<{ data: unknown }>(`/admin/bookings/${id}/cancel`, {
        method: "PATCH",
        body: JSON.stringify({ reason: trimmed }),
      });
      setCancelOpen(false);
      setReason("");
      setNotice(
        "Booking cancelled. Any eligible paid amount now has a refund request, and the action was recorded in the audit log.",
      );
      await load();
    } catch (e) {
      setCancelError(e instanceof Error ? e.message : "Failed to cancel booking");
    } finally {
      setCancelling(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-5">
        <div>
          <Link href="/admin/bookings" className="text-sm text-coral-600 hover:underline">
            ← Back to bookings
          </Link>
        </div>
        <LoadingState label="Loading booking details..." />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-5">
        <div>
          <Link href="/admin/bookings" className="text-sm text-coral-600 hover:underline">
            ← Back to bookings
          </Link>
        </div>
        <Notice tone="error">
          {error ?? "Booking not found."}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      </div>
    );
  }

  const { booking, passengers, allocations, seats, ticket, refund, customer } = detail;
  const canCancel = booking.status === "pending_payment" || booking.status === "confirmed";
  const seatLabel = (seatId?: string) => {
    if (!seatId) return "—";
    const seat = seats.find((item) => item._id === seatId);
    return seat ? `${seat.coachCode}-${seat.seatNumber} (${seat.classCode})` : seatId;
  };

  const passengerRows = passengers.map((passenger) => [
    <span key="name" className="font-medium text-navy-950">
      {passenger.fullName}
    </span>,
    <span key="age" className="text-xs text-navy-700">
      {passenger.age !== undefined ? `${passenger.age} yrs` : "—"}
      {passenger.gender ? ` · ${passenger.gender}` : ""}
    </span>,
    <span key="phone" className="text-xs text-navy-700">
      {passenger.phone || "—"}
    </span>,
    <span key="seat" className="text-xs text-navy-700">
      {seatLabel(passenger.seatId)}
    </span>,
  ]);

  const allocationRows = allocations.map((allocation) => [
    <span key="seat" className="text-xs text-navy-900">
      {seatLabel(allocation.seatId)}
    </span>,
    <span key="status" className="text-xs capitalize text-navy-700">
      {allocation.status.replace("_", " ")}
    </span>,
    <span key="segment" className="text-xs text-navy-700">
      Stop {allocation.fromStopOrder} → {allocation.toStopOrder}
    </span>,
    <span key="hold" className="text-xs text-navy-700">
      {formatDateTime(allocation.holdExpiresAt)}
    </span>,
  ]);

  return (
    <div className="space-y-5">
      <div>
        <Link href="/admin/bookings" className="text-sm text-coral-600 hover:underline">
          ← Back to bookings
        </Link>
      </div>

      <PageHeading
        eyebrow="Booking detail"
        title={booking.bookingRef}
        description={`Created ${formatDateTime(booking.createdAt)} · Journey ${formatJourneyDate(booking.journeyDate)}`}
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
      {actionError && <Notice tone="error">{actionError}</Notice>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Booking status">
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              <BookingStatusBadge status={booking.status} />
              <PaymentStatusBadge status={booking.paymentStatus} />
              <RefundStatusBadge status={booking.refundStatus} />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">Total amount</p>
              <p className="mt-1 font-display text-2xl font-semibold text-navy-950">
                {formatMoney(booking.totalAmountMinor, booking.currency)}
              </p>
            </div>
            <dl className="space-y-1 text-xs text-navy-700">
              <div className="flex justify-between gap-2">
                <dt>Seats</dt>
                <dd className="text-right text-navy-950">
                  <SeatChips seats={booking.seats} />
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Confirmed</dt>
                <dd className="text-right text-navy-950">{formatDateTime(booking.confirmedAt)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt>Cancelled</dt>
                <dd className="text-right text-navy-950">{formatDateTime(booking.cancelledAt)}</dd>
              </div>
              {booking.cancelReason && (
                <div className="flex justify-between gap-2">
                  <dt>Cancel reason</dt>
                  <dd className="max-w-[220px] text-right text-navy-950">{booking.cancelReason}</dd>
                </div>
              )}
            </dl>
          </div>
        </Card>

        <Card title="Customer">
          {customer ? (
            <div className="space-y-2 text-sm">
              <p className="font-semibold text-navy-950">{customer.name}</p>
              <p className="text-navy-700">{customer.email}</p>
              <p className="text-navy-700">{customer.phone || "No phone on file"}</p>
              <Link
                href={`/admin/passengers/${customer.id}`}
                className="inline-flex text-xs font-semibold text-coral-600 hover:underline"
              >
                View passenger account →
              </Link>
            </div>
          ) : (
            <p className="text-sm text-navy-700">Customer profile unavailable.</p>
          )}
        </Card>

        <Card title="Journey">
          <JourneySummary journey={booking.journey} />
          <p className="mt-3 text-xs text-navy-700">
            Payment status: <span className="font-medium text-navy-950">{booking.paymentStatus}</span>
          </p>
        </Card>
      </div>

      <Card
        title="Operational cancellation"
        description="Admin cancellation may override the passenger cutoff for operational reasons. Paid bookings create a refund request; unpaid bookings are cancelled immediately. Every cancellation is audited."
      >
        {canCancel ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-navy-700">
              This booking is {booking.status === "confirmed" ? "confirmed" : "awaiting payment"}.
              Cancelling releases its seats and updates the booking history.
            </p>
            <button
              type="button"
              className="shrink-0 rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              onClick={() => {
                setReason("");
                setCancelError(null);
                setActionError(null);
                setCancelOpen(true);
              }}
            >
              Cancel booking
            </button>
          </div>
        ) : (
          <Notice tone="info">
            This booking is {booking.status}. Cancelled and expired bookings keep their history and
            cannot be cancelled again.
          </Notice>
        )}
      </Card>

      {refund && (
        <Card title="Refund record" description="Refund progress is tracked under Refunds.">
          <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-xs text-navy-700">Status</p>
              <div className="mt-1">
                <RefundStatusBadge status={refund.status} />
              </div>
            </div>
            <div>
              <p className="text-xs text-navy-700">Amount</p>
              <p className="mt-1 font-semibold text-navy-950">
                {formatMoney(refund.amount, refund.currency)}
              </p>
            </div>
            <div>
              <p className="text-xs text-navy-700">Provider refund ID</p>
              <p className="mt-1 break-all text-navy-950">{refund.providerRefundId || "—"}</p>
            </div>
            <div>
              <p className="text-xs text-navy-700">Processed</p>
              <p className="mt-1 text-navy-950">{formatDateTime(refund.processedAt)}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs text-navy-700">Reason</p>
              <p className="mt-1 text-navy-950">{refund.reason || "—"}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs text-navy-700">Note</p>
              <p className="mt-1 text-navy-950">{refund.note || "—"}</p>
            </div>
            {refund.failureReason && (
              <div className="sm:col-span-2 lg:col-span-4">
                <p className="text-xs text-navy-700">Failure reason</p>
                <p className="mt-1 text-red-700">{refund.failureReason}</p>
              </div>
            )}
          </div>
          <div className="mt-4">
            <Link
              href="/admin/refunds"
              className="text-sm font-semibold text-coral-600 hover:underline"
            >
              Open refund tracking →
            </Link>
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Ticket">
          {ticket ? (
            <div className="space-y-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-navy-950">{ticket.ticketRef}</span>
                <TicketStatusBadge status={ticket.status} />
              </div>
              <p className="text-xs text-navy-700">Issued {formatDateTime(ticket.issuedAt)}</p>
            </div>
          ) : (
            <EmptyState
              title="No ticket issued"
              description="Tickets are issued only for confirmed paid bookings."
            />
          )}
        </Card>

        <Card title="Seats & allocations">
          {allocations.length === 0 ? (
            <p className="text-sm text-navy-700">No seat allocations recorded for this booking.</p>
          ) : (
            <Table
              headers={["Seat", "Allocation", "Segment", "Hold expires"]}
              rows={allocationRows}
            />
          )}
        </Card>
      </div>

      <Card title="Passengers" description="Passenger details captured with this booking.">
        {passengers.length === 0 ? (
          <EmptyState
            title="No passengers recorded"
            description="Passenger details will appear here when provided during booking."
          />
        ) : (
          <Table headers={["Name", "Age / gender", "Phone", "Seat"]} rows={passengerRows} />
        )}
      </Card>

      {cancelOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Cancel booking"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="font-display text-xl font-semibold text-navy-950">Cancel booking</h3>
            <p className="mt-2 text-sm text-navy-700">
              Cancel <span className="font-semibold text-navy-950">{booking.bookingRef}</span> for{" "}
              {customer?.name ?? "this passenger"}. This releases seats and may create a refund
              request. The cancellation and reason are recorded in the audit log.
            </p>
            <div className="mt-4">
              <Field label="Cancellation reason (required)">
                <textarea
                  className={`${inputClass} min-h-[96px]`}
                  value={reason}
                  maxLength={300}
                  placeholder="e.g. Operational disruption or passenger support request"
                  onChange={(e) => setReason(e.target.value)}
                  disabled={cancelling}
                />
              </Field>
              <p className="mt-1 text-xs text-navy-700">{reason.trim().length}/300</p>
            </div>
            {cancelError && (
              <div className="mt-3">
                <Notice tone="error">{cancelError}</Notice>
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => setCancelOpen(false)}
                disabled={cancelling}
              >
                Keep booking
              </button>
              <button
                type="button"
                className={`rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60`}
                onClick={() => void submitCancellation()}
                disabled={cancelling}
              >
                {cancelling ? "Cancelling..." : "Confirm cancellation"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
