"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import QRCode from "qrcode";
import { apiFetch } from "@/lib/api";
import { secondaryButtonClass } from "@/components/admin-ui";
import {
  EmptyState,
  JourneySummary,
  LoadingState,
  Notice,
  SeatChips,
  TicketStatusBadge,
} from "@/components/passenger-ui";
import {
  formatDateTime,
  formatDuration,
  formatJourneyDate,
  formatMoney,
  formatTime,
  type TicketRecord,
} from "@/lib/passenger";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default function TicketDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [ticket, setTicket] = useState<TicketRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: TicketRecord }>(`/tickets/${params.id}`);
      setTicket(res.data);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) {
        router.push("/login");
        return;
      }
      setError(err.message || "Failed to load ticket");
    } finally {
      setLoading(false);
    }
  }, [params.id, router]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    setQrDataUrl(null);
    if (!ticket?.qrPayload) return;
    QRCode.toDataURL(ticket.qrPayload, {
      width: 260,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0F1E36", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ticket?.qrPayload]);

  function downloadTicket() {
    if (!ticket || !qrDataUrl) return;
    const journey = ticket.journey;
    const seats = ticket.seats.map((s) => `${s.coachCode}-${s.seatNumber} (${s.classCode})`).join(", ");
    const passengers = ticket.passengers.map((p) => p.fullName).join(", ");
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>E-ticket ${escapeHtml(ticket.ticketRef)}</title>
<style>
  body { font-family: Georgia, system-ui, sans-serif; color: #0F1E36; background: #FAF7F2; margin: 0; padding: 32px; }
  .ticket { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #E7E2DA; border-radius: 16px; padding: 28px; }
  .eyebrow { text-transform: uppercase; letter-spacing: 0.2em; font-size: 12px; color: #C94A3A; font-weight: 700; margin: 0; }
  h1 { margin: 6px 0 4px; font-size: 28px; }
  .muted { color: #2A3F5E; font-size: 13px; margin: 4px 0; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 20px; }
  .box { border: 1px solid #EFEAE3; border-radius: 12px; padding: 14px; }
  .qr { text-align: center; }
  .qr img { width: 220px; height: 220px; }
  .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #2A3F5E; margin: 0 0 4px; }
  .value { font-size: 15px; margin: 0; font-weight: 600; }
  @media print { body { background: #fff; padding: 0; } .ticket { border: none; } }
</style>
</head>
<body>
  <article class="ticket">
    <p class="eyebrow">RailLedger e-ticket</p>
    <h1>${escapeHtml(ticket.ticketRef)}</h1>
    <p class="muted">Booking reference: ${escapeHtml(ticket.booking?.bookingRef ?? ticket.bookingId)}</p>
    <p class="muted">Issued: ${escapeHtml(formatDateTime(ticket.issuedAt))}</p>
    <div class="grid">
      <div class="box">
        <p class="label">Journey</p>
        ${journey ? `<p class="value">${escapeHtml(journey.train ? `${journey.train.trainNumber} · ${journey.train.name}` : "Train")}</p>
        <p class="muted">${escapeHtml(journey.from.name)} (${escapeHtml(journey.from.code)}) → ${escapeHtml(journey.to.name)} (${escapeHtml(journey.to.code)})</p>
        <p class="muted">${escapeHtml(formatJourneyDate(journey.journeyDate))} · Departs ${escapeHtml(formatTime(journey.departureAt))} · Arrives ${escapeHtml(formatTime(journey.arrivalAt))} · ${escapeHtml(formatDuration(journey.durationMinutes))}</p>` : `<p class="muted">Journey details unavailable</p>`}
      </div>
      <div class="box">
        <p class="label">Seats &amp; passenger</p>
        <p class="value">${escapeHtml(seats || "—")}</p>
        <p class="muted">${escapeHtml(passengers || "—")}</p>
        <p class="muted">Fare: ${escapeHtml(formatMoney(ticket.booking?.totalAmountMinor ?? 0, ticket.booking?.currency ?? "BDT"))}</p>
      </div>
      <div class="box qr">
        <p class="label">QR verification</p>
        <img src="${qrDataUrl}" alt="Ticket QR code" />
        <p class="muted">Present this code to railway staff.</p>
      </div>
      <div class="box">
        <p class="label">Status</p>
        <p class="value">${escapeHtml(ticket.status)}</p>
        <p class="muted">Ticket holder name: ${escapeHtml(ticket.passengers[0]?.fullName ?? "Passenger")}</p>
        <p class="muted">This is a system-generated e-ticket.</p>
      </div>
    </div>
  </article>
</body>
</html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ticket-${ticket.ticketRef}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice("Ticket downloaded as a printable HTML file.");
  }

  const active = ticket?.status === "active" && Boolean(ticket?.qrPayload);

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard/tickets" className="text-sm font-medium text-coral-600 underline">
          ← My tickets
        </Link>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => void load()}
            disabled={loading}
          >
            Refresh
          </button>
          <button
            type="button"
            className="rounded-md bg-navy-950 px-4 py-2 text-sm font-medium text-white hover:bg-navy-900 disabled:opacity-50"
            disabled={!active}
            onClick={() => window.print()}
          >
            Print ticket
          </button>
          <button
            type="button"
            className="rounded-md bg-coral-500 px-4 py-2 text-sm font-medium text-white hover:bg-coral-600 disabled:opacity-50"
            disabled={!active || !qrDataUrl}
            onClick={downloadTicket}
          >
            Download ticket
          </button>
        </div>
      </div>

      {notice && (
        <div className="no-print">
          <Notice tone="success">{notice}</Notice>
        </div>
      )}
      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      )}

      {loading && !ticket ? (
        <LoadingState label="Loading ticket..." />
      ) : !ticket ? (
        !error ? <EmptyState title="Ticket not found" description="This ticket is unavailable." /> : null
      ) : (
        <>
          {!active && (
            <div className="no-print">
              <Notice tone="warning">
                This ticket is not active. It may belong to a cancelled or expired booking.
              </Notice>
            </div>
          )}
          <article className="print-ticket rounded-2xl border border-[#E7E2DA] bg-white p-6 shadow-sm sm:p-8">
            <div className="flex flex-col gap-3 border-b border-[#EFEAE3] pb-5 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-coral-600">
                  RailLedger e-ticket
                </p>
                <h1 className="mt-2 font-display text-3xl font-semibold text-navy-950">{ticket.ticketRef}</h1>
                <p className="mt-1 text-sm text-navy-700">
                  Booking {ticket.booking?.bookingRef ?? ticket.bookingId} · Issued {formatDateTime(ticket.issuedAt)}
                </p>
              </div>
              <TicketStatusBadge status={ticket.status} />
            </div>

            <div className="mt-6 grid gap-5 md:grid-cols-[1fr_260px]">
              <div className="space-y-5">
                <section>
                  <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">Journey</p>
                  <div className="mt-2">
                    <JourneySummary journey={ticket.journey} />
                  </div>
                  {ticket.journey ? (
                    <div className="mt-4 grid gap-3 rounded-xl bg-ivory-50 p-4 sm:grid-cols-3">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-navy-700">Date</p>
                        <p className="mt-1 font-medium text-navy-950">
                          {formatJourneyDate(ticket.journey.journeyDate)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs uppercase tracking-wide text-navy-700">Departure → Arrival</p>
                        <p className="mt-1 font-medium text-navy-950">
                          {formatTime(ticket.journey.departureAt)} → {formatTime(ticket.journey.arrivalAt)}
                        </p>
                        <p className="text-xs text-navy-700">{formatDuration(ticket.journey.durationMinutes)}</p>
                      </div>
                      <div>
                        <p className="text-xs uppercase tracking-wide text-navy-700">Fare</p>
                        <p className="mt-1 font-medium text-navy-950">
                          {formatMoney(ticket.booking?.totalAmountMinor ?? 0, ticket.booking?.currency ?? "BDT")}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-navy-700">Journey details unavailable.</p>
                  )}
                </section>

                <div className="grid gap-4 sm:grid-cols-2">
                  <section>
                    <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">Seats</p>
                    <div className="mt-2">
                      <SeatChips seats={ticket.seats} />
                    </div>
                  </section>
                  <section>
                    <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">Passenger</p>
                    {ticket.passengers.length > 0 ? (
                      <ul className="mt-2 space-y-1 text-sm text-navy-900">
                        {ticket.passengers.map((p, i) => (
                          <li key={p._id ?? i}>
                            <span className="font-medium">{p.fullName}</span>
                            {(p.age != null || p.gender) && (
                              <span className="text-navy-700">
                                {" "}
                                · {[p.age != null ? `Age ${p.age}` : null, p.gender].filter(Boolean).join(", ")}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-navy-700">Passenger details unavailable.</p>
                    )}
                  </section>
                </div>
              </div>

              <section className="rounded-2xl border border-[#E7E2DA] bg-ivory-50 p-4 text-center">
                <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">QR verification</p>
                <div className="mt-3 flex justify-center">
                  {qrDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={qrDataUrl}
                      alt={`QR code for ticket ${ticket.ticketRef}`}
                      width={220}
                      height={220}
                      className="rounded-xl border border-[#E7E2DA] bg-white"
                    />
                  ) : (
                    <div className="flex h-[220px] w-[220px] items-center justify-center rounded-xl border border-[#E7E2DA] bg-white text-xs text-navy-700">
                      {ticket.qrPayload ? "Generating QR..." : "QR unavailable"}
                    </div>
                  )}
                </div>
                <p className="mt-3 text-xs text-navy-700">
                  Present this QR code with a valid photo ID during ticket verification.
                </p>
              </section>
            </div>
          </article>
        </>
      )}
    </div>
  );
}
