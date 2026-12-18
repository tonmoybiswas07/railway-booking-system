"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { inputClass, secondaryButtonClass } from "@/components/admin-ui";
import {
  BookingStatusBadge,
  EmptyState,
  LoadingState,
  Notice,
  RefundStatusBadge,
  SeatChips,
  TicketStatusBadge,
} from "@/components/passenger-ui";
import {
  createIdempotencyKey,
  formatDateTime,
  formatDuration,
  formatJourneyDate,
  formatMoney,
  formatTime,
  paymentStatusLabel,
  refundStatusLabel,
  type BookingDetailData,
  type PaymentInitiateResult,
} from "@/lib/passenger";

function useCountdown(targetIso?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return useMemo(() => {
    if (!targetIso) return null;
    const target = new Date(targetIso).getTime();
    if (Number.isNaN(target)) return null;
    const ms = target - now;
    if (ms <= 0) return { expired: true, label: "Expired" };
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return { expired: false, label: `${m}:${String(s).padStart(2, "0")}` };
  }, [targetIso, now]);
}

export function PassengerBookingDetailView({
  bookingId,
  backHref = "/dashboard/bookings",
  backLabel = "My bookings",
}: {
  bookingId: string;
  backHref?: string;
  backLabel?: string;
}) {
  const router = useRouter();
  const [data, setData] = useState<BookingDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("Cancelled by passenger");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);

  const countdown = useCountdown(data?.booking.holdExpiresAt);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: BookingDetailData }>(`/bookings/${bookingId}`);
      setData(res.data);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) {
        router.push("/login");
        return;
      }
      setError(err.message || "Failed to load booking");
    } finally {
      setLoading(false);
    }
  }, [bookingId, router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function startPayment() {
    if (!data) return;
    setPayBusy(true);
    setPayError(null);
    try {
      const res = await apiFetch<{ data: PaymentInitiateResult }>("/payments/initiate", {
        method: "POST",
        headers: { "Idempotency-Key": createIdempotencyKey() },
        body: JSON.stringify({ bookingId: data.booking._id }),
      });
      const target = res.data.checkoutUrl ?? `/dashboard/payments/${res.data.payment._id}`;
      if (/^https?:\/\//i.test(target)) {
        const url = new URL(target, window.location.origin);
        if (url.origin === window.location.origin) {
          router.push(`${url.pathname}${url.search}`);
        } else {
          window.location.assign(url.toString());
        }
      } else {
        router.push(target);
      }
    } catch (e) {
      setPayError(e instanceof Error ? e.message : "Unable to start payment");
    } finally {
      setPayBusy(false);
    }
  }

  async function submitCancel() {
    if (!data) return;
    if (cancelReason.trim().length > 0 && cancelReason.trim().length < 2) {
      setCancelError("Please provide a cancellation reason of at least 2 characters.");
      return;
    }
    setCancelBusy(true);
    setCancelError(null);
    try {
      const trimmed = cancelReason.trim();
      await apiFetch(`/bookings/${data.booking._id}/cancel`, {
        method: "POST",
        body: JSON.stringify(trimmed ? { reason: trimmed } : {}),
      });
      setCancelOpen(false);
      setNotice({
        tone: "success",
        text: data.booking.cancellation.refundEligible
          ? "Booking cancelled. Refund request submitted and tracked under refund status."
          : "Booking cancelled.",
      });
      await load();
    } catch (e) {
      setCancelError(e instanceof Error ? e.message : "Cancellation failed");
    } finally {
      setCancelBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Link href={backHref} className="inline-flex text-sm font-medium text-coral-600 underline">
        ← {backLabel}
      </Link>

      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      )}

      {loading && !data ? (
        <LoadingState label="Loading booking details..." />
      ) : !data ? (
        !error ? (
          <EmptyState title="Booking not found" description="This booking may have been removed or is unavailable." />
        ) : null
      ) : (
        <BookingBody
          data={data}
          countdown={countdown}
          onRefresh={() => void load()}
          onCancel={() => {
            setCancelOpen(true);
            setCancelReason("Cancelled by passenger");
            setCancelError(null);
          }}
          onPay={() => void startPayment()}
          payBusy={payBusy}
          payError={payError}
        />
      )}

      {cancelOpen && data && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="detail-cancel-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-coral-600">Cancellation</p>
            <h2 id="detail-cancel-title" className="mt-1 font-display text-2xl font-semibold text-navy-950">
              Cancel {data.booking.bookingRef}?
            </h2>
            <div className="mt-3 rounded-xl bg-ivory-100 p-3 text-sm text-navy-800">
              <p>{data.booking.cancellation.reason}</p>
              <p className="mt-2 text-xs text-navy-700">
                Refund status after cancellation:{" "}
                <span className="font-semibold text-navy-900">
                  {refundStatusLabel(data.booking.cancellation.refundEligible ? "requested" : "not_eligible")}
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
                onClick={() => setCancelOpen(false)}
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

function BookingBody({
  data,
  countdown,
  onRefresh,
  onCancel,
  onPay,
  payBusy,
  payError,
}: {
  data: BookingDetailData;
  countdown: { expired: boolean; label: string } | null;
  onRefresh: () => void;
  onCancel: () => void;
  onPay: () => void;
  payBusy: boolean;
  payError: string | null;
}) {
  const { booking, passengers, seats, ticket, refund } = data;
  const journey = booking.journey;
  const holdExpired = booking.status === "pending_payment" && Boolean(countdown?.expired);

  return (
    <>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-coral-600">Booking details</p>
          <h1 className="mt-2 font-display text-3xl font-semibold text-navy-950 sm:text-4xl">
            {booking.bookingRef}
          </h1>
          <p className="mt-2 text-sm text-navy-700">
            Booked {formatDateTime(booking.createdAt)}
            {booking.confirmedAt ? ` · Confirmed ${formatDateTime(booking.confirmedAt)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BookingStatusBadge status={booking.status} />
          <RefundStatusBadge status={booking.refundStatus} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm lg:col-span-2">
          <h2 className="font-display text-xl font-semibold text-navy-950">Journey</h2>
          {journey ? (
            <>
              <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium text-navy-950">
                  {journey.train ? `${journey.train.trainNumber} · ${journey.train.name}` : "Train details unavailable"}
                </p>
                <p className="text-sm text-navy-700">{formatJourneyDate(journey.journeyDate)}</p>
              </div>
              <p className="mt-1 text-sm text-navy-700">
                {journey.route ? `${journey.route.name} (${journey.route.code})` : "Route details unavailable"}
              </p>
              <div className="mt-4 grid gap-3 rounded-xl bg-ivory-50 p-4 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-coral-600">Departure</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-navy-950">
                    {formatTime(journey.from.departureAt)}
                  </p>
                  <p className="mt-1 text-sm font-medium text-navy-900">{journey.from.name}</p>
                  <p className="text-xs text-navy-700">
                    {journey.from.code} · Stop {journey.from.stopOrder}
                  </p>
                </div>
                <div className="text-center text-xs text-navy-700">
                  <p className="font-medium text-navy-900">{formatDuration(journey.durationMinutes)}</p>
                  <p aria-hidden="true" className="my-1 text-coral-600">
                    ─────→
                  </p>
                  <p>Journey duration</p>
                </div>
                <div className="sm:text-right">
                  <p className="text-xs font-semibold uppercase tracking-wide text-coral-600">Arrival</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-navy-950">
                    {formatTime(journey.to.arrivalAt)}
                  </p>
                  <p className="mt-1 text-sm font-medium text-navy-900">{journey.to.name}</p>
                  <p className="text-xs text-navy-700">
                    {journey.to.code} · Stop {journey.to.stopOrder}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm text-navy-700">Journey details are unavailable for this booking.</p>
          )}
        </section>

        <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
          <h2 className="font-display text-xl font-semibold text-navy-950">Fare &amp; payment</h2>
          <p className="mt-3 text-xs uppercase tracking-wide text-navy-700">Total fare (server-calculated)</p>
          <p className="mt-1 font-display text-3xl font-semibold text-navy-950">
            {formatMoney(booking.totalAmountMinor, booking.currency)}
          </p>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-navy-700">Payment</dt>
              <dd className="font-medium text-navy-900">{paymentStatusLabel(booking.paymentStatus)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-navy-700">Refund status</dt>
              <dd className="font-medium text-navy-900">{refundStatusLabel(booking.refundStatus)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-navy-700">Seats</dt>
              <dd className="font-medium text-navy-900">{booking.seats.length || booking.seatIds.length}</dd>
            </div>
          </dl>
          {booking.status === "pending_payment" && (
            <div className="mt-4 space-y-3">
              <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
                <p className="font-semibold">{holdExpired ? "Hold expired" : `Hold expires in ${countdown?.label ?? "—"}`}</p>
                <p className="mt-1 text-xs">
                  {holdExpired
                    ? "Seats are being released. Refresh to update the booking status."
                    : `Reserved until ${formatDateTime(booking.holdExpiresAt)}.`}
                </p>
              </div>
              {!holdExpired && (
                <button
                  type="button"
                  className="w-full rounded-md bg-coral-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-coral-600 disabled:opacity-60"
                  disabled={payBusy}
                  onClick={onPay}
                >
                  {payBusy ? "Starting secure checkout..." : "Pay now"}
                </button>
              )}
              {payError && <Notice tone="error">{payError}</Notice>}
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
          <h2 className="font-display text-xl font-semibold text-navy-950">Seats</h2>
          <div className="mt-3">
            <SeatChips seats={seats.map((s) => ({ ...s, seatId: s._id }))} />
          </div>
        </section>
        <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
          <h2 className="font-display text-xl font-semibold text-navy-950">Passenger</h2>
          {passengers.length > 0 ? (
            <ul className="mt-3 space-y-2 text-sm">
              {passengers.map((p, index) => (
                <li key={p._id ?? index} className="rounded-xl bg-ivory-50 p-3">
                  <p className="font-medium text-navy-950">{p.fullName}</p>
                  <p className="mt-1 text-navy-700">
                    {[p.phone, p.age != null ? `Age ${p.age}` : null, p.gender].filter(Boolean).join(" · ") ||
                      "No extra details"}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-navy-700">No passenger record found.</p>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold text-navy-950">Cancellation &amp; refund</h2>
        <div className="mt-3 space-y-2 text-sm text-navy-800">
          <p>{booking.cancellation.reason}</p>
          <p className="text-xs text-navy-700">
            Policy: pending-payment holds can be cancelled while active. Confirmed bookings can be cancelled
            more than {booking.cancellation.windowHours} hours before departure. Eligible paid cancellations
            create a refund request.
          </p>
          {booking.status === "cancelled" && (
            <div className="rounded-xl bg-ivory-100 p-3 text-sm">
              <p>
                Cancelled {formatDateTime(booking.cancelledAt)}
                {booking.cancelReason ? ` · Reason: ${booking.cancelReason}` : ""}
              </p>
              <p className="mt-1">
                Refund status: <span className="font-semibold">{refundStatusLabel(booking.refundStatus)}</span>
              </p>
            </div>
          )}
          {refund && (
            <div className="rounded-xl border border-[#E7E2DA] bg-white p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-navy-950">Refund record</p>
                <RefundStatusBadge status={refund.status} />
              </div>
              <dl className="mt-2 grid gap-1.5 text-xs text-navy-700 sm:grid-cols-2">
                <div>
                  <dt className="uppercase tracking-wide">Amount</dt>
                  <dd className="mt-0.5 font-medium text-navy-900">
                    {formatMoney(refund.amount, refund.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="uppercase tracking-wide">Requested</dt>
                  <dd className="mt-0.5 font-medium text-navy-900">{formatDateTime(refund.createdAt)}</dd>
                </div>
                {refund.providerRefundId && (
                  <div>
                    <dt className="uppercase tracking-wide">Provider refund reference</dt>
                    <dd className="mt-0.5 break-all font-medium text-navy-900">{refund.providerRefundId}</dd>
                  </div>
                )}
                {refund.processedAt && (
                  <div>
                    <dt className="uppercase tracking-wide">Processed</dt>
                    <dd className="mt-0.5 font-medium text-navy-900">{formatDateTime(refund.processedAt)}</dd>
                  </div>
                )}
              </dl>
              {refund.reason && <p className="mt-2 text-xs text-navy-700">Reason: {refund.reason}</p>}
              {refund.note && <p className="mt-1 text-xs text-navy-700">Note: {refund.note}</p>}
              {refund.failureReason && (
                <p className="mt-2 rounded-lg bg-red-50 p-2 text-xs text-red-700">{refund.failureReason}</p>
              )}
            </div>
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          {booking.cancellation.eligible && (
            <button
              type="button"
              className="rounded-md bg-red-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
              disabled={holdExpired}
              onClick={onCancel}
            >
              Cancel booking
            </button>
          )}
          <button type="button" className={secondaryButtonClass} onClick={onRefresh}>
            Refresh
          </button>
          {booking.status === "confirmed" && (
            <Link
              href="/dashboard/tickets"
              className="rounded-md border border-[#D6DDE6] px-4 py-2.5 text-sm font-medium text-navy-900 hover:bg-ivory-100"
            >
              View tickets
            </Link>
          )}
        </div>
      </section>

      {booking.status === "confirmed" && (
        <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-navy-950">E-ticket</h2>
              {ticket ? (
                <p className="mt-1 text-sm text-navy-700">
                  Ticket {ticket.ticketRef} · Issued {formatDateTime(ticket.issuedAt)}
                </p>
              ) : (
                <p className="mt-1 text-sm text-navy-700">Your ticket will be available under My Tickets.</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {ticket && <TicketStatusBadge status={ticket.status} />}
              {ticket?._id && (
                <Link
                  href={`/dashboard/tickets/${ticket._id}`}
                  className="rounded-md bg-navy-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-900"
                >
                  Open ticket
                </Link>
              )}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
