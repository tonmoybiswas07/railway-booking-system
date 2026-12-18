"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import QRCode from "qrcode";
import { apiFetch } from "@/lib/api";
import { secondaryButtonClass } from "@/components/admin-ui";
import {
  EmptyState,
  LoadingState,
  Notice,
  SeatChips,
  TicketStatusBadge,
} from "@/components/passenger-ui";
import { IconClock, IconQr, IconTicket, IconTrain } from "@/components/icons";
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
      color: { dark: "#0B172A", light: "#FFFFFF" },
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
  body { font-family: Georgia, system-ui, sans-serif; color: #0B172A; background: #FAF7F2; margin: 0; padding: 32px; }
  .ticket { max-width: 740px; margin: 0 auto; background: #fff; border: 1px solid #E7E2DA; border-radius: 18px; overflow: hidden; }
  .banner { background: #0B172A; color: #fff; padding: 22px 28px; }
  .eyebrow { text-transform: uppercase; letter-spacing: 0.2em; font-size: 11px; color: #E85D4A; font-weight: 700; margin: 0; }
  h1 { margin: 6px 0 4px; font-size: 28px; }
  .banner-sub { color: #C9D3DF; font-size: 13px; margin: 0; }
  .body { padding: 24px 28px; }
  .muted { color: #2E466B; font-size: 13px; margin: 4px 0; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 16px; }
  .box { border: 1px solid #EFEAE3; border-radius: 12px; padding: 14px; background: #FAF7F2; }
  .qr { text-align: center; background: #fff; }
  .qr img { width: 220px; height: 220px; }
  .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #2E466B; margin: 0 0 4px; }
  .value { font-size: 15px; margin: 0; font-weight: 600; }
  @media print { body { background: #fff; padding: 0; } .ticket { border: 1px solid #0B172A; } }
</style>
</head>
<body>
  <article class="ticket">
    <div class="banner">
      <p class="eyebrow">RailLedger Boarding Pass</p>
      <h1>${escapeHtml(ticket.ticketRef)}</h1>
      <p class="banner-sub">Booking ${escapeHtml(ticket.booking?.bookingRef ?? ticket.bookingId)} · Issued ${escapeHtml(formatDateTime(ticket.issuedAt))}</p>
    </div>
    <div class="body">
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
          <p class="muted">Ticket holder: ${escapeHtml(ticket.passengers[0]?.fullName ?? "Passenger")}</p>
          <p class="muted">System-generated RailLedger e-ticket.</p>
        </div>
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
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link href="/dashboard/tickets" className="text-sm font-semibold text-coral-600 hover:underline">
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
            className="rounded-lg bg-navy-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-navy-900 disabled:opacity-50"
            disabled={!active}
            onClick={() => window.print()}
          >
            Print ticket
          </button>
          <button
            type="button"
            className="rounded-lg bg-coral-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-coral-600 disabled:opacity-50"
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
        <LoadingState label="Loading boarding pass..." />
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

          <article className="print-ticket overflow-hidden rounded-3xl border border-[#E7E2DA] bg-white shadow-elevated">
            <div className="railway-grid-bg bg-navy-950 px-6 py-5 text-white sm:px-8">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.22em] text-coral-500">
                    <IconTicket className="h-4 w-4" />
                    RailLedger Boarding Pass
                  </p>
                  <h1 className="mt-1.5 font-mono text-2xl font-bold tracking-wide text-white sm:text-3xl">
                    {ticket.ticketRef}
                  </h1>
                  <p className="mt-1 text-xs text-[#C9D3DF]">
                    Booking {ticket.booking?.bookingRef ?? ticket.bookingId} · Issued{" "}
                    {formatDateTime(ticket.issuedAt)}
                  </p>
                </div>
                <TicketStatusBadge status={ticket.status} />
              </div>
            </div>

            <div className="grid md:grid-cols-[1fr_290px]">
              <div className="space-y-6 p-6 sm:p-8">
                {ticket.journey ? (
                  <section>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-semibold text-navy-950">
                        <IconTrain className="h-4 w-4 text-coral-600" />
                        {ticket.journey.train
                          ? `${ticket.journey.train.trainNumber} · ${ticket.journey.train.name}`
                          : "Train details unavailable"}
                      </span>
                      <span className="rounded-full bg-ivory-100 px-3 py-1 text-xs font-semibold text-navy-800">
                        {formatJourneyDate(ticket.journey.journeyDate)}
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-4 rounded-2xl border border-[#EFEAE3] bg-ivory-50 p-4 sm:p-5">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-coral-600">
                          Departure
                        </p>
                        <p className="mt-1 font-display text-3xl font-semibold text-navy-950">
                          {formatTime(ticket.journey.departureAt)}
                        </p>
                        <p className="mt-1 text-sm font-semibold text-navy-900">
                          {ticket.journey.from.name}
                        </p>
                        <p className="font-mono text-xs text-navy-700">{ticket.journey.from.code}</p>
                      </div>

                      <div className="flex flex-col items-center text-center">
                        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-navy-800 ring-1 ring-[#E7E2DA]">
                          <IconClock className="h-3.5 w-3.5 text-coral-600" />
                          {formatDuration(ticket.journey.durationMinutes)}
                        </span>
                        <div className="mt-2 flex w-16 items-center">
                          <span className="h-1.5 w-1.5 rounded-full bg-coral-500" />
                          <span className="h-px flex-1 border-t border-dashed border-navy-500/40" />
                          <span className="h-1.5 w-1.5 rounded-full bg-navy-950" />
                        </div>
                      </div>

                      <div className="text-right">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-coral-600">
                          Arrival
                        </p>
                        <p className="mt-1 font-display text-3xl font-semibold text-navy-950">
                          {formatTime(ticket.journey.arrivalAt)}
                        </p>
                        <p className="mt-1 text-sm font-semibold text-navy-900">
                          {ticket.journey.to.name}
                        </p>
                        <p className="font-mono text-xs text-navy-700">{ticket.journey.to.code}</p>
                      </div>
                    </div>
                  </section>
                ) : (
                  <p className="text-sm text-navy-700">Journey details unavailable.</p>
                )}

                <div className="grid gap-5 border-t border-[#EFEAE3] pt-5 sm:grid-cols-3">
                  <section className="sm:col-span-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-navy-700">
                      Assigned seats
                    </p>
                    <div className="mt-2">
                      <SeatChips seats={ticket.seats} />
                    </div>
                  </section>
                  <section>
                    <p className="text-xs font-semibold uppercase tracking-wider text-navy-700">
                      Total fare
                    </p>
                    <p className="mt-2 font-display text-2xl font-semibold text-navy-950">
                      {formatMoney(ticket.booking?.totalAmountMinor ?? 0, ticket.booking?.currency ?? "BDT")}
                    </p>
                  </section>
                </div>

                <section className="border-t border-[#EFEAE3] pt-5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-navy-700">
                    Passenger details
                  </p>
                  {ticket.passengers.length > 0 ? (
                    <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
                      {ticket.passengers.map((p, i) => (
                        <li key={p._id ?? i} className="rounded-xl bg-ivory-50 px-3.5 py-2.5 text-sm">
                          <p className="font-semibold text-navy-950">{p.fullName}</p>
                          {(p.age != null || p.gender || p.phone) && (
                            <p className="mt-0.5 text-xs text-navy-700">
                              {[p.phone, p.age != null ? `Age ${p.age}` : null, p.gender]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-navy-700">Passenger details unavailable.</p>
                  )}
                </section>
              </div>

              <aside className="flex flex-col items-center justify-center border-t border-dashed border-[#D6DDE6] bg-ivory-50/70 p-6 text-center md:border-l md:border-t-0">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-navy-800">
                  <IconQr className="h-4 w-4 text-coral-600" />
                  Gate verification
                </p>
                <div className="mt-4 rounded-2xl border border-[#E7E2DA] bg-white p-3 shadow-sm">
                  {qrDataUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={qrDataUrl}
                      alt={`QR code for ticket ${ticket.ticketRef}`}
                      width={210}
                      height={210}
                      className="rounded-lg"
                    />
                  ) : (
                    <div className="flex h-[210px] w-[210px] items-center justify-center text-xs text-navy-700">
                      {ticket.qrPayload ? "Generating QR..." : "QR unavailable"}
                    </div>
                  )}
                </div>
                {ticket.qrPayload && (
                  <p className="mt-3 max-w-[230px] break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[10px] text-navy-700 ring-1 ring-inset ring-[#E7E2DA]">
                    {ticket.qrPayload}
                  </p>
                )}
                <p className="mt-3 text-xs leading-relaxed text-navy-700">
                  Present this QR code with a valid photo ID during boarding inspection.
                </p>
              </aside>
            </div>
          </article>
        </>
      )}
    </div>
  );
}
