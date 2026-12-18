"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Card, Field, buttonClass, inputClass, secondaryButtonClass } from "@/components/admin-ui";
import {
  JourneySummary,
  Notice,
  PageHeading,
  SeatChips,
  TicketStatusBadge,
} from "@/components/passenger-ui";
import { IconQr, IconShieldCheck } from "@/components/icons";
import { formatDateTime, formatJourneyDate, type BookingPassenger, type BookingSeat, type JourneyInfo } from "@/lib/passenger";

type VerifyResult = {
  valid: boolean;
  code: string;
  message?: string;
  verificationMethod?: "qr" | "reference";
  verifiedAt?: string;
  ticket?: {
    ticketRef: string;
    status: string;
    bookingStatus?: string;
    issuedAt?: string;
    booking?: {
      id: string;
      bookingRef: string;
      status: string;
      journeyDate: string;
    };
    journey?: JourneyInfo | null;
    seats?: BookingSeat[];
    passengers?: BookingPassenger[];
  };
};

export default function AdminVerifyTicketPage() {
  const [mode, setMode] = useState<"qr" | "reference">("qr");
  const [qrPayload, setQrPayload] = useState("");
  const [ticketRef, setTicketRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerifyResult | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);

    const payload =
      mode === "qr"
        ? { qrPayload: qrPayload.trim() }
        : { ticketRef: ticketRef.trim().toUpperCase() };

    if (mode === "qr" && payload.qrPayload && payload.qrPayload.length < 10) {
      setError("QR payload must be at least 10 characters (e.g. RLT1:TKT-...:<sig>).");
      return;
    }
    if (mode === "reference" && (!payload.ticketRef || !/^TKT-\d{8}-[A-F0-9]{8}$/.test(payload.ticketRef))) {
      setError("Ticket reference must match TKT-YYYYMMDD-XXXXXXXX.");
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch<{ data: VerifyResult }>("/tickets/verify", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setResult(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="Gate inspection"
        title="Verify e-ticket"
        description="Validate a passenger's signed RLT1 QR payload or ticket reference against live booking and ticket status."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card
          title="Ticket lookup"
          description="Choose QR payload verification for cryptographic signature checks, or ticket reference lookup."
        >
          <div className="mb-4 inline-flex rounded-xl border border-[#E7E2DA] bg-ivory-50 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("qr");
                setError(null);
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                mode === "qr" ? "bg-navy-950 text-white shadow-sm" : "text-navy-700 hover:text-navy-950"
              }`}
            >
              Signed QR payload
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("reference");
                setError(null);
              }}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                mode === "reference"
                  ? "bg-navy-950 text-white shadow-sm"
                  : "text-navy-700 hover:text-navy-950"
              }`}
            >
              Ticket reference
            </button>
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            {mode === "qr" ? (
              <Field label="QR payload (RLT1:...)">
                <textarea
                  className={`${inputClass} min-h-[110px] font-mono text-xs`}
                  placeholder="RLT1:TKT-20261218-AB12CD34:0123456789abcdef0123456789abcdef"
                  value={qrPayload}
                  onChange={(e) => setQrPayload(e.target.value)}
                  required
                />
              </Field>
            ) : (
              <Field label="Ticket reference">
                <input
                  className={`${inputClass} font-mono uppercase`}
                  placeholder="TKT-20261218-AB12CD34"
                  value={ticketRef}
                  onChange={(e) => setTicketRef(e.target.value)}
                  required
                />
              </Field>
            )}

            {error && <Notice tone="error">{error}</Notice>}

            <div className="flex flex-wrap gap-2">
              <button type="submit" className={buttonClass} disabled={busy}>
                <IconQr className="h-4 w-4" />
                {busy ? "Verifying..." : "Verify ticket"}
              </button>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => {
                  setQrPayload("");
                  setTicketRef("");
                  setResult(null);
                  setError(null);
                }}
              >
                Clear
              </button>
            </div>
          </form>
        </Card>

        <Card title="Verification result" description="Live server validation output.">
          {!result ? (
            <div className="rounded-xl border border-dashed border-[#D6DDE6] bg-ivory-50/70 p-8 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-white text-navy-800 shadow-sm">
                <IconShieldCheck className="h-5 w-5" />
              </div>
              <p className="mt-3 font-display text-lg font-semibold text-navy-950">
                Awaiting verification
              </p>
              <p className="mt-1 text-xs text-navy-700">
                Submit a scanned QR payload or ticket reference to inspect boarding validity.
              </p>
            </div>
          ) : result.valid && result.ticket ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">
                    Valid boarding pass
                  </span>
                  <TicketStatusBadge status={result.ticket.status} />
                </div>
                <p className="mt-1.5 font-mono text-xl font-bold">{result.ticket.ticketRef}</p>
                {result.verifiedAt && (
                  <p className="mt-1 text-xs text-emerald-800">
                    Verified via {result.verificationMethod?.toUpperCase()} at{" "}
                    {formatDateTime(result.verifiedAt)}
                  </p>
                )}
              </div>

              {result.ticket.booking && (
                <div className="rounded-xl bg-ivory-50 p-4 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-navy-950">
                      Booking {result.ticket.booking.bookingRef}
                    </span>
                    <Link
                      href={`/admin/bookings/${result.ticket.booking.id}`}
                      className="text-xs font-semibold text-coral-600 hover:underline"
                    >
                      Open booking →
                    </Link>
                  </div>
                  <p className="mt-1 text-xs text-navy-700">
                    Journey {formatJourneyDate(result.ticket.booking.journeyDate)}
                  </p>
                </div>
              )}

              {result.ticket.journey && (
                <div className="rounded-xl border border-[#EFEAE3] p-4">
                  <JourneySummary journey={result.ticket.journey} />
                </div>
              )}

              {result.ticket.seats && result.ticket.seats.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-navy-700">
                    Seats
                  </p>
                  <SeatChips seats={result.ticket.seats} />
                </div>
              )}

              {result.ticket.passengers && result.ticket.passengers.length > 0 && (
                <div>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-navy-700">
                    Passengers
                  </p>
                  <ul className="space-y-1 text-sm text-navy-900">
                    {result.ticket.passengers.map((p, i) => (
                      <li key={p._id ?? i} className="rounded-lg bg-ivory-50 px-3 py-2">
                        <span className="font-medium">{p.fullName}</span>
                        {p.phone && <span className="text-xs text-navy-700"> · {p.phone}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-red-700">
                Verification failed · {result.code}
              </p>
              <p className="mt-1.5 text-sm font-medium">
                {result.message ?? "Ticket could not be verified."}
              </p>
              {result.ticket && (
                <p className="mt-2 font-mono text-xs">
                  Ref: {result.ticket.ticketRef} · Ticket: {result.ticket.status} · Booking:{" "}
                  {result.ticket.bookingStatus ?? "—"}
                </p>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
