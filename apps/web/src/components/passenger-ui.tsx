"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import {
  bookingStatusLabel,
  bookingStatusTone,
  paymentStatusLabel,
  paymentStatusTone,
  refundStatusLabel,
  refundStatusTone,
  ticketStatusLabel,
  type BadgeTone,
  type JourneyInfo,
} from "@/lib/passenger";
import { IconTrain } from "./icons";

const toneClasses: Record<BadgeTone, string> = {
  success: "bg-emerald-50 text-emerald-800 ring-emerald-200/80",
  warning: "bg-amber-50 text-amber-800 ring-amber-200/80",
  danger: "bg-red-50 text-red-700 ring-red-200/80",
  neutral: "bg-ivory-100 text-navy-700 ring-[#E2DBD0]",
  info: "bg-sky-50 text-sky-800 ring-sky-200/80",
};

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${toneClasses[tone]}`}
    >
      {children}
    </span>
  );
}

export function BookingStatusBadge({ status }: { status: string }) {
  return <Badge tone={bookingStatusTone(status)}>{bookingStatusLabel(status)}</Badge>;
}

export function PaymentStatusBadge({ status }: { status: string }) {
  return <Badge tone={paymentStatusTone(status)}>{paymentStatusLabel(status)}</Badge>;
}

export function RefundStatusBadge({ status }: { status: string }) {
  return <Badge tone={refundStatusTone(status)}>{refundStatusLabel(status)}</Badge>;
}

export function TicketStatusBadge({ status }: { status: string }) {
  const tone: BadgeTone = status === "active" ? "success" : status === "used" ? "info" : "danger";
  return <Badge tone={tone}>{ticketStatusLabel(status)}</Badge>;
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "success" | "error" | "info" | "warning";
  children: ReactNode;
}) {
  const classes =
    tone === "success"
      ? "border-emerald-200 bg-emerald-50/90 text-emerald-900"
      : tone === "error"
        ? "border-red-200 bg-red-50/90 text-red-800"
        : tone === "warning"
          ? "border-amber-200 bg-amber-50/90 text-amber-900"
          : "border-[#D6DDE6] bg-white text-navy-900";
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3 text-sm shadow-sm ${classes}`}
    >
      {children}
    </div>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-[#EAE3D8] pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.22em] text-coral-600">
          <span className="h-1.5 w-1.5 rounded-full bg-coral-500" aria-hidden="true" />
          {eyebrow}
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-navy-950 sm:text-4xl">
          {title}
        </h1>
        {description && <p className="mt-2 max-w-2xl text-sm leading-relaxed text-navy-700">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function LoadingState({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-[#E7E2DA] bg-white p-6 text-sm text-navy-700 shadow-card">
      <span
        aria-hidden="true"
        className="h-4 w-4 animate-spin rounded-full border-2 border-navy-700/20 border-t-coral-500"
      />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionHref,
  actionLabel,
}: {
  title: string;
  description?: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-[#D6DDE6] bg-white/80 p-10 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-ivory-100 text-navy-800">
        <IconTrain className="h-6 w-6" />
      </div>
      <p className="mt-4 font-display text-xl font-semibold text-navy-950">{title}</p>
      {description && <p className="mx-auto mt-2 max-w-md text-sm text-navy-700">{description}</p>}
      {actionHref && actionLabel && (
        <Link
          href={actionHref}
          className="mt-5 inline-flex rounded-lg bg-navy-950 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-navy-900"
        >
          {actionLabel}
        </Link>
      )}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  accent = false,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-5 shadow-card transition ${
        accent
          ? "border-navy-950 bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 text-ivory-50"
          : "border-[#E7E2DA] bg-white hover:border-[#D6CEC2]"
      }`}
    >
      <p
        className={`text-xs font-semibold uppercase tracking-[0.14em] ${
          accent ? "text-[#C9D3DF]" : "text-navy-700"
        }`}
      >
        {label}
      </p>
      <p className={`mt-2.5 font-display text-3xl font-semibold ${accent ? "text-white" : "text-navy-950"}`}>
        {value}
      </p>
      {hint && <p className={`mt-1.5 text-xs ${accent ? "text-[#C9D3DF]" : "text-navy-700"}`}>{hint}</p>}
    </div>
  );
}

export function JourneySummary({ journey }: { journey: JourneyInfo | null }) {
  if (!journey) {
    return <p className="text-sm text-navy-700">Journey details unavailable.</p>;
  }
  return (
    <div className="text-sm">
      <p className="font-semibold text-navy-950">
        {journey.train ? `${journey.train.trainNumber} · ${journey.train.name}` : "Train details unavailable"}
      </p>
      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-navy-800">
        <span className="font-medium">{journey.from.name}</span>
        <span className="rounded bg-ivory-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-navy-700">
          {journey.from.code}
        </span>
        <span className="text-coral-600" aria-hidden="true">
          →
        </span>
        <span className="font-medium">{journey.to.name}</span>
        <span className="rounded bg-ivory-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-navy-700">
          {journey.to.code}
        </span>
      </p>
      <p className="mt-1 text-xs text-navy-700">
        {journey.route?.name ? `${journey.route.name} · ` : ""}
        Dep {formatTimeSafe(journey.departureAt)} · Arr {formatTimeSafe(journey.arrivalAt)}
      </p>
    </div>
  );
}

function formatTimeSafe(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function SeatChips({
  seats,
}: {
  seats: Array<{ seatId?: string; _id?: string; coachCode: string; seatNumber: string; classCode: string }>;
}) {
  if (seats.length === 0) return <span className="text-sm text-navy-700">No seat details</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {seats.map((seat) => (
        <span
          key={seat.seatId ?? seat._id ?? `${seat.coachCode}-${seat.seatNumber}`}
          className="inline-flex items-center rounded-lg bg-ivory-100 px-2.5 py-1 text-xs font-semibold text-navy-950 ring-1 ring-inset ring-[#E2DBD0]"
        >
          {seat.coachCode}-{seat.seatNumber}
          <span className="ml-1.5 font-normal text-navy-700">({seat.classCode})</span>
        </span>
      ))}
    </span>
  );
}

export function ResponsiveTableShell({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#E7E2DA] bg-white shadow-card">
      {children}
    </div>
  );
}
