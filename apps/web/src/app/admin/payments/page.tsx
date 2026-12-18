"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Field, Pager, Table, inputClass, secondaryButtonClass } from "@/components/admin-ui";
import {
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  PaymentStatusBadge,
  RefundStatusBadge,
} from "@/components/passenger-ui";
import { formatDateTime, formatJourneyDate, formatMoney } from "@/lib/passenger";
import {
  PAYMENT_STATUS_OPTIONS,
  type AdminPaymentRecord,
} from "@/lib/admin";
import type { PaginationMeta } from "@/lib/passenger";

export default function AdminPaymentsPage() {
  const [payments, setPayments] = useState<AdminPaymentRecord[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (status) params.set("status", status);
      if (q.trim()) params.set("q", q.trim());
      const res = await apiFetch<{ data: AdminPaymentRecord[]; meta: PaginationMeta }>(
        `/admin/payments?${params.toString()}`,
      );
      setPayments(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load payments");
    } finally {
      setLoading(false);
    }
  }, [page, status, q]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = Boolean(status || q.trim());

  function clearFilters() {
    setStatus("");
    setQ("");
    setPage(1);
  }

  const rows = payments.map((payment) => [
    <div key="transaction" className="min-w-[190px]">
      <p className="font-semibold text-navy-950">{payment.transactionRef}</p>
      <p className="mt-1 text-xs text-navy-700">
        Provider: {payment.provider}
        {payment.providerOrderId ? ` · Order ${payment.providerOrderId}` : ""}
      </p>
      <p className="mt-0.5 text-xs text-navy-700">{formatDateTime(payment.createdAt)}</p>
    </div>,
    <div key="booking" className="min-w-[140px] text-xs">
      {payment.booking ? (
        <>
          <Link
            href={`/admin/bookings/${payment.booking.id}`}
            className="font-semibold text-navy-950 hover:text-coral-600 hover:underline"
          >
            {payment.booking.bookingRef}
          </Link>
          <p className="mt-1 text-navy-700">Journey {formatJourneyDate(payment.booking.journeyDate)}</p>
        </>
      ) : (
        <span className="text-navy-700">Booking unavailable</span>
      )}
    </div>,
    <div key="customer" className="min-w-[170px] text-xs">
      {payment.customer ? (
        <>
          <p className="font-medium text-navy-950">{payment.customer.name}</p>
          <p className="text-navy-700">{payment.customer.email}</p>
          {payment.customer.phone && <p className="text-navy-700">{payment.customer.phone}</p>}
        </>
      ) : (
        <span className="text-navy-700">{payment.userId}</span>
      )}
    </div>,
    <span key="amount" className="whitespace-nowrap font-semibold text-navy-950">
      {formatMoney(payment.amount, payment.currency)}
    </span>,
    <div key="status" className="space-y-1">
      <PaymentStatusBadge status={payment.status} />
      {payment.verifiedAt && (
        <p className="text-[11px] text-navy-700">Verified {formatDateTime(payment.verifiedAt)}</p>
      )}
      {payment.failureReason && (
        <p className="max-w-[180px] text-[11px] text-red-700">Failure: {payment.failureReason}</p>
      )}
    </div>,
    <div key="refund" className="space-y-1">
      <RefundStatusBadge status={payment.refund?.status ?? payment.refundStatus} />
      {payment.refund && (
        <p className="max-w-[180px] text-[11px] text-navy-700">
          {formatMoney(payment.refund.amount, payment.refund.currency)}
          {payment.refund.providerRefundId ? ` · Ref ${payment.refund.providerRefundId}` : ""}
          {payment.refund.processedAt ? ` · ${formatDateTime(payment.refund.processedAt)}` : ""}
        </p>
      )}
      {payment.refund?.failureReason && (
        <p className="max-w-[180px] text-[11px] text-red-700">
          Refund failure: {payment.refund.failureReason}
        </p>
      )}
      {payment.refund && payment.refund.status !== "refunded" && payment.refund.status !== "failed" && (
        <Link
          href="/admin/refunds"
          className="inline-flex text-[11px] font-semibold text-coral-600 hover:underline"
        >
          Manage refund →
        </Link>
      )}
    </div>,
  ]);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Payments"
        title="Payment tracking"
        description="View payment attempts, verify failed or pending transactions and follow refund progress. Provider secrets and internal event fields are never displayed; payments are only marked paid through verified backend flows."
      />

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Search provider or transaction reference">
            <input
              className={inputClass}
              placeholder="Transaction, order or payment reference"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </Field>
          <Field label="Payment status">
            <select
              className={inputClass}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              {PAYMENT_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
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
            {loading ? "Loading..." : `${meta.total} payment${meta.total === 1 ? "" : "s"}`}
          </span>
        </div>
      </section>

      <Notice tone="info">
        Pending verification and failed payments require provider/server reconciliation. They cannot
        be manually marked successful here. Refund progress is managed under{" "}
        <Link href="/admin/refunds" className="font-semibold underline">
          Refunds
        </Link>
        .
      </Notice>

      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      )}

      {loading ? (
        <LoadingState label="Loading payments..." />
      ) : error ? null : payments.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No payments match these filters" : "No payments yet"}
          description={
            hasFilters
              ? "Try a different status or search reference."
              : "Payment attempts will appear here as passengers start checkout."
          }
        />
      ) : (
        <>
          <Table
            headers={["Transaction", "Booking", "Customer", "Amount", "Payment", "Refund"]}
            rows={rows}
          />
          <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}
    </div>
  );
}
