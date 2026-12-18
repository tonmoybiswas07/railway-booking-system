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
  RefundStatusBadge,
} from "@/components/passenger-ui";
import {
  formatDateTime,
  formatJourneyDate,
  formatMoney,
  paymentStatusLabel,
  refundStatusLabel,
  type PaymentRecord,
} from "@/lib/passenger";

export default function PaymentStatusPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [payment, setPayment] = useState<PaymentRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const refund = payment?.refund ?? null;

  return (
    <div className="space-y-5">
      <Link href="/dashboard/payments" className="inline-flex text-sm font-medium text-coral-600 underline">
        ← Payment history
      </Link>

      <PageHeading
        eyebrow="Payment status"
        title={payment ? payment.transactionRef : "Payment details"}
        description="Track the server-verified status of this payment attempt and any refund progress."
        actions={
          <button type="button" className={secondaryButtonClass} onClick={() => void load()} disabled={loading}>
            Refresh
          </button>
        }
      />

      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      )}

      {loading && !payment ? (
        <LoadingState label="Loading payment status..." />
      ) : !payment ? (
        !error ? (
          <EmptyState
            title="Payment not found"
            description="This payment may be unavailable or belong to another account."
            actionHref="/dashboard/payments"
            actionLabel="Back to payments"
          />
        ) : null
      ) : (
        <>
          <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-coral-600">
                  Amount
                </p>
                <p className="mt-1 font-display text-3xl font-semibold text-navy-950">
                  {formatMoney(payment.amount, payment.currency)}
                </p>
                <p className="mt-1 text-sm text-navy-700">
                  Status: {paymentStatusLabel(payment.status)}
                </p>
              </div>
              <PaymentStatusBadge status={payment.status} />
            </div>

            <dl className="mt-5 grid gap-3 rounded-xl bg-ivory-50 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wide text-navy-700">Transaction reference</dt>
                <dd className="mt-1 break-all font-medium text-navy-950">{payment.transactionRef}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-navy-700">Provider</dt>
                <dd className="mt-1 font-medium capitalize text-navy-950">{payment.provider}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-navy-700">Started</dt>
                <dd className="mt-1 font-medium text-navy-950">{formatDateTime(payment.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-navy-700">Last updated</dt>
                <dd className="mt-1 font-medium text-navy-950">{formatDateTime(payment.updatedAt)}</dd>
              </div>
              {payment.verifiedAt && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-navy-700">Verified</dt>
                  <dd className="mt-1 font-medium text-navy-950">
                    {formatDateTime(payment.verifiedAt)}
                  </dd>
                </div>
              )}
              <div>
                <dt className="text-xs uppercase tracking-wide text-navy-700">Booking refund status</dt>
                <dd className="mt-1">
                  <RefundStatusBadge status={payment.refundStatus} />
                </dd>
              </div>
            </dl>

            {payment.failureReason && (
              <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">
                {payment.failureReason}
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-2">
              {payment.booking && (
                <Link
                  href={`/dashboard/bookings/${payment.booking.id}`}
                  className="rounded-md bg-navy-950 px-4 py-2.5 text-sm font-medium text-white hover:bg-navy-900"
                >
                  View booking
                </Link>
              )}
              {payment.status === "initiated" && payment.provider === "test" && (
                <Link
                  href={`/dashboard/payments/checkout/${payment._id}`}
                  className="rounded-md bg-coral-500 px-4 py-2.5 text-sm font-medium text-white hover:bg-coral-600"
                >
                  Open test checkout
                </Link>
              )}
              {payment.status === "initiated" &&
                payment.provider !== "test" &&
                payment.checkoutUrl &&
                /^https?:\/\//i.test(payment.checkoutUrl) && (
                  <a
                    href={payment.checkoutUrl}
                    className="rounded-md bg-coral-500 px-4 py-2.5 text-sm font-medium text-white hover:bg-coral-600"
                  >
                    Continue to payment gateway
                  </a>
                )}
              <Link href="/dashboard/payments" className={secondaryButtonClass}>
                All payments
              </Link>
            </div>
          </section>

          {payment.booking && (
            <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
              <h2 className="font-display text-xl font-semibold text-navy-950">Booking</h2>
              <p className="mt-2 text-sm text-navy-800">
                Reference{" "}
                <Link
                  href={`/dashboard/bookings/${payment.booking.id}`}
                  className="font-medium text-navy-950 underline decoration-[#D6DDE6] underline-offset-2 hover:text-coral-600"
                >
                  {payment.booking.bookingRef}
                </Link>
              </p>
              <p className="mt-1 text-xs text-navy-700">
                Journey {formatJourneyDate(payment.booking.journeyDate)} · Booking status{" "}
                <span className="capitalize">{payment.booking.status.replace("_", " ")}</span> ·
                Payment status {payment.booking.paymentStatus}
              </p>
            </section>
          )}

          <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-navy-950">Refund</h2>
              <RefundStatusBadge status={refund ? refund.status : payment.refundStatus} />
            </div>
            {refund ? (
              <>
                <dl className="mt-3 grid gap-3 rounded-xl bg-ivory-50 p-4 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-navy-700">Refund amount</dt>
                    <dd className="mt-1 font-medium text-navy-950">
                      {formatMoney(refund.amount, refund.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-navy-700">Requested</dt>
                    <dd className="mt-1 font-medium text-navy-950">
                      {formatDateTime(refund.createdAt)}
                    </dd>
                  </div>
                  {refund.providerRefundId && (
                    <div>
                      <dt className="text-xs uppercase tracking-wide text-navy-700">
                        Provider refund reference
                      </dt>
                      <dd className="mt-1 break-all font-medium text-navy-950">
                        {refund.providerRefundId}
                      </dd>
                    </div>
                  )}
                  {refund.processedAt && (
                    <div>
                      <dt className="text-xs uppercase tracking-wide text-navy-700">Processed</dt>
                      <dd className="mt-1 font-medium text-navy-950">
                        {formatDateTime(refund.processedAt)}
                      </dd>
                    </div>
                  )}
                </dl>
                {refund.reason && <p className="mt-3 text-sm text-navy-700">Reason: {refund.reason}</p>}
                {refund.note && <p className="mt-1 text-sm text-navy-700">Note: {refund.note}</p>}
                {refund.failureReason && (
                  <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                    {refund.failureReason}
                  </p>
                )}
              </>
            ) : (
              <p className="mt-2 text-sm text-navy-700">
                {payment.refundStatus === "not_requested"
                  ? "No refund has been requested for this payment."
                  : `Refund status: ${refundStatusLabel(payment.refundStatus)}.`}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
