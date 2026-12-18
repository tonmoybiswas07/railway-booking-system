"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { buttonClass, inputClass } from "@/components/admin-ui";
import { EmptyState, LoadingState, Notice, PageHeading } from "@/components/passenger-ui";
import { IconArrowRight, IconClock, IconSearch, IconSwap, IconTrain } from "@/components/icons";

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

function SearchContent() {
  const searchParams = useSearchParams();
  const initialFrom = searchParams.get("fromStationId") ?? "";
  const initialTo = searchParams.get("toStationId") ?? "";
  const initialDate = searchParams.get("journeyDate") ?? new Date().toISOString().slice(0, 10);

  const [stations, setStations] = useState<Station[]>([]);
  const [fromStationId, setFromStationId] = useState(initialFrom);
  const [toStationId, setToStationId] = useState(initialTo);
  const [journeyDate, setJourneyDate] = useState(initialDate);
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

  const runSearch = useCallback(
    async (fromId: string, toId: string, date: string, nextPage = 1) => {
      setError(null);
      if (!fromId || !toId || !date) {
        setError("Please select origin, destination, and journey date.");
        return;
      }
      if (fromId === toId) {
        setError("Origin and destination must be different.");
        return;
      }
      setLoading(true);
      setSearched(true);
      try {
        const params = new URLSearchParams({
          fromStationId: fromId,
          toStationId: toId,
          journeyDate: date,
          page: String(nextPage),
          limit: "10",
          sort,
          order,
        });
        const res = await apiFetch<{
          data: SearchResult[];
          meta: { page: number; totalPages: number; total: number };
        }>(`/search/trains?${params.toString()}`);
        setResults(res.data);
        setMeta(res.meta);
        setPage(res.meta.page);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Search failed");
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [sort, order],
  );

  useEffect(() => {
    if (initialFrom && initialTo && initialDate && initialFrom !== initialTo) {
      void runSearch(initialFrom, initialTo, initialDate, 1);
    }
    // run once on initial query params
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runSearch(fromStationId, toStationId, journeyDate, 1);
  }

  function swapStations() {
    setFromStationId(toStationId);
    setToStationId(fromStationId);
    setError(null);
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <PageHeading
        eyebrow="Plan a journey"
        title="Find your train"
        description="Search scheduled trains by origin, destination, and journey date. Seat availability is calculated live from backend segment inventory."
      />

      <form
        onSubmit={onSubmit}
        className="mt-6 rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-card sm:p-6"
      >
        <div className="grid gap-4 md:grid-cols-[1fr_auto_1fr_0.9fr_0.9fr]">
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">From</span>
            <select
              className={`${inputClass} mt-1.5`}
              value={fromStationId}
              onChange={(e) => setFromStationId(e.target.value)}
              disabled={loadingStations}
              required
            >
              <option value="">{loadingStations ? "Loading..." : "Select origin"}</option>
              {stations.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-end justify-center">
            <button
              type="button"
              title="Swap origin and destination"
              onClick={swapStations}
              className="flex h-[42px] w-[42px] items-center justify-center rounded-lg border border-[#D6DDE6] bg-ivory-50 text-navy-800 transition hover:border-coral-500 hover:text-coral-600"
            >
              <IconSwap />
            </button>
          </div>

          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">To</span>
            <select
              className={`${inputClass} mt-1.5`}
              value={toStationId}
              onChange={(e) => setToStationId(e.target.value)}
              disabled={loadingStations}
              required
            >
              <option value="">{loadingStations ? "Loading..." : "Select destination"}</option>
              {stations.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
              Journey date
            </span>
            <input
              className={`${inputClass} mt-1.5`}
              type="date"
              value={journeyDate}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setJourneyDate(e.target.value)}
              required
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
              Sort results
            </span>
            <div className="mt-1.5 flex gap-2">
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
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EFEAE3] pt-4">
          <p className="text-xs text-navy-700">
            Showing active scheduled occurrences matching your route segment order.
          </p>
          <button className={buttonClass} type="submit" disabled={loading}>
            <IconSearch className="h-4 w-4" />
            {loading ? "Searching..." : "Search trains"}
          </button>
        </div>

        {error && (
          <div className="mt-4">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
      </form>

      <section className="mt-8">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold text-navy-950">Available journeys</h2>
          {searched && (
            <span className="rounded-full bg-ivory-100 px-3 py-1 text-xs font-semibold text-navy-800">
              {meta.total} result{meta.total === 1 ? "" : "s"}
            </span>
          )}
        </div>

        {!searched && (
          <EmptyState
            title="Choose stations and a date"
            description="Select your origin, destination, and journey date above to view matching trains."
          />
        )}

        {searched && loading && <LoadingState label="Searching scheduled trains..." />}

        {searched && !loading && results.length === 0 && !error && (
          <EmptyState
            title="No trains found for this route/date"
            description="Verify your station pair and travel date, or ask an admin to generate a service occurrence for the schedule."
          />
        )}

        <div className="space-y-4">
          {results.map((r) => (
            <article
              key={r.occurrenceId}
              className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-card transition hover:border-coral-500/50 sm:p-6"
            >
              <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 lg:w-[270px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-navy-950 px-2.5 py-1 font-mono text-xs font-semibold text-white">
                      <IconTrain className="h-3.5 w-3.5 text-coral-500" />
                      {r.train.trainNumber}
                    </span>
                    <span className="rounded-full bg-ivory-100 px-2.5 py-0.5 text-xs font-medium text-navy-700">
                      {r.schedule.scheduleCode}
                    </span>
                  </div>
                  <h3 className="mt-2 font-display text-xl font-semibold text-navy-950">
                    {r.train.name}
                  </h3>
                  <p className="mt-1 text-xs text-navy-700">
                    {r.route.name} ({r.route.code})
                  </p>
                </div>

                <div className="grid flex-1 grid-cols-[1fr_auto_1fr] items-center gap-4 rounded-xl bg-ivory-50 px-4 py-3.5">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-coral-600">
                      Departure
                    </p>
                    <p className="mt-1 font-display text-2xl font-semibold text-navy-950">
                      {formatTime(r.from.departureAt)}
                    </p>
                    <p className="text-xs font-semibold text-navy-800">
                      {r.from.code} · {r.from.name}
                    </p>
                  </div>

                  <div className="flex flex-col items-center px-2 text-center">
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-navy-800 ring-1 ring-[#E7E2DA]">
                      <IconClock className="h-3.5 w-3.5 text-coral-600" />
                      {formatDuration(r.durationMinutes)}
                    </span>
                    <div className="mt-2 flex w-20 items-center">
                      <span className="h-1.5 w-1.5 rounded-full bg-coral-500" />
                      <span className="h-px flex-1 border-t border-dashed border-navy-500/40" />
                      <span className="h-1.5 w-1.5 rounded-full bg-navy-950" />
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-coral-600">
                      Arrival
                    </p>
                    <p className="mt-1 font-display text-2xl font-semibold text-navy-950">
                      {formatTime(r.to.arrivalAt)}
                    </p>
                    <p className="text-xs font-semibold text-navy-800">
                      {r.to.code} · {r.to.name}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end">
                  <Link
                    href={`/search/occurrences/${r.occurrenceId}?fromStationId=${encodeURIComponent(r.from.stationId)}&toStationId=${encodeURIComponent(r.to.stationId)}`}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-950 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-coral-500 lg:w-auto"
                  >
                    View seats
                    <IconArrowRight />
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>

        {searched && meta.totalPages > 1 && (
          <div className="mt-6 flex items-center justify-between text-sm text-navy-700">
            <span>
              Page <strong className="text-navy-950">{meta.page}</strong> of{" "}
              <strong className="text-navy-950">{meta.totalPages}</strong>
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-lg border border-[#D6DDE6] bg-white px-3.5 py-2 font-medium disabled:opacity-50"
                disabled={page <= 1 || loading}
                onClick={() => void runSearch(fromStationId, toStationId, journeyDate, page - 1)}
              >
                Previous
              </button>
              <button
                type="button"
                className="rounded-lg border border-[#D6DDE6] bg-white px-3.5 py-2 font-medium disabled:opacity-50"
                disabled={page >= meta.totalPages || loading}
                onClick={() => void runSearch(fromStationId, toStationId, journeyDate, page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <LoadingState label="Loading train search..." />
        </main>
      }
    >
      <SearchContent />
    </Suspense>
  );
}
