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
  formatDateTime,
  formatJourneyDate,
  formatMoney,
  paymentStatusLabel,
  type PaymentVerifyResult,
} from "@/lib/passenger";

function PaymentSuccessContent() {
  const searchParams = useSearchParams();
  const paymentId = searchParams.get("paymentId") ?? "";
  const valId = searchParams.get("val_id") ?? searchParams.get("valId") ?? undefined;
  const [result, setResult] = useState<PaymentVerifyResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const verify = useCallback(async () => {
    if (!paymentId) {
      setError("Missing payment reference. Return to your bookings to check the status.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: PaymentVerifyResult }>(
        `/payments/${encodeURIComponent(paymentId)}/verify`,
        {
          method: "POST",
          body: JSON.stringify(valId ? { valId } : {}),
        },
      );
      setResult(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to verify payment");
    } finally {
      setLoading(false);
    }
  }, [paymentId, valId]);

  useEffect(() => {
    void verify();
  }, [verify]);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Payment result"
        title="Payment confirmation"
        description="We check the payment server-side before confirming your booking and issuing your ticket."
      />

      {loading ? (
        <LoadingState label="Verifying payment with the server..." />
      ) : error ? (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void verify()}>
            Retry verification
          </button>
        </Notice>
      ) : result ? (
        <>
          {result.verified ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950 shadow-sm sm:p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">
                Payment verified
              </p>
              <h2 className="mt-1 font-display text-3xl font-semibold text-navy-950">
                Your booking is confirmed
              </h2>
              <p className="mt-2 text-sm text-emerald-900">
                {formatMoney(result.payment.amount, result.payment.currency)} paid · Transaction{" "}
                {result.payment.transactionRef}
                {result.payment.verifiedAt ? ` · Verified ${formatDateTime(result.payment.verifiedAt)}` : ""}
              </p>
              {result.booking && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-white/70 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium text-navy-950">
                      Booking {result.booking.bookingRef}
                    </p>
                    <PaymentStatusBadge status={result.payment.status} />
                  </div>
                  <p className="mt-1 text-xs text-navy-700">
                    Journey {formatJourneyDate(result.booking.journeyDate)} · Booking status{" "}
                    <span className="capitalize">{result.booking.status.replace("_", " ")}</span>
                  </p>
                </div>
              )}
              <div className="mt-5 flex flex-wrap gap-2">
                {result.booking && (
                  <Link
                    href={`/dashboard/bookings/${result.booking.id}`}
                    className="rounded-md bg-navy-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-900"
                  >
                    View booking &amp; e-ticket
                  </Link>
                )}
                <Link href="/dashboard/tickets" className={secondaryButtonClass}>
                  Open my tickets
                </Link>
                <Link href={`/dashboard/payments/${encodeURIComponent(paymentId)}`} className={secondaryButtonClass}>
                  Payment details
                </Link>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950 shadow-sm sm:p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-700">
                Not confirmed yet
              </p>
              <h2 className="mt-1 font-display text-3xl font-semibold text-navy-950">
                Payment is {paymentStatusLabel(result.payment.status).toLowerCase()}
              </h2>
              <p className="mt-2 text-sm text-amber-900">
                {result.payment.failureReason ||
                  "The payment could not be verified yet. Your booking has not been confirmed and no ticket has been issued."}
              </p>
              <p className="mt-2 break-all text-xs text-amber-900">
                Transaction reference: {result.payment.transactionRef} · Amount{" "}
                {formatMoney(result.payment.amount, result.payment.currency)}
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {result.booking && (
                  <Link
                    href={`/dashboard/bookings/${result.booking.id}`}
                    className="rounded-md bg-navy-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-900"
                  >
                    Return to booking
                  </Link>
                )}
                <Link href={`/dashboard/payments/${encodeURIComponent(paymentId)}`} className={secondaryButtonClass}>
                  Track payment status
                </Link>
                <button type="button" className={secondaryButtonClass} onClick={() => void verify()}>
                  Refresh verification
                </button>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading payment result..." />}>
      <PaymentSuccessContent />
    </Suspense>
  );
}
