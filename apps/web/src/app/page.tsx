"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import {
  IconArrowRight,
  IconCalendar,
  IconCard,
  IconMapPin,
  IconQr,
  IconSearch,
  IconShieldCheck,
  IconSwap,
  IconTicket,
  IconTrain,
} from "@/components/icons";

type Station = { _id: string; code: string; name: string; city?: string };

export default function HomePage() {
  const router = useRouter();
  const { user } = useAuth();
  const [stations, setStations] = useState<Station[]>([]);
  const [loadingStations, setLoadingStations] = useState(true);
  const [fromStationId, setFromStationId] = useState("");
  const [toStationId, setToStationId] = useState("");
  const [journeyDate, setJourneyDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [searchError, setSearchError] = useState<string | null>(null);
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [stRes, healthRes] = await Promise.allSettled([
          apiFetch<{ data: Station[] }>("/stations?limit=100&isActive=true"),
          apiFetch<{ data?: { status?: string } }>("/health"),
        ]);
        if (!active) return;
        if (stRes.status === "fulfilled") {
          setStations(stRes.value.data);
        }
        setApiHealthy(healthRes.status === "fulfilled");
      } finally {
        if (active) setLoadingStations(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function swapStations() {
    setFromStationId(toStationId);
    setToStationId(fromStationId);
    setSearchError(null);
  }

  function handleQuickSearch(e: React.FormEvent) {
    e.preventDefault();
    setSearchError(null);
    if (!fromStationId || !toStationId || !journeyDate) {
      setSearchError("Select both origin and destination stations along with your travel date.");
      return;
    }
    if (fromStationId === toStationId) {
      setSearchError("Origin and destination stations must be different.");
      return;
    }
    const qs = new URLSearchParams({ fromStationId, toStationId, journeyDate });
    router.push(`/search?${qs.toString()}`);
  }

  const features = [
    {
      title: "Segment-aware seat locks",
      description:
        "Overlap checks across route stop orders ensure seats held or booked for overlapping segments can never double-book.",
      Icon: IconTrain,
    },
    {
      title: "Server-verified payments",
      description:
        "Idempotent checkout initiation and HMAC-signed webhook verification confirm bookings and issue tickets atomically.",
      Icon: IconCard,
    },
    {
      title: "Signed QR e-tickets",
      description:
        "Every confirmed journey generates a cryptographic RLT1 QR pass that can be printed, saved offline, and scanned at the gate.",
      Icon: IconQr,
    },
    {
      title: "Audited operations console",
      description:
        "Role-scoped admin workflows for schedules, occurrences, refunds, passenger support, and super-admin audit trails.",
      Icon: IconShieldCheck,
    },
  ];

  const steps = [
    {
      step: "01",
      title: "Search your route segment",
      desc: "Pick any origin, destination, and journey date to see scheduled trains, durations, and stop times.",
    },
    {
      step: "02",
      title: "Select coach & seats",
      desc: "Inspect real-time coach availability across AC, Snigdha, and Chair classes and lock up to 6 seats.",
    },
    {
      step: "03",
      title: "Complete verified checkout",
      desc: "Hold seats with a countdown timer and pay through the verified gateway or sandbox checkout.",
    },
    {
      step: "04",
      title: "Board with QR e-ticket",
      desc: "Download or print your e-ticket right from your Passenger Hub for instant gate verification.",
    },
  ];

  return (
    <main>
      <section className="railway-grid-bg relative overflow-hidden bg-navy-950 text-ivory-50">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:py-20">
          <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-[#DDE5EF]">
                <span
                  className={`h-2 w-2 rounded-full ${
                    apiHealthy === true
                      ? "bg-emerald-400"
                      : apiHealthy === false
                        ? "bg-amber-400"
                        : "bg-slate-400"
                  }`}
                />
                {apiHealthy === true
                  ? "Live railway reservation API connected"
                  : apiHealthy === false
                    ? "Reservation API standby"
                    : "Checking reservation service..."}
              </div>

              <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.12] tracking-tight text-white sm:text-5xl lg:text-6xl">
                Precision rail ticketing, from station search to{" "}
                <span className="text-coral-500">QR boarding</span>.
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#C9D3DF] sm:text-lg">
                Reserve segment-exact railway seats with transactional holds, server-calculated fares,
                verified payments, and instant digital e-tickets.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/search"
                  className="inline-flex items-center gap-2 rounded-xl bg-coral-500 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-coral-600"
                >
                  <IconSearch className="h-4 w-4" />
                  Explore timetables
                </Link>
                {user ? (
                  <Link
                    href="/dashboard"
                    className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                  >
                    Open Passenger Hub
                    <IconArrowRight />
                  </Link>
                ) : (
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                  >
                    Create passenger account
                    <IconArrowRight />
                  </Link>
                )}
              </div>

              <div className="mt-10 grid grid-cols-3 gap-4 border-t border-white/10 pt-6 text-xs sm:max-w-lg">
                <div>
                  <p className="font-display text-2xl font-semibold text-white">6 seats</p>
                  <p className="mt-0.5 text-[#A9B7CA]">Max per reservation</p>
                </div>
                <div>
                  <p className="font-display text-2xl font-semibold text-white">10 min</p>
                  <p className="mt-0.5 text-[#A9B7CA]">Transactional seat hold</p>
                </div>
                <div>
                  <p className="font-display text-2xl font-semibold text-white">RLT1 QR</p>
                  <p className="mt-0.5 text-[#A9B7CA]">HMAC-signed pass</p>
                </div>
              </div>
            </div>

            <div className="rounded-3xl border border-white/15 bg-white p-6 text-navy-950 shadow-elevated sm:p-7">
              <div className="flex items-center justify-between border-b border-[#EFEAE3] pb-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-coral-600">
                    Quick booking
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-semibold text-navy-950">
                    Search trains
                  </h2>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-ivory-100 text-navy-900">
                  <IconTicket />
                </span>
              </div>

              <form onSubmit={handleQuickSearch} className="mt-5 space-y-4">
                <div className="space-y-3">
                  <label className="block">
                    <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-navy-700">
                      <IconMapPin className="h-3.5 w-3.5 text-coral-600" />
                      From station
                    </span>
                    <select
                      className="mt-1.5 w-full rounded-xl border border-[#D6DDE6] bg-ivory-50 px-3.5 py-3 text-sm font-medium text-navy-950 transition focus:border-navy-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-950/10"
                      value={fromStationId}
                      onChange={(e) => setFromStationId(e.target.value)}
                      disabled={loadingStations}
                    >
                      <option value="">
                        {loadingStations
                          ? "Loading stations..."
                          : stations.length > 0
                            ? "Select departure station"
                            : "Open search to select stations"}
                      </option>
                      {stations.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={swapStations}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E7E2DA] bg-ivory-50 px-3 py-1 text-xs font-semibold text-navy-800 transition hover:border-coral-500 hover:text-coral-600"
                    >
                      <IconSwap className="h-3.5 w-3.5" />
                      Swap stations
                    </button>
                  </div>

                  <label className="block">
                    <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-navy-700">
                      <IconMapPin className="h-3.5 w-3.5 text-navy-800" />
                      To station
                    </span>
                    <select
                      className="mt-1.5 w-full rounded-xl border border-[#D6DDE6] bg-ivory-50 px-3.5 py-3 text-sm font-medium text-navy-950 transition focus:border-navy-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-950/10"
                      value={toStationId}
                      onChange={(e) => setToStationId(e.target.value)}
                      disabled={loadingStations}
                    >
                      <option value="">
                        {loadingStations
                          ? "Loading stations..."
                          : stations.length > 0
                            ? "Select arrival station"
                            : "Open search to select stations"}
                      </option>
                      {stations.map((s) => (
                        <option key={s._id} value={s._id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block">
                  <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-navy-700">
                    <IconCalendar className="h-3.5 w-3.5 text-navy-800" />
                    Journey date
                  </span>
                  <input
                    type="date"
                    value={journeyDate}
                    min={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setJourneyDate(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[#D6DDE6] bg-ivory-50 px-3.5 py-3 text-sm font-medium text-navy-950 transition focus:border-navy-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-navy-950/10"
                  />
                </label>

                {searchError && (
                  <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                    {searchError}
                  </p>
                )}

                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-coral-500 px-5 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-coral-600"
                >
                  <IconSearch className="h-4 w-4" />
                  Find available trains
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-coral-600">
            Built for reliability
          </p>
          <h2 className="mt-2 font-display text-3xl font-semibold text-navy-950 sm:text-4xl">
            Every booking backed by atomic verification
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-navy-700 sm:text-base">
            Designed around real railway ticketing constraints: multi-stop segments, temporary seat
            holds, idempotent payment retries, and auditable admin controls.
          </p>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {features.map(({ title, description, Icon }) => (
            <article
              key={title}
              className="rounded-2xl border border-[#E7E2DA] bg-white p-6 shadow-card transition hover:-translate-y-0.5 hover:border-coral-500/40"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-ivory-100 text-coral-600">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 font-display text-xl font-semibold text-navy-950">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-navy-700">{description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y border-[#E7E2DA] bg-white/80">
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-coral-600">
                Passenger journey
              </p>
              <h2 className="mt-2 font-display text-3xl font-semibold text-navy-950">
                Four clear steps to board
              </h2>
            </div>
            <Link
              href="/search"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-coral-600 hover:underline"
            >
              Start a search
              <IconArrowRight />
            </Link>
          </div>

          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((item) => (
              <div key={item.step} className="rounded-2xl border border-[#E7E2DA] bg-ivory-50/70 p-5">
                <span className="font-mono text-xs font-bold tracking-widest text-coral-600">
                  STEP {item.step}
                </span>
                <h3 className="mt-2 font-display text-lg font-semibold text-navy-950">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-navy-700">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 py-8 text-xs text-navy-700 sm:flex-row sm:items-center sm:px-6">
        <p className="font-medium text-navy-900">
          RailLedger Express Rail Reservation &amp; Operations System
        </p>
        <div className="flex flex-wrap gap-4">
          <Link href="/search" className="hover:text-coral-600">
            Search trains
          </Link>
          <Link href="/dashboard" className="hover:text-coral-600">
            Passenger hub
          </Link>
          <Link href="/login" className="hover:text-coral-600">
            Sign in
          </Link>
        </div>
      </footer>
    </main>
  );
}
