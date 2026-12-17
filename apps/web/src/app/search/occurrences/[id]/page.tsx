"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { inputClass, buttonClass } from "@/components/admin-ui";

type Station = { _id: string; code: string; name: string };
type Availability = {
  occurrence: { occurrenceId: string; journeyDate: string; departureAt: string; arrivalAt: string; status: string; train: { id: string; trainNumber: string; name: string } | null };
  segment: {
    from: { stationId: string; code: string; name: string; stopOrder: number; departureAt: string };
    to: { stationId: string; code: string; name: string; stopOrder: number; arrivalAt: string };
    durationMinutes: number;
  };
  coaches: Array<{ coachCode: string; classCode: string; availableCount: number; seats: Array<{ seatId: string; seatNumber: string; status: "available" | "booked" | "held" }> }>;
  summary: { totalSeats: number; availableSeats: number };
};

function formatTime(iso: string) { return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
function formatDuration(mins: number) { const h = Math.floor(mins / 60); const m = mins % 60; return `${h}h ${m}m`; }

export default function OccurrenceAvailabilityPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const [stations, setStations] = useState<Station[]>([]);
  const [fromStationId, setFromStationId] = useState(searchParams.get("fromStationId") ?? "");
  const [toStationId, setToStationId] = useState(searchParams.get("toStationId") ?? "");
  const [data, setData] = useState<Availability | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ data: Station[] }>("/stations?limit=100&isActive=true");
        setStations(res.data);
      } catch { /* ignore */ }
    })();
  }, []);

  async function load() {
    if (!fromStationId || !toStationId) { setError("Select origin and destination."); return; }
    if (fromStationId === toStationId) { setError("Origin and destination must be different."); return; }
    setLoading(true); setError(null);
    try {
      const qs = new URLSearchParams({ fromStationId, toStationId });
      const res = await apiFetch<{ data: Availability }>(`/occurrences/${params.id}/availability?${qs.toString()}`);
      setData(res.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load availability");
      setData(null);
    } finally { setLoading(false); }
  }

  useEffect(() => {
    if (fromStationId && toStationId) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <Link href="/search" className="text-sm text-coral-600 underline">← Back to search</Link>
      <div className="mt-4">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-coral-600">Train details & availability</p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-navy-950">{data?.occurrence.train ? `${data.occurrence.train.trainNumber} — ${data.occurrence.train.name}` : "Seat availability"}</h1>
        <p className="mt-2 text-navy-700">Availability is calculated by the backend for the selected segment. Occupied and active held seats are excluded.</p>
      </div>

      <div className="mt-6 rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto]">
          <label className="block">
            <span className="text-sm font-medium text-navy-900">From</span>
            <select className={inputClass + " mt-1"} value={fromStationId} onChange={(e) => setFromStationId(e.target.value)}>
              <option value="">Select origin</option>
              {stations.map((s) => <option key={s._id} value={s._id}>{s.code} — {s.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium text-navy-900">To</span>
            <select className={inputClass + " mt-1"} value={toStationId} onChange={(e) => setToStationId(e.target.value)}>
              <option value="">Select destination</option>
              {stations.map((s) => <option key={s._id} value={s._id}>{s.code} — {s.name}</option>)}
            </select>
          </label>
          <div className="flex items-end">
            <button className={buttonClass} onClick={() => void load()} disabled={loading}>{loading ? "Loading..." : "Check availability"}</button>
          </div>
        </div>
        {error && <div className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      </div>

      {loading && <p className="mt-8 text-center text-navy-700">Loading availability...</p>}

      {data && !loading && (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5"><p className="text-xs uppercase tracking-wide text-navy-700">Journey date</p><p className="mt-2 text-xl font-semibold text-navy-950">{data.occurrence.journeyDate}</p></div>
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5"><p className="text-xs uppercase tracking-wide text-navy-700">Segment</p><p className="mt-2 font-semibold text-navy-950">{data.segment.from.code} {formatTime(data.segment.from.departureAt)} → {data.segment.to.code} {formatTime(data.segment.to.arrivalAt)}</p><p className="text-sm text-navy-700">{formatDuration(data.segment.durationMinutes)}</p></div>
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5"><p className="text-xs uppercase tracking-wide text-navy-700">Available seats</p><p className="mt-2 text-2xl font-semibold text-green-700">{data.summary.availableSeats}</p></div>
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5"><p className="text-xs uppercase tracking-wide text-navy-700">Total seats</p><p className="mt-2 text-2xl font-semibold text-navy-950">{data.summary.totalSeats}</p></div>
          </div>

          <section className="mt-8 space-y-4">
            <h2 className="font-display text-2xl font-semibold text-navy-950">Coach-wise availability</h2>
            {data.coaches.length === 0 && <p className="rounded-2xl border border-[#E7E2DA] bg-white p-6 text-navy-700">No seat inventory found for this occurrence. Ask an admin to generate the occurrence.</p>}
            {data.coaches.map((coach) => (
              <div key={coach.coachCode} className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-xl font-semibold text-navy-950">Coach {coach.coachCode}</h3>
                    <p className="text-sm text-navy-700">Class: {coach.classCode}</p>
                  </div>
                  <div className="rounded-full bg-ivory-100 px-4 py-2 text-sm font-medium text-navy-900">{coach.availableCount} / {coach.seats.length} available</div>
                </div>
                <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-8 md:grid-cols-10">
                  {coach.seats.map((seat) => (
                    <div
                      key={seat.seatId}
                      title={`${coach.coachCode}-${seat.seatNumber} (${seat.status})`}
                      className={`rounded-md border px-2 py-2 text-center text-xs font-medium ${
                        seat.status === "available" ? "border-green-200 bg-green-50 text-green-800" :
                        seat.status === "held" ? "border-amber-200 bg-amber-50 text-amber-800" :
                        "border-red-200 bg-red-50 text-red-700"
                      }`}
                    >
                      {seat.seatNumber}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <p className="text-sm text-navy-700">Booking is not enabled in this milestone. This view is read-only.</p>
          </section>
        </>
      )}
    </main>
  );
}
