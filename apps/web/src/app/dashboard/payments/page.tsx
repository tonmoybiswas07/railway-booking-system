"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Pager, inputClass, secondaryButtonClass } from "@/components/admin-ui";
import {
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  PaymentStatusBadge,
  RefundStatusBadge,
  ResponsiveTableShell,
} from "@/components/passenger-ui";
import {
  formatDateTime,
  formatJourneyDate,
  formatMoney,
  paymentStatusLabel,
  type PaginationMeta,
  type PaymentRecord,
} from "@/lib/passenger";

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "initiated", label: "Initiated" },
  { value: "pending_verification", label: "Pending verification" },
  { value: "paid", label: "Paid" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "refunded", label: "Refunded" },
];

type PaymentListResponse = { data: PaymentRecord[]; meta: PaginationMeta };

export default function PaymentHistoryPage() {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (status) params.set("status", status);
      const res = await apiFetch<PaymentListResponse>(`/payments/me?${params.toString()}`);
      setPayments(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load payment history");
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  function changeStatus(value: string) {
    setStatus(value);
    setPage(1);
  }

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Payments"
        title="Payment history"
        description="Track your payment transactions, references and any refund progress on your bookings."
      />

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex flex-col gap-1 text-xs font-semibold uppercase tracking-wide text-navy-700">
            Payment status
            <select
              className={`${inputClass} min-w-[190px]`}
              value={status}
              onChange={(e) => changeStatus(e.target.value)}
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          {status && (
            <button type="button" className={secondaryButtonClass} onClick={() => changeStatus("")}>
              Clear filter
            </button>
          )}
          <span className="ml-auto text-sm text-navy-700">
            {loading ? "Loading..." : `${meta.total} transaction${meta.total === 1 ? "" : "s"}`}
          </span>
        </div>
      </section>

      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => setRefreshKey((k) => k + 1)}>
            Retry
          </button>
        </Notice>
      )}

      {loading ? (
        <LoadingState label="Loading payment history..." />
      ) : payments.length === 0 ? (
        <EmptyState
          title={status ? "No payments match this status" : "No payment transactions yet"}
          description={
            status
              ? "Try another payment status or clear the filter."
              : "Payment transactions will appear here once payment processing is available for your bookings."
          }
          actionHref={status ? undefined : "/dashboard/bookings"}
          actionLabel={status ? undefined : "View my bookings"}
        />
      ) : (
        <>
          <div className="grid gap-4 md:hidden">
            {payments.map((payment) => (
              <article key={payment._id} className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-navy-700">Transaction</p>
                    <Link
                      href={`/dashboard/payments/${payment._id}`}
                      className="mt-1 block break-all font-medium text-navy-950 underline decoration-[#D6DDE6] underline-offset-2 hover:text-coral-600"
                    >
                      {payment.transactionRef}
                    </Link>
                    <p className="text-xs capitalize text-navy-700">{payment.provider}</p>
                  </div>
                  <PaymentStatusBadge status={payment.status} />
                </div>
                <dl className="mt-3 space-y-1.5 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="text-navy-700">Amount</dt>
                    <dd className="font-semibold text-navy-950">{formatMoney(payment.amount, payment.currency)}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-navy-700">Booking</dt>
                    <dd className="text-right font-medium text-navy-900">
                      {payment.booking ? payment.booking.bookingRef : "—"}
                      {payment.booking && (
                        <span className="block text-xs font-normal text-navy-700">
                          {formatJourneyDate(payment.booking.journeyDate)}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-navy-700">Refund status</dt>
                    <dd className="text-right">
                      <RefundStatusBadge status={payment.refundStatus} />
                      {payment.refund && (
                        <span className="mt-1 block text-xs font-normal text-navy-700">
                          {formatMoney(payment.refund.amount, payment.refund.currency)}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-navy-700">Date</dt>
                    <dd className="text-navy-900">{formatDateTime(payment.createdAt)}</dd>
                  </div>
                </dl>
                {payment.failureReason && (
                  <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-700">{payment.failureReason}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-3">
                  {payment.booking && (
                    <Link
                      href={`/dashboard/bookings/${payment.booking.id}`}
                      className="text-sm font-medium text-coral-600 underline"
                    >
                      View booking
                    </Link>
                  )}
                  <Link
                    href={`/dashboard/payments/${payment._id}`}
                    className="text-sm font-medium text-coral-600 underline"
                  >
                    View payment status
                  </Link>
                </div>
              </article>
            ))}
          </div>

          <div className="hidden md:block">
            <ResponsiveTableShell>
              <table className="min-w-full text-left text-sm">
                <thead className="bg-ivory-100 text-xs uppercase tracking-wide text-navy-700">
                  <tr>
                    <th className="px-4 py-3">Transaction reference</th>
                    <th className="px-4 py-3">Booking</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Payment status</th>
                    <th className="px-4 py-3">Refund status</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEAE3]">
                  {payments.map((payment) => (
                    <tr key={payment._id} className="align-top hover:bg-ivory-50/60">
                      <td className="px-4 py-3">
                        <Link
                          href={`/dashboard/payments/${payment._id}`}
                          className="font-medium text-navy-950 underline decoration-[#D6DDE6] underline-offset-2 hover:text-coral-600"
                        >
                          {payment.transactionRef}
                        </Link>
                        <p className="mt-1 text-xs capitalize text-navy-700">via {payment.provider}</p>
                      </td>
                      <td className="px-4 py-3">
                        {payment.booking ? (
                          <>
                            <Link
                              href={`/dashboard/bookings/${payment.booking.id}`}
                              className="font-medium text-navy-950 underline decoration-[#D6DDE6] underline-offset-2 hover:text-coral-600"
                            >
                              {payment.booking.bookingRef}
                            </Link>
                            <p className="mt-1 text-xs text-navy-700">
                              Journey {formatJourneyDate(payment.booking.journeyDate)}
                            </p>
                            <p className="mt-0.5 text-xs text-navy-700">
                              Booking: {payment.booking.status.replace("_", " ")}
                            </p>
                          </>
                        ) : (
                          <span className="text-navy-700">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-navy-900">
                        {formatMoney(payment.amount, payment.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <PaymentStatusBadge status={payment.status} />
                        <p className="mt-1 text-xs text-navy-700">{paymentStatusLabel(payment.status)}</p>
                        {payment.failureReason && (
                          <p className="mt-1 max-w-[200px] text-xs text-red-700">{payment.failureReason}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <RefundStatusBadge status={payment.refundStatus} />
                        {payment.refund && (
                          <p className="mt-1 text-xs text-navy-700">
                            {formatMoney(payment.refund.amount, payment.refund.currency)}
                            {payment.refund.providerRefundId
                              ? ` · Ref ${payment.refund.providerRefundId}`
                              : ""}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-navy-900">
                        {formatDateTime(payment.createdAt)}
                        {payment.verifiedAt && (
                          <p className="mt-1 text-xs text-navy-700">
                            Verified {formatDateTime(payment.verifiedAt)}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <Link
                          href={`/dashboard/payments/${payment._id}`}
                          className="text-sm font-medium text-coral-600 underline"
                        >
                          View status
                        </Link>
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
    </div>
  );
}
