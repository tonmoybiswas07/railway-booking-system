"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { buttonClass } from "@/components/admin-ui";

type Booking = {
  _id: string;
  bookingRef: string;
  status: "pending_payment" | "confirmed" | "cancelled" | "expired";
  paymentStatus: string;
  journeyDate: string;
  fromStationId: string;
  toStationId: string;
  fromStopOrder: number;
  toStopOrder: number;
  seatIds: string[];
  totalAmountMinor: number;
  currency: string;
  holdExpiresAt: string;
  createdAt?: string;
  cancelReason?: string;
};
type Passenger = { fullName: string; phone?: string; age?: number; gender?: string; seatId?: string };
type Seat = { _id: string; coachCode: string; seatNumber: string; classCode: string };
type BookingDetail = { data: { booking: Booking; passengers: Passenger[]; allocations: unknown[]; seats: Seat[] } };

function useCountdown(targetIso?: string) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return useMemo(() => {
    if (!targetIso) return null;
    const ms = new Date(targetIso).getTime() - now;
    if (Number.isNaN(ms)) return null;
    const clamped = Math.max(0, ms);
    const totalSec = Math.floor(clamped / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return { ms: clamped, label: `${m}:${String(s).padStart(2, "0")}`, expired: ms <= 0 };
  }, [targetIso, now]);
}

export default function BookingConfirmationPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [data, setData] = useState<BookingDetail["data"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const countdown = useCountdown(data?.booking.holdExpiresAt);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<BookingDetail>(`/bookings/${params.id}`);
      setData(res.data);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) { router.push("/login"); return; }
      setError(err.message || "Failed to load booking");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!authLoading && !user) { router.push("/login"); return; }
    if (user) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, params.id]);

  async function cancelBooking() {
    if (!data) return;
    if (!confirm("Cancel this booking?")) return;
    setCanceling(true);
    setNotice(null);
    try {
      await apiFetch(`/bookings/${data.booking._id}/cancel`, { method: "POST", body: JSON.stringify({ reason: "Cancelled by passenger" }) });
      setNotice("Booking cancelled.");
      await load();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Cancellation failed");
    } finally {
      setCanceling(false);
    }
  }

  if (authLoading || loading) return <main className="mx-auto max-w-4xl px-4 py-10"><p className="text-navy-700">Loading booking...</p></main>;
  if (error) return <main className="mx-auto max-w-4xl px-4 py-10"><p className="rounded-md border border-red-200 bg-red-50 p-4 text-red-700">{error}</p><Link className="mt-4 inline-block text-coral-600 underline" href="/bookings">Back to bookings</Link></main>;
  if (!data) return null;

  const { booking, passengers, seats } = data;
  const canCancel = booking.status === "pending_payment" && !(countdown?.expired);
  const holdExpired = booking.status === "pending_payment" && countdown?.expired;

  return (
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <Link href="/bookings" className="text-sm text-coral-600 underline">← My bookings</Link>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-coral-600">Booking confirmation</p>
          <h1 className="mt-2 font-display text-4xl font-semibold text-navy-950">{booking.bookingRef}</h1>
          <p className="mt-2 text-navy-700">Review your reservation details. Payment is not collected in this milestone.</p>
        </div>
        <span className={`rounded-full px-4 py-2 text-sm font-semibold ${booking.status === "confirmed" ? "bg-green-100 text-green-800" : booking.status === "pending_payment" ? "bg-amber-100 text-amber-800" : booking.status === "cancelled" ? "bg-red-100 text-red-700" : "bg-gray-100 text-gray-700"}`}>
          {booking.status.replace("_", " ")}
        </span>
      </div>

      {notice && <div className="mt-4 rounded-md border border-[#D6DDE6] bg-white p-3 text-sm text-navy-900">{notice}</div>}

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5">
          <p className="text-xs uppercase tracking-wide text-navy-700">Journey date</p>
          <p className="mt-2 text-xl font-semibold text-navy-950">{booking.journeyDate}</p>
        </div>
        <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5">
          <p className="text-xs uppercase tracking-wide text-navy-700">Total fare (server-calculated)</p>
          <p className="mt-2 text-xl font-semibold text-navy-950">{booking.currency} {booking.totalAmountMinor.toLocaleString()}</p>
          <p className="text-xs text-navy-700 mt-1">Fare is calculated by backend at booking time.</p>
        </div>
        <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5">
          <p className="text-xs uppercase tracking-wide text-navy-700">Hold / expiry</p>
          {booking.status === "pending_payment" ? (
            <>
              <p className={`mt-2 text-2xl font-semibold ${holdExpired ? "text-red-700" : "text-amber-700"}`}>{countdown?.label ?? "—"}</p>
              <p className="text-xs text-navy-700 mt-1">{holdExpired ? "Hold expired. Seats will be released." : `Hold expires at ${new Date(booking.holdExpiresAt).toLocaleString()}`}</p>
            </>
          ) : (
            <p className="mt-2 text-sm text-navy-700">{booking.status === "expired" ? "Hold expired." : booking.status === "cancelled" ? "Booking cancelled." : "No active hold."}</p>
          )}
        </div>
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5">
          <h2 className="font-display text-xl font-semibold text-navy-950">Selected seats</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {seats.length > 0 ? seats.map((s) => (
              <span key={s._id} className="rounded-full bg-ivory-100 px-3 py-1 text-sm text-navy-900">{s.coachCode}-{s.seatNumber} <span className="text-navy-700">({s.classCode})</span></span>
            )) : booking.seatIds.map((id) => <span key={id} className="rounded-full bg-ivory-100 px-3 py-1 text-sm text-navy-900">{id}</span>)}
          </div>
          <p className="mt-4 text-sm text-navy-700">Segment stop order: {booking.fromStopOrder} → {booking.toStopOrder}</p>
        </div>
        <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5">
          <h2 className="font-display text-xl font-semibold text-navy-950">Passenger</h2>
          {passengers.map((p, i) => (
            <div key={i} className="mt-3 text-sm text-navy-900">
              <p className="font-medium">{p.fullName}</p>
              <p className="text-navy-700">{[p.phone, p.age != null ? `Age ${p.age}` : null, p.gender].filter(Boolean).join(" · ") || "No extra details"}</p>
            </div>
          ))}
          {passengers.length === 0 && <p className="mt-3 text-sm text-navy-700">No passenger record found.</p>}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        {canCancel && <button className={buttonClass + " bg-red-700 hover:bg-red-800"} onClick={() => void cancelBooking()} disabled={canceling}>{canceling ? "Cancelling..." : "Cancel booking"}</button>}
        {holdExpired && booking.status === "pending_payment" && <p className="text-sm text-red-700">This hold has expired. Refresh to see updated status.</p>}
        <button className="rounded-md border border-[#D6DDE6] px-4 py-3 text-sm font-medium text-navy-900 hover:bg-ivory-100" onClick={() => void load()}>Refresh</button>
      </div>
    </main>
  );
}
