"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Pager } from "@/components/admin-ui";
import {
  EmptyState,
  JourneySummary,
  LoadingState,
  Notice,
  PageHeading,
  SeatChips,
  TicketStatusBadge,
} from "@/components/passenger-ui";
import { QrImage } from "@/components/qr-code";
import {
  formatJourneyDate,
  formatTime,
  type PaginationMeta,
  type TicketRecord,
} from "@/lib/passenger";

type TicketListResponse = { data: TicketRecord[]; meta: PaginationMeta };

export default function MyTicketsPage() {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({ page: 1, limit: 6, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<TicketListResponse>(`/tickets/me?page=${page}&limit=6`);
      setTickets(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load tickets");
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="My tickets"
        title="Confirmed e-tickets"
        description="Tickets are issued for confirmed bookings. Open a boarding pass to view its QR code, print it or download a copy."
        actions={
          <Link
            href="/dashboard/bookings"
            className="rounded-lg border border-[#D6DDE6] bg-white px-4 py-2 text-sm font-medium text-navy-900 transition hover:bg-ivory-100"
          >
            View bookings
          </Link>
        }
      />

      {error && (
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => setRefreshKey((k) => k + 1)}>
            Retry
          </button>
        </Notice>
      )}

      {loading ? (
        <LoadingState label="Loading your tickets..." />
      ) : tickets.length === 0 ? (
        <EmptyState
          title="No active tickets yet"
          description="Once a booking is confirmed, its e-ticket with QR code will appear here."
          actionHref="/dashboard/bookings"
          actionLabel="View my bookings"
        />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {tickets.map((ticket) => (
              <article
                key={ticket._id}
                className="overflow-hidden rounded-2xl border border-[#E7E2DA] bg-white shadow-card transition hover:border-coral-500/40"
              >
                <div className="flex items-start justify-between gap-3 border-b border-[#EFEAE3] bg-ivory-50/80 px-5 py-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-coral-600">
                      Boarding pass
                    </p>
                    <p className="mt-1 font-mono text-lg font-bold text-navy-950">{ticket.ticketRef}</p>
                    <p className="mt-0.5 text-xs text-navy-700">
                      Booking {ticket.booking?.bookingRef ?? ticket.bookingId}
                    </p>
                  </div>
                  <TicketStatusBadge status={ticket.status} />
                </div>

                <div className="p-5">
                  <div className="flex flex-col gap-4 sm:flex-row">
                    <div className="shrink-0">
                      {ticket.qrPayload ? (
                        <div className="rounded-xl border border-[#E7E2DA] bg-white p-1.5 shadow-sm">
                          <QrImage value={ticket.qrPayload} size={124} alt={`QR code for ticket ${ticket.ticketRef}`} />
                        </div>
                      ) : (
                        <div className="flex h-[136px] w-[136px] items-center justify-center rounded-xl border border-[#E7E2DA] bg-ivory-50 text-center text-xs text-navy-700">
                          QR unavailable
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">
                        {formatJourneyDate(ticket.journey?.journeyDate ?? ticket.booking?.journeyDate)}
                      </p>
                      <JourneySummary journey={ticket.journey} />
                      {ticket.journey && (
                        <p className="text-xs text-navy-700">
                          Departs {formatTime(ticket.journey.departureAt)} · Arrives {formatTime(ticket.journey.arrivalAt)}
                        </p>
                      )}
                      <SeatChips seats={ticket.seats} />
                      {ticket.passengers.length > 0 && (
                        <p className="text-xs text-navy-700">
                          Passenger: {ticket.passengers.map((p) => p.fullName).join(", ")}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2 border-t border-[#EFEAE3] pt-4">
                    <Link
                      href={`/dashboard/tickets/${ticket._id}`}
                      className="rounded-lg bg-navy-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-coral-500"
                    >
                      Open boarding pass
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
        </>
      )}
    </div>
  );
}
