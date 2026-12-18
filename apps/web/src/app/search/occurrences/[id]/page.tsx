"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { fetchAllActiveStations, formatStationOption, type StationOption } from "@/lib/stations";
import { buttonClass, inputClass } from "@/components/admin-ui";
import { useAuth } from "@/components/auth-provider";
import { LoadingState, Notice, PageHeading } from "@/components/passenger-ui";
import { IconClock, IconTrain } from "@/components/icons";

type Seat = { seatId: string; seatNumber: string; status: "available" | "booked" | "held" };
type Coach = { coachCode: string; classCode: string; availableCount: number; seats: Seat[] };
type Availability = {
  occurrence: {
    occurrenceId: string;
    journeyDate: string;
    departureAt: string;
    arrivalAt: string;
    status: string;
    train: { id: string; trainNumber: string; name: string } | null;
  };
  segment: {
    from: { stationId: string; code: string; name: string; stopOrder: number; departureAt: string };
    to: { stationId: string; code: string; name: string; stopOrder: number; arrivalAt: string };
    durationMinutes: number;
  };
  coaches: Coach[];
  summary: { totalSeats: number; availableSeats: number };
};
type BookingResponse = {
  data: {
    booking: {
      _id: string;
      bookingRef: string;
      holdExpiresAt: string;
      totalAmountMinor: number;
      currency: string;
    };
    idempotent?: boolean;
  };
};

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function formatDuration(mins: number) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

function OccurrenceAvailabilityContent() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const [stations, setStations] = useState<StationOption[]>([]);
  const [fromStationId, setFromStationId] = useState(searchParams.get("fromStationId") ?? "");
  const [toStationId, setToStationId] = useState(searchParams.get("toStationId") ?? "");
  const [data, setData] = useState<Availability | null>(null);
  const [activeCoachCode, setActiveCoachCode] = useState<string>("ALL");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [passenger, setPassenger] = useState({
    fullName: user?.name ?? "",
    phone: user?.phone ?? "",
    age: "",
    gender: "unspecified",
  });
  const [booking, setBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setPassenger((prev) => ({
        ...prev,
        fullName: prev.fullName || user.name || "",
        phone: prev.phone || user.phone || "",
      }));
    }
  }, [user]);

  useEffect(() => {
    (async () => {
      try {
        const list = await fetchAllActiveStations();
        setStations(list);
      } catch {
        /* ignore */
      }
    })();
  }, []);

  async function load() {
    if (!fromStationId || !toStationId) {
      setError("Select origin and destination.");
      return;
    }
    if (fromStationId === toStationId) {
      setError("Origin and destination must be different.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ fromStationId, toStationId });
      const res = await apiFetch<{ data: Availability }>(
        `/occurrences/${params.id}/availability?${qs.toString()}`,
      );
      setData(res.data);
      setSelected([]);
      setActiveCoachCode("ALL");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load availability");
      setData(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (fromStationId && toStationId) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  function toggleSeat(seat: Seat) {
    if (seat.status !== "available") return;
    setSelected((prev) =>
      prev.includes(seat.seatId)
        ? prev.filter((s) => s !== seat.seatId)
        : prev.length < 6
          ? [...prev, seat.seatId]
          : prev,
    );
    setBookingError(null);
  }

  async function createBooking(e: React.FormEvent) {
    e.preventDefault();
    setBookingError(null);
    if (!user) {
      router.push("/login");
      return;
    }
    if (selected.length === 0) {
      setBookingError("Select at least one available seat.");
      return;
    }
    if (!passenger.fullName.trim() || passenger.fullName.trim().length < 2) {
      setBookingError("Enter passenger full name.");
      return;
    }
    setBooking(true);
    try {
      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;
      const res = await apiFetch<BookingResponse>("/bookings", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          occurrenceId: params.id,
          fromStationId,
          toStationId,
          seats: selected.map((seatId) => ({ seatId })),
          passenger: {
            fullName: passenger.fullName.trim(),
            phone: passenger.phone.trim() || undefined,
            age: passenger.age ? Number(passenger.age) : undefined,
            gender: passenger.gender as "male" | "female" | "other" | "unspecified",
          },
        }),
      });
      router.push(`/bookings/${res.data.booking._id}`);
    } catch (e) {
      setBookingError(e instanceof Error ? e.message : "Booking failed");
      if ((e as { status?: number }).status === 401) router.push("/login");
    } finally {
      setBooking(false);
    }
  }

  const selectedSeatLabels = useMemo(() => {
    if (!data) return [];
    return data.coaches.flatMap((c) =>
      c.seats
        .filter((s) => selected.includes(s.seatId))
        .map((s) => ({ label: `${c.coachCode}-${s.seatNumber}`, classCode: c.classCode, id: s.seatId })),
    );
  }, [data, selected]);

  const visibleCoaches = useMemo(() => {
    if (!data) return [];
    if (activeCoachCode === "ALL") return data.coaches;
    return data.coaches.filter((c) => c.coachCode === activeCoachCode);
  }, [data, activeCoachCode]);

  return (
    <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Link href="/search" className="inline-flex text-sm font-semibold text-coral-600 hover:underline">
        ← Back to train search
      </Link>

      <div className="mt-4">
        <PageHeading
          eyebrow="Train details & seat selection"
          title={
            data?.occurrence.train
              ? `${data.occurrence.train.trainNumber} — ${data.occurrence.train.name}`
              : "Seat selection"
          }
          description="Select up to 6 available seats for your segment. Fares and hold windows are computed authoritatively on the server."
        />
      </div>

      <div className="mt-6 rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-card">
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto]">
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">From</span>
            <select
              className={`${inputClass} mt-1.5`}
              value={fromStationId}
              onChange={(e) => setFromStationId(e.target.value)}
            >
              <option value="">Select origin</option>
              {stations.map((s) => (
                <option key={s._id} value={s._id}>
                  {formatStationOption(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">To</span>
            <select
              className={`${inputClass} mt-1.5`}
              value={toStationId}
              onChange={(e) => setToStationId(e.target.value)}
            >
              <option value="">Select destination</option>
              {stations.map((s) => (
                <option key={s._id} value={s._id}>
                  {formatStationOption(s)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button className={buttonClass} type="button" onClick={() => void load()} disabled={loading}>
              {loading ? "Loading..." : "Check availability"}
            </button>
          </div>
        </div>
        {error && (
          <div className="mt-4">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
      </div>

      {loading && (
        <div className="mt-8">
          <LoadingState label="Loading coach & seat availability..." />
        </div>
      )}

      {data && !loading && (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-wider text-navy-700">Journey date</p>
              <p className="mt-2 font-display text-2xl font-semibold text-navy-950">
                {data.occurrence.journeyDate}
              </p>
            </div>
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-wider text-navy-700">Segment</p>
              <p className="mt-2 font-semibold text-navy-950">
                {data.segment.from.code} {formatTime(data.segment.from.departureAt)} → {data.segment.to.code}{" "}
                {formatTime(data.segment.to.arrivalAt)}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-navy-700">
                <IconClock className="h-3.5 w-3.5 text-coral-600" />
                {formatDuration(data.segment.durationMinutes)}
              </p>
            </div>
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-card">
              <p className="text-xs font-semibold uppercase tracking-wider text-navy-700">Available seats</p>
              <p className="mt-2 font-display text-3xl font-semibold text-emerald-700">
                {data.summary.availableSeats}
                <span className="ml-1.5 text-sm font-normal text-navy-700">
                  / {data.summary.totalSeats}
                </span>
              </p>
            </div>
            <div className="rounded-2xl border border-navy-950 bg-navy-950 p-5 text-white shadow-card">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#C9D3DF]">
                Selected seats
              </p>
              <p className="mt-2 font-display text-3xl font-semibold">
                {selected.length}
                <span className="ml-1.5 text-sm font-normal text-[#C9D3DF]">/ 6 max</span>
              </p>
            </div>
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-[1.4fr_0.9fr]">
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-2xl font-semibold text-navy-950">Coach seat map</h2>
                <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-navy-700">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-emerald-300 bg-emerald-50" /> Available
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-navy-950 bg-navy-950" /> Selected
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-amber-300 bg-amber-50" /> Held
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-red-200 bg-red-50" /> Booked
                  </span>
                </div>
              </div>

              {data.coaches.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveCoachCode("ALL")}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      activeCoachCode === "ALL"
                        ? "bg-navy-950 text-white"
                        : "border border-[#E7E2DA] bg-white text-navy-800 hover:bg-ivory-100"
                    }`}
                  >
                    All coaches ({data.coaches.length})
                  </button>
                  {data.coaches.map((c) => (
                    <button
                      key={c.coachCode}
                      type="button"
                      onClick={() => setActiveCoachCode(c.coachCode)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                        activeCoachCode === c.coachCode
                          ? "bg-navy-950 text-white"
                          : "border border-[#E7E2DA] bg-white text-navy-800 hover:bg-ivory-100"
                      }`}
                    >
                      Coach {c.coachCode} · {c.classCode} ({c.availableCount})
                    </button>
                  ))}
                </div>
              )}

              {data.coaches.length === 0 && (
                <Notice tone="info">No seat inventory found for this occurrence.</Notice>
              )}

              {visibleCoaches.map((coach) => (
                <div
                  key={coach.coachCode}
                  className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-card"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFEAE3] pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ivory-100 text-navy-900">
                        <IconTrain className="h-4 w-4" />
                      </span>
                      <div>
                        <h3 className="font-display text-lg font-semibold text-navy-950">
                          Coach {coach.coachCode}
                        </h3>
                        <p className="text-xs text-navy-700">
                          Class <strong className="text-navy-950">{coach.classCode}</strong> ·{" "}
                          {coach.availableCount} of {coach.seats.length} available
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-8">
                    {coach.seats.map((seat) => {
                      const isSelected = selected.includes(seat.seatId);
                      return (
                        <button
                          key={seat.seatId}
                          type="button"
                          title={`${coach.coachCode}-${seat.seatNumber} (${seat.status})`}
                          disabled={seat.status !== "available"}
                          onClick={() => toggleSeat(seat)}
                          className={`rounded-lg border px-2 py-2.5 text-center font-mono text-xs font-semibold transition disabled:cursor-not-allowed ${
                            isSelected
                              ? "border-navy-950 bg-navy-950 text-white shadow-sm ring-2 ring-coral-500/40"
                              : seat.status === "available"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-900 hover:border-coral-500 hover:bg-coral-50"
                                : seat.status === "held"
                                  ? "border-amber-200 bg-amber-50 text-amber-800 opacity-80"
                                  : "border-red-200 bg-red-50 text-red-700 opacity-70"
                          }`}
                        >
                          {seat.seatNumber}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </section>

            <aside className="lg:sticky lg:top-20 lg:self-start">
              <form
                onSubmit={createBooking}
                className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-card sm:p-6"
              >
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-coral-600">
                  Reservation
                </p>
                <h2 className="mt-1 font-display text-2xl font-semibold text-navy-950">
                  Booking summary
                </h2>

                <div className="mt-4 rounded-xl border border-[#EFEAE3] bg-ivory-50 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">
                    Selected seats ({selectedSeatLabels.length}/6)
                  </p>
                  {selectedSeatLabels.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedSeatLabels.map((item) => (
                        <span
                          key={item.id}
                          className="rounded-lg bg-navy-950 px-2.5 py-1 text-xs font-semibold text-white"
                        >
                          {item.label} <span className="opacity-75">({item.classCode})</span>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1.5 text-sm text-navy-700">Click available seats to select.</p>
                  )}
                  <p className="mt-2 text-[11px] text-navy-700">
                    Final fare is calculated by the server upon reservation.
                  </p>
                </div>

                <div className="mt-4 space-y-3">
                  <label className="block">
                    <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
                      Passenger full name
                    </span>
                    <input
                      className={`${inputClass} mt-1`}
                      value={passenger.fullName}
                      onChange={(e) => setPassenger({ ...passenger, fullName: e.target.value })}
                      required
                      minLength={2}
                      placeholder="Primary passenger name"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
                        Phone
                      </span>
                      <input
                        className={`${inputClass} mt-1`}
                        value={passenger.phone}
                        onChange={(e) => setPassenger({ ...passenger, phone: e.target.value })}
                        placeholder="Optional"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
                        Age
                      </span>
                      <input
                        className={`${inputClass} mt-1`}
                        type="number"
                        min={0}
                        max={120}
                        value={passenger.age}
                        onChange={(e) => setPassenger({ ...passenger, age: e.target.value })}
                        placeholder="Optional"
                      />
                    </label>
                  </div>
                  <label className="block">
                    <span className="text-xs font-semibold uppercase tracking-wide text-navy-800">
                      Gender
                    </span>
                    <select
                      className={`${inputClass} mt-1`}
                      value={passenger.gender}
                      onChange={(e) => setPassenger({ ...passenger, gender: e.target.value })}
                    >
                      <option value="unspecified">Prefer not to say</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                </div>

                {bookingError && (
                  <div className="mt-4">
                    <Notice tone="error">{bookingError}</Notice>
                  </div>
                )}

                <div className="mt-5 space-y-2.5">
                  <button
                    className={`${buttonClass} w-full py-3`}
                    type="submit"
                    disabled={booking || selected.length === 0}
                  >
                    {booking
                      ? "Reserving seats..."
                      : user
                        ? "Reserve selected seats"
                        : "Sign in to reserve seats"}
                  </button>
                  <p className="text-center text-xs text-navy-700">
                    Creates a temporary hold so you can complete payment safely.
                  </p>
                </div>
              </form>
            </aside>
          </div>
        </>
      )}
    </main>
  );
}

export default function OccurrenceAvailabilityPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
          <LoadingState label="Loading seat availability..." />
        </main>
      }
    >
      <OccurrenceAvailabilityContent />
    </Suspense>
  );
}
