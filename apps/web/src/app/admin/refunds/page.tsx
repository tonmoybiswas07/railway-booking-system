"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import {
  Field,
  Pager,
  Table,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";
import {
  EmptyState,
  LoadingState,
  Notice,
  PageHeading,
  PaymentStatusBadge,
  RefundStatusBadge,
} from "@/components/passenger-ui";
import {
  createIdempotencyKey,
  formatDateTime,
  formatJourneyDate,
  formatMoney,
  refundStatusLabel,
  type AdminRefundRecord,
  type PaginationMeta,
  type RefundRecordStatus,
} from "@/lib/passenger";

const STATUS_OPTIONS = [
  { value: "", label: "All refunds" },
  { value: "requested", label: "Requested" },
  { value: "processing", label: "Processing" },
  { value: "refunded", label: "Refunded" },
  { value: "failed", label: "Failed" },
];

function nextTransitions(status: RefundRecordStatus): RefundRecordStatus[] {
  if (status === "requested") return ["processing", "refunded", "failed"];
  if (status === "processing") return ["refunded", "failed"];
  return [];
}

function transitionLabel(status: RefundRecordStatus): string {
  if (status === "processing") return "Mark processing";
  if (status === "refunded") return "Mark refunded";
  if (status === "failed") return "Mark failed";
  return refundStatusLabel(status);
}

export default function AdminRefundsPage() {
  const [refunds, setRefunds] = useState<AdminRefundRecord[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [action, setAction] = useState<{
    refund: AdminRefundRecord;
    target: RefundRecordStatus;
  } | null>(null);
  const [providerRefundId, setProviderRefundId] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (status) params.set("status", status);
      const res = await apiFetch<{ data: AdminRefundRecord[]; meta: PaginationMeta }>(
        `/admin/refunds?${params.toString()}`,
      );
      setRefunds(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load refunds");
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    void load();
  }, [load]);

  function changeStatus(value: string) {
    setStatus(value);
    setPage(1);
  }

  function openAction(refund: AdminRefundRecord, target: RefundRecordStatus) {
    setAction({ refund, target });
    setProviderRefundId(refund.providerRefundId ?? "");
    setNote("");
    setActionError(null);
    setNotice(null);
  }

  async function submitAction() {
    if (!action) return;
    const trimmedNote = note.trim();
    if (trimmedNote && trimmedNote.length < 2) {
      setActionError("Note must be at least 2 characters if provided.");
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      const body: { status: RefundRecordStatus; providerRefundId?: string; note?: string } = {
        status: action.target,
      };
      if (action.target === "refunded" && providerRefundId.trim()) {
        body.providerRefundId = providerRefundId.trim();
      }
      if (trimmedNote) body.note = trimmedNote;
      const res = await apiFetch<{
        data: {
          refund: AdminRefundRecord;
          idempotent: boolean;
          bookingRefundStatus: string | null;
          paymentStatus: string | null;
        };
      }>(`/admin/refunds/${action.refund._id}`, {
        method: "PATCH",
        headers: { "Idempotency-Key": createIdempotencyKey() },
        body: JSON.stringify(body),
      });
      const data = res.data;
      setNotice(
        `Refund ${refundStatusLabel(data.refund.status).toLowerCase()}${
          data.bookingRefundStatus ? ` · booking refund ${data.bookingRefundStatus}` : ""
        }${data.paymentStatus ? ` · payment ${data.paymentStatus}` : ""}.`,
      );
      setAction(null);
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Unable to update refund");
    } finally {
      setSaving(false);
    }
  }

  const rows = refunds.map((refund) => {
    const transitions = nextTransitions(refund.status);
    const details = [
      refund.reason ? `Reason: ${refund.reason}` : null,
      refund.providerRefundId ? `Provider ref: ${refund.providerRefundId}` : null,
      refund.note ? `Note: ${refund.note}` : null,
      refund.processedAt ? `Processed: ${formatDateTime(refund.processedAt)}` : null,
      refund.failureReason ? `Failure: ${refund.failureReason}` : null,
    ].filter(Boolean);

    return [
      <div key="refund">
        <p className="font-medium text-navy-950">
          {refund.booking?.bookingRef ?? refund.bookingId}
        </p>
        <p className="mt-1 text-xs text-navy-700">
          Requested {formatDateTime(refund.createdAt)}
        </p>
        {refund.booking && (
          <p className="mt-1 text-xs text-navy-700">
            Journey {formatJourneyDate(refund.booking.journeyDate)}
          </p>
        )}
        {refund.booking && (
          <p className="mt-0.5 text-xs capitalize text-navy-700">
            Booking: {refund.booking.status.replace("_", " ")} · {refund.booking.paymentStatus}
          </p>
        )}
      </div>,
      refund.payment ? (
        <div key="payment">
          <p className="break-all text-xs font-medium text-navy-950">
            {refund.payment.transactionRef}
          </p>
          <p className="mt-1 text-xs capitalize text-navy-700">via {refund.payment.provider}</p>
          <div className="mt-1">
            <PaymentStatusBadge status={refund.payment.status} />
          </div>
        </div>
      ) : (
        <span key="payment" className="text-xs text-navy-700">
          No payment record
        </span>
      ),
      <span key="amount" className="whitespace-nowrap font-semibold text-navy-950">
        {formatMoney(refund.amount, refund.currency)}
      </span>,
      <div key="status">
        <RefundStatusBadge status={refund.status} />
        {refund.booking && (
          <p className="mt-1 text-xs text-navy-700">
            Booking refund: {refundStatusLabel(refund.booking.refundStatus)}
          </p>
        )}
      </div>,
      details.length > 0 ? (
        <ul key="details" className="max-w-[280px] space-y-1 text-xs text-navy-700">
          {details.map((line) => (
            <li key={String(line)} className="break-words">
              {line}
            </li>
          ))}
        </ul>
      ) : (
        <span key="details" className="text-xs text-navy-700">
          —
        </span>
      ),
      transitions.length > 0 ? (
        <div key="actions" className="flex min-w-[150px] flex-wrap gap-2">
          {transitions.map((target) => (
            <button
              key={target}
              type="button"
              className={
                target === "failed"
                  ? "rounded-md bg-red-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-red-800"
                  : target === "refunded"
                    ? "rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                    : "rounded-md bg-navy-950 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-navy-900"
              }
              onClick={() => openAction(refund, target)}
            >
              {transitionLabel(target)}
            </button>
          ))}
        </div>
      ) : (
        <span key="actions" className="text-xs text-navy-700">
          Final status
        </span>
      ),
    ];
  });

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Refunds"
        title="Refund tracking"
        description="Review passenger cancellation refund requests and keep refund, booking and payment statuses consistent."
      />

      <section className="rounded-2xl border border-[#E7E2DA] bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-[200px]">
            <Field label="Refund status">
              <select
                className={inputClass}
                value={status}
                onChange={(e) => changeStatus(e.target.value)}
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {status && (
            <button type="button" className={secondaryButtonClass} onClick={() => changeStatus("")}>
              Clear filter
            </button>
          )}
          <button
            type="button"
            className={`${secondaryButtonClass} sm:ml-auto`}
            onClick={() => void load()}
            disabled={loading}
          >
            Refresh
          </button>
          <span className="text-sm text-navy-700">
            {loading ? "Loading..." : `${meta.total} refund${meta.total === 1 ? "" : "s"}`}
          </span>
        </div>
      </section>

      {notice && <Notice tone="success">{notice}</Notice>}
      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      )}

      {loading ? (
        <LoadingState label="Loading refunds..." />
      ) : refunds.length === 0 ? (
        <EmptyState
          title={status ? "No refunds match this status" : "No refund requests yet"}
          description={
            status
              ? "Try another refund status or clear the filter."
              : "Refund requests created by eligible cancellations will appear here."
          }
        />
      ) : (
        <>
          <Table
            headers={["Refund / Booking", "Payment", "Amount", "Status", "Details", "Actions"]}
            rows={rows}
          />
          <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}

      {action && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="refund-action-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-coral-600">
              Refund update
            </p>
            <h2
              id="refund-action-title"
              className="mt-1 font-display text-2xl font-semibold text-navy-950"
            >
              {transitionLabel(action.target)}?
            </h2>
            <p className="mt-2 text-sm text-navy-700">
              {action.refund.booking?.bookingRef ?? action.refund.bookingId} ·{" "}
              {formatMoney(action.refund.amount, action.refund.currency)}
            </p>
            <p className="mt-1 text-xs text-navy-700">
              Current status: {refundStatusLabel(action.refund.status)}
              {action.target === "refunded"
                ? " · Marking refunded also updates the booking and paid payment to refunded."
                : ""}
            </p>

            {action.target === "refunded" && (
              <div className="mt-4">
                <Field label="Provider refund reference (optional)">
                  <input
                    className={inputClass}
                    value={providerRefundId}
                    maxLength={200}
                    placeholder="e.g. RF-123456"
                    onChange={(e) => setProviderRefundId(e.target.value)}
                  />
                </Field>
              </div>
            )}

            <div className="mt-4">
              <Field label="Note (optional)">
                <textarea
                  className={`${inputClass} min-h-[72px]`}
                  value={note}
                  maxLength={500}
                  placeholder={
                    action.target === "failed"
                      ? "Reason refund failed"
                      : "Internal or reconciliation note"
                  }
                  onChange={(e) => setNote(e.target.value)}
                />
              </Field>
            </div>

            {actionError && (
              <div className="mt-3">
                <Notice tone="error">{actionError}</Notice>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={saving}
                onClick={() => setAction(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-md bg-navy-950 px-4 py-2 text-sm font-medium text-white hover:bg-navy-900 disabled:opacity-60"
                disabled={saving}
                onClick={() => void submitAction()}
              >
                {saving ? "Updating..." : "Confirm update"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
