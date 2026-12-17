"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { inputClass, buttonClass } from "@/components/admin-ui";

type Station = { _id: string; code: string; name: string; city?: string };
type SearchResult = {
  occurrenceId: string;
  journeyDate: string;
  train: { id: string; trainNumber: string; name: string };
  schedule: { id: string; scheduleCode: string };
  route: { id: string; code: string; name: string };
  from: { stationId: string; code: string; name: string; departureAt: string; stopOrder: number };
  to: { stationId: string; code: string; name: string; arrivalAt: string; stopOrder: number };
  durationMinutes: number;
  status: string;
};

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function formatDuration(mins: number) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

export default function SearchPage() {
  const [stations, setStations] = useState<Station[]>([]);
  const [fromStationId, setFromStationId] = useState("");
  const [toStationId, setToStationId] = useState("");
  const [journeyDate, setJourneyDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sort, setSort] = useState("departure");
  const [order, setOrder] = useState("asc");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingStations, setLoadingStations] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ data: Station[] }>("/stations?limit=100&isActive=true");
        setStations(res.data);
      } catch {
        // ignore; selectors will show empty
      } finally {
        setLoadingStations(false);
      }
    })();
  }, []);

  async function onSearch(e?: React.FormEvent, nextPage = 1) {
    e?.preventDefault();
    setError(null);
    if (!fromStationId || !toStationId || !journeyDate) { setError("Please select origin, destination, and journey date."); return; }
    if (fromStationId === toStationId) { setError("Origin and destination must be different."); return; }
    setLoading(true);
    setSearched(true);
    try {
      const params = new URLSearchParams({ fromStationId, toStationId, journeyDate, page: String(nextPage), limit: "10", sort, order });
      const res = await apiFetch<{ data: SearchResult[]; meta: { page: number; totalPages: number; total: number } }>(`/search/trains?${params.toString()}`);
      setResults(res.data);
      setMeta(res.meta);
      setPage(res.meta.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
      setResults([]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="max-w-3xl">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-coral-600">Plan a journey</p>
        <h1 className="mt-3 font-display text-4xl font-semibold text-navy-950">Find your train</h1>
        <p className="mt-3 text-navy-700">Search by station and date. Seat availability is calculated from backend data for the selected segment.</p>
      </div>

      <form onSubmit={(e) => void onSearch(e, 1)} className="mt-8 rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
        <div className="grid gap-4 md:grid-cols-5">
          <label className="block md:col-span-1">
            <span className="text-sm font-medium text-navy-900">From</span>
            <select className={inputClass + " mt-1"} value={fromStationId} onChange={(e) => setFromStationId(e.target.value)} disabled={loadingStations} required>
              <option value="">{loadingStations ? "Loading..." : "Select origin"}</option>
              {stations.map((s) => <option key={s._id} value={s._id}>{s.code} — {s.name}</option>)}
            </select>
          </label>
          <label className="block md:col-span-1">
            <span className="text-sm font-medium text-navy-900">To</span>
            <select className={inputClass + " mt-1"} value={toStationId} onChange={(e) => setToStationId(e.target.value)} disabled={loadingStations} required>
              <option value="">{loadingStations ? "Loading..." : "Select destination"}</option>
              {stations.map((s) => <option key={s._id} value={s._id}>{s.code} — {s.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-sm font-medium text-navy-900">Journey date</span>
            <input className={inputClass + " mt-1"} type="date" value={journeyDate} min={new Date().toISOString().slice(0,10)} onChange={(e) => setJourneyDate(e.target.value)} required />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-navy-900">Sort by</span>
            <div className="mt-1 flex gap-2">
              <select className={inputClass} value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="departure">Departure</option>
                <option value="arrival">Arrival</option>
                <option value="duration">Duration</option>
              </select>
              <select className={inputClass} value={order} onChange={(e) => setOrder(e.target.value)}>
                <option value="asc">Asc</option>
                <option value="desc">Desc</option>
              </select>
            </div>
          </label>
          <div className="flex items-end">
            <button className={buttonClass + " w-full"} type="submit" disabled={loading}>{loading ? "Searching..." : "Search trains"}</button>
          </div>
        </div>
        {error && <div className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      </form>

      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold text-navy-950">Available journeys</h2>
          {searched && <p className="text-sm text-navy-700">{meta.total} result(s)</p>}
        </div>

        {!searched && <p className="mt-4 rounded-2xl border border-dashed border-[#D6DDE6] bg-white p-8 text-center text-navy-700">Choose stations and a date to see matching trains.</p>}
        {searched && loading && <p className="mt-4 p-8 text-center text-navy-700">Searching trains...</p>}
        {searched && !loading && results.length === 0 && !error && (
          <div className="mt-4 rounded-2xl border border-[#E7E2DA] bg-white p-8 text-center">
            <p className="font-medium text-navy-900">No trains found for this route/date.</p>
            <p className="mt-2 text-sm text-navy-700">Check stations, date, or ask an admin to generate a service occurrence for the schedule.</p>
          </div>
        )}

        <div className="mt-4 space-y-4">
          {results.map((r) => (
            <article key={r.occurrenceId} className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-ivory-100 px-3 py-1 text-xs font-semibold text-navy-900">{r.train.trainNumber}</span>
                    <h3 className="font-display text-xl font-semibold text-navy-950">{r.train.name}</h3>
                    <span className="text-xs text-navy-700">Schedule {r.schedule.scheduleCode}</span>
                  </div>
                  <p className="mt-1 text-sm text-navy-700">{r.route.name} ({r.route.code})</p>
                </div>
                <div className="grid grid-cols-3 gap-4 text-sm sm:min-w-[340px]">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-navy-700">Departure</p>
                    <p className="mt-1 text-lg font-semibold text-navy-950">{formatTime(r.from.departureAt)}</p>
                    <p className="text-navy-700">{r.from.code}</p>
                  </div>
                  <div className="text-center">
                    <p className="text-xs uppercase tracking-wide text-navy-700">Duration</p>
                    <p className="mt-1 font-medium text-navy-900">{formatDuration(r.durationMinutes)}</p>
                    <div className="mt-2 h-px bg-[#D6DDE6]" />
                  </div>
                  <div className="text-right">
                    <p className="text-xs uppercase tracking-wide text-navy-700">Arrival</p>
                    <p className="mt-1 text-lg font-semibold text-navy-950">{formatTime(r.to.arrivalAt)}</p>
                    <p className="text-navy-700">{r.to.code}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Link
                    href={`/search/occurrences/${r.occurrenceId}?fromStationId=${encodeURIComponent(r.from.stationId)}&toStationId=${encodeURIComponent(r.to.stationId)}`}
                    className="rounded-md bg-navy-950 px-4 py-3 text-sm font-medium text-white hover:bg-navy-900"
                  >
                    View seats
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>

        {searched && meta.totalPages > 1 && (
          <div className="mt-6 flex items-center justify-between text-sm text-navy-700">
            <span>Page {meta.page} of {meta.totalPages}</span>
            <div className="flex gap-2">
              <button className="rounded-md border border-[#D6DDE6] px-3 py-2 disabled:opacity-60" disabled={page <= 1 || loading} onClick={() => void onSearch(undefined, page - 1)}>Previous</button>
              <button className="rounded-md border border-[#D6DDE6] px-3 py-2 disabled:opacity-60" disabled={page >= meta.totalPages || loading} onClick={() => void onSearch(undefined, page + 1)}>Next</button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
