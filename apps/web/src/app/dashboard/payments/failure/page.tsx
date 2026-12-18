"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { secondaryButtonClass } from "@/components/admin-ui";
import {
  LoadingState,
  Notice,
  PageHeading,
  PaymentStatusBadge,
} from "@/components/passenger-ui";
import {
  formatJourneyDate,
  formatMoney,
  paymentStatusLabel,
  type PaymentRecord,
} from "@/lib/passenger";

function PaymentFailureContent() {
  const searchParams = useSearchParams();
  const paymentId = searchParams.get("paymentId") ?? "";
  const cancelled = searchParams.get("cancelled") === "1";
  const [payment, setPayment] = useState<PaymentRecord | null>(null);
  const [loading, setLoading] = useState(Boolean(paymentId));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!paymentId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: PaymentRecord }>(
        `/payments/${encodeURIComponent(paymentId)}`,
      );
      setPayment(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load payment status");
    } finally {
      setLoading(false);
    }
  }, [paymentId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Payment result"
        title={cancelled ? "Payment cancelled" : "Payment not completed"}
        description="Your booking is not confirmed until a payment is verified by the server."
      />

      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950 shadow-sm sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-700">
          {cancelled ? "Checkout cancelled" : "Payment unsuccessful"}
        </p>
        <h2 className="mt-1 font-display text-3xl font-semibold text-navy-950">
          No ticket has been issued
        </h2>
        <p className="mt-2 text-sm text-amber-900">
          {cancelled
            ? "You cancelled the payment before it completed. You can try again while your seat hold is still active."
            : "The payment attempt did not succeed. If money was deducted, it will be reconciled or refunded according to policy."}
        </p>

        {error && (
          <div className="mt-4">
            <Notice tone="error">
              {error}{" "}
              <button type="button" className="font-semibold underline" onClick={() => void load()}>
                Retry
              </button>
            </Notice>
          </div>
        )}

        {loading ? (
          <div className="mt-4">
            <LoadingState label="Loading payment status..." />
          </div>
        ) : payment ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-white/70 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium text-navy-950">
                {formatMoney(payment.amount, payment.currency)} · {payment.transactionRef}
              </p>
              <PaymentStatusBadge status={payment.status} />
            </div>
            <p className="mt-2 text-xs text-navy-700">
              Payment status: {paymentStatusLabel(payment.status)}
              {payment.failureReason ? ` · ${payment.failureReason}` : ""}
            </p>
            {payment.booking && (
              <p className="mt-1 text-xs text-navy-700">
                Booking {payment.booking.bookingRef} · Journey{" "}
                {formatJourneyDate(payment.booking.journeyDate)} · Booking status{" "}
                <span className="capitalize">{payment.booking.status.replace("_", " ")}</span>
              </p>
            )}
          </div>
        ) : !paymentId ? (
          <p className="mt-4 text-sm text-amber-900">
            No payment reference was provided. Open your booking to check its status or retry
            payment.
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          {payment?.booking && (
            <Link
              href={`/dashboard/bookings/${payment.booking.id}`}
              className="rounded-md bg-navy-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-900"
            >
              Return to booking to retry
            </Link>
          )}
          {!payment?.booking && (
            <Link
              href="/dashboard/bookings"
              className="rounded-md bg-navy-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-900"
            >
              View my bookings
            </Link>
          )}
          {paymentId && (
            <Link
              href={`/dashboard/payments/${encodeURIComponent(paymentId)}`}
              className={secondaryButtonClass}
            >
              Payment details
            </Link>
          )}
          <Link href="/dashboard/payments" className={secondaryButtonClass}>
            Payment history
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function PaymentFailurePage() {
  return (
    <Suspense fallback={<LoadingState label="Loading payment result..." />}>
      <PaymentFailureContent />
    </Suspense>
  );
}
