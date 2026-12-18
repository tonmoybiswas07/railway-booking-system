"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { secondaryButtonClass } from "@/components/admin-ui";
import {
  EmptyState,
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
  type PaymentRecord,
  type PaymentSimulateOutcome,
  type PaymentSimulateResult,
} from "@/lib/passenger";

const SIMULATIONS: Array<{
  outcome: PaymentSimulateOutcome;
  label: string;
  description: string;
  className: string;
}> = [
  {
    outcome: "success",
    label: "Simulate successful payment",
    description: "Sends a server-signed test success event through the real webhook pipeline.",
    className: "bg-emerald-700 text-white hover:bg-emerald-800",
  },
  {
    outcome: "failed",
    label: "Simulate failed payment",
    description: "Closes this attempt as failed without confirming the booking.",
    className: "bg-red-700 text-white hover:bg-red-800",
  },
  {
    outcome: "cancelled",
    label: "Simulate cancelled payment",
    description: "Marks the attempt cancelled and leaves the booking unconfirmed.",
    className: "border border-[#D6DDE6] text-navy-900 hover:bg-ivory-100",
  },
  {
    outcome: "amount_mismatch",
    label: "Simulate amount mismatch",
    description: "Routes the attempt to pending verification for manual reconciliation.",
    className: "border border-[#D6DDE6] text-navy-900 hover:bg-ivory-100",
  },
];

export default function PaymentCheckoutPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [payment, setPayment] = useState<PaymentRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "warning" | "info"; text: string } | null>(
    null,
  );
  const [simulating, setSimulating] = useState<PaymentSimulateOutcome | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: PaymentRecord }>(`/payments/${params.id}`);
      setPayment(res.data);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) {
        router.push("/login");
        return;
      }
      setError(err.message || "Failed to load payment");
    } finally {
      setLoading(false);
    }
  }, [params.id, router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function simulate(outcome: PaymentSimulateOutcome) {
    setSimulating(outcome);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ data: PaymentSimulateResult }>(
        `/payments/${params.id}/simulate`,
        {
          method: "POST",
          body: JSON.stringify({ outcome }),
        },
      );
      const result = res.data;
      if (result.outcome === "confirmed") {
        router.push(`/dashboard/payments/success?paymentId=${encodeURIComponent(params.id)}`);
        return;
      }
      if (result.outcome === "failed" || result.outcome === "cancelled") {
        router.push(`/dashboard/payments/failure?paymentId=${encodeURIComponent(params.id)}`);
        return;
      }
      setNotice({
        tone: "warning",
        text: "Payment is pending manual verification and the booking is not confirmed yet.",
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Simulation failed");
    } finally {
      setSimulating(null);
    }
  }

  const canSimulate =
    payment?.provider === "test" &&
    (payment.status === "initiated" || payment.status === "pending_verification");

  return (
    <div className="space-y-5">
      <Link
        href={
          payment?.booking
            ? `/dashboard/bookings/${payment.booking.id}`
            : "/dashboard/bookings"
        }
        className="inline-flex text-sm font-medium text-coral-600 underline"
      >
        ← Back to booking
      </Link>

      <PageHeading
        eyebrow="Secure checkout"
        title="Complete your payment"
        description="Payment status is confirmed only after server-side verification. Never trust a browser-reported result."
      />

      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      )}

      {loading && !payment ? (
        <LoadingState label="Loading checkout..." />
      ) : !payment ? (
        !error ? (
          <EmptyState
            title="Payment not found"
            description="This payment attempt may be unavailable or belong to another account."
          />
        ) : null
      ) : (
        <>
          <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-coral-600">
                  Payment attempt
                </p>
                <h2 className="mt-1 font-display text-3xl font-semibold text-navy-950">
                  {formatMoney(payment.amount, payment.currency)}
                </h2>
                <p className="mt-2 text-sm text-navy-700">
                  {payment.booking
                    ? `Booking ${payment.booking.bookingRef} · Journey ${formatJourneyDate(payment.booking.journeyDate)}`
                    : "Booking details unavailable"}
                </p>
                <p className="mt-1 break-all text-xs text-navy-700">
                  Transaction reference: {payment.transactionRef} · Provider:{" "}
                  <span className="capitalize">{payment.provider}</span>
                </p>
              </div>
              <PaymentStatusBadge status={payment.status} />
            </div>

            <dl className="mt-5 grid gap-3 rounded-xl bg-ivory-50 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wide text-navy-700">Payment status</dt>
                <dd className="mt-1 font-medium text-navy-950">
                  {paymentStatusLabel(payment.status)}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-navy-700">Started</dt>
                <dd className="mt-1 font-medium text-navy-950">
                  {formatDateTime(payment.createdAt)}
                </dd>
              </div>
              {payment.booking && (
                <>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-navy-700">Booking status</dt>
                    <dd className="mt-1 font-medium capitalize text-navy-950">
                      {payment.booking.status.replace("_", " ")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-navy-700">Booking payment</dt>
                    <dd className="mt-1 font-medium capitalize text-navy-950">
                      {payment.booking.paymentStatus}
                    </dd>
                  </div>
                </>
              )}
            </dl>

            {payment.failureReason && (
              <div className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 ring-1 ring-inset ring-red-200">
                {payment.failureReason}
              </div>
            )}

            {payment.status === "paid" && (
              <div className="mt-5 space-y-3">
                <Notice tone="success">
                  This payment is verified and paid. Your booking confirmation is ready.
                </Notice>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href={`/dashboard/payments/success?paymentId=${payment._id}`}
                    className="rounded-md bg-navy-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-900"
                  >
                    View confirmation
                  </Link>
                  {payment.booking && (
                    <Link href={`/dashboard/bookings/${payment.booking.id}`} className={secondaryButtonClass}>
                      View booking
                    </Link>
                  )}
                </div>
              </div>
            )}

            {(payment.status === "failed" ||
              payment.status === "cancelled" ||
              payment.status === "refunded") && (
              <div className="mt-5 space-y-3">
                <Notice tone="warning">
                  This payment attempt is {paymentStatusLabel(payment.status).toLowerCase()} and did
                  not confirm the booking.
                </Notice>
                <div className="flex flex-wrap gap-2">
                  {payment.booking && (
                    <Link href={`/dashboard/bookings/${payment.booking.id}`} className={secondaryButtonClass}>
                      Return to booking
                    </Link>
                  )}
                  <Link href={`/dashboard/payments/${payment._id}`} className={secondaryButtonClass}>
                    View payment status
                  </Link>
                </div>
              </div>
            )}

            {payment.status === "pending_verification" && (
              <div className="mt-5 space-y-3">
                <Notice tone="warning">
                  Payment is pending manual verification. The booking remains unconfirmed until
                  railway staff reconcile this transaction.
                </Notice>
                <Link href={`/dashboard/payments/${payment._id}`} className={secondaryButtonClass}>
                  Track payment status
                </Link>
              </div>
            )}

            {payment.status === "initiated" && payment.provider !== "test" && (
              <div className="mt-5 space-y-3">
                {payment.checkoutUrl ? (
                  <a
                    href={payment.checkoutUrl}
                    className="inline-flex rounded-md bg-coral-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-coral-600"
                  >
                    Continue to payment gateway
                  </a>
                ) : (
                  <Notice tone="warning">
                    The payment provider did not return a checkout link. Refresh or start payment
                    again from your booking.
                  </Notice>
                )}
                <p className="text-xs text-navy-700">
                  You will be redirected to the approved payment provider. After completing payment,
                  the server verifies the transaction before confirming your booking.
                </p>
                <button type="button" className={secondaryButtonClass} onClick={() => void load()}>
                  Refresh status
                </button>
              </div>
            )}

            {canSimulate && payment.status === "initiated" && (
              <div className="mt-6 rounded-2xl border border-dashed border-[#D6DDE6] bg-ivory-50 p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-coral-600">
                  Sandbox / test provider
                </p>
                <h3 className="mt-1 font-display text-xl font-semibold text-navy-950">
                  Simulate payment result
                </h3>
                <p className="mt-1 text-sm text-navy-700">
                  No real money is moved. Simulations are signed on the server and processed through
                  the same webhook verification path used by real providers.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {SIMULATIONS.map((item) => (
                    <button
                      key={item.outcome}
                      type="button"
                      disabled={simulating !== null}
                      onClick={() => void simulate(item.outcome)}
                      className={`rounded-xl px-4 py-3 text-left text-sm font-medium disabled:opacity-60 ${item.className}`}
                    >
                      <span className="block">
                        {simulating === item.outcome ? "Processing..." : item.label}
                      </span>
                      <span className="mt-1 block text-xs font-normal opacity-80">
                        {item.description}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
