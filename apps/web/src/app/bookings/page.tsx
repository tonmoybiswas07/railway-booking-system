"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";

type Booking = {
  _id: string;
  bookingRef: string;
  status: "pending_payment" | "confirmed" | "cancelled" | "expired";
  paymentStatus: string;
  journeyDate: string;
  totalAmountMinor: number;
  currency: string;
  holdExpiresAt: string;
  createdAt?: string;
  seatIds: string[];
};

type ListResponse = { data: Booking[]; meta: { page: number; limit: number; total: number; totalPages: number } };

const statuses = ["", "pending_payment", "confirmed", "cancelled", "expired"] as const;

export default function MyBookingsPage() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [meta, setMeta] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [status, setStatus] = useState<string>("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load(nextPage = page, nextStatus = status) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(nextPage), limit: "10" });
      if (nextStatus) params.set("status", nextStatus);
      const res = await apiFetch<ListResponse>(`/bookings/me?${params.toString()}`);
      setBookings(res.data);
      setMeta(res.meta);
      setPage(res.meta.page);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) { router.push("/login"); return; }
      setError(err.message || "Failed to load bookings");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!authLoading && !user) { router.push("/login"); return; }
    if (user) void load(1, status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user]);

  async function cancelBooking(id: string) {
    if (!confirm("Cancel this booking?")) return;
    setBusyId(id);
    setNotice(null);
    try {
      await apiFetch(`/bookings/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason: "Cancelled by passenger" }) });
      setNotice("Booking cancelled.");
      await load(page, status);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Cancellation failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-coral-600">My bookings</p>
          <h1 className="mt-2 font-display text-4xl font-semibold text-navy-950">Booking history</h1>
          <p className="mt-2 text-navy-700">Track reservation status, holds, and cancellations.</p>
        </div>
        <div className="flex items-center gap-3">
          <label className="text-sm text-navy-700">
            Status
            <select className="ml-2 rounded-md border border-[#D6DDE6] px-3 py-2" value={status} onChange={(e) => { const v = e.target.value; setStatus(v); void load(1, v); }}>
              {statuses.map((s) => <option key={s} value={s}>{s || "All"}</option>)}
            </select>
          </label>
        </div>
      </div>

      {notice && <div className="mt-4 rounded-md border border-[#D6DDE6] bg-white p-3 text-sm text-navy-900">{notice}</div>}
      {error && <div className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {loading ? (
        <p className="mt-8 text-navy-700">Loading bookings...</p>
      ) : bookings.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-[#E7E2DA] bg-white p-8 text-center">
          <p className="font-medium text-navy-900">No bookings found.</p>
          <p className="mt-2 text-sm text-navy-700">Search for a train and reserve seats to create a booking.</p>
          <Link href="/search" className="mt-4 inline-block rounded-md bg-navy-950 px-4 py-3 text-sm font-medium text-white">Search trains</Link>
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-[#E7E2DA] bg-white shadow-sm">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-ivory-100 text-navy-700">
              <tr>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Journey</th>
                <th className="px-4 py-3">Seats</th>
                <th className="px-4 py-3">Fare</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Hold expires</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((b) => {
                const holdExpired = b.status === "pending_payment" && new Date(b.holdExpiresAt).getTime() <= Date.now();
                return (
                  <tr key={b._id} className="border-t border-[#EFEAE3]">
                    <td className="px-4 py-3 font-medium text-navy-950">{b.bookingRef}</td>
                    <td className="px-4 py-3 text-navy-700">{b.journeyDate}</td>
                    <td className="px-4 py-3 text-navy-700">{b.seatIds?.length ?? 0}</td>
                    <td className="px-4 py-3 text-navy-900">{b.currency} {b.totalAmountMinor.toLocaleString()}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-1 text-xs font-semibold ${b.status === "confirmed" ? "bg-green-100 text-green-800" : b.status === "pending_payment" ? "bg-amber-100 text-amber-800" : b.status === "cancelled" ? "bg-red-100 text-red-700" : "bg-gray-100 text-gray-700"}`}>
                        {b.status.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-navy-700">{b.status === "pending_payment" ? (holdExpired ? "Expired" : new Date(b.holdExpiresAt).toLocaleString()) : "—"}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        <Link href={`/bookings/${b._id}`} className="rounded-md border border-[#D6DDE6] px-3 py-2 text-xs font-medium hover:bg-ivory-100">View</Link>
                        {b.status === "pending_payment" && !holdExpired && (
                          <button className="rounded-md border border-red-200 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-60" disabled={busyId === b._id} onClick={() => void cancelBooking(b._id)}>
                            {busyId === b._id ? "..." : "Cancel"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {meta.totalPages > 1 && (
        <div className="mt-6 flex items-center justify-between text-sm text-navy-700">
          <span>Page {meta.page} of {meta.totalPages} ({meta.total} total)</span>
          <div className="flex gap-2">
            <button className="rounded-md border border-[#D6DDE6] px-3 py-2 disabled:opacity-60" disabled={page <= 1 || loading} onClick={() => void load(page - 1, status)}>Previous</button>
            <button className="rounded-md border border-[#D6DDE6] px-3 py-2 disabled:opacity-60" disabled={page >= meta.totalPages || loading} onClick={() => void load(page + 1, status)}>Next</button>
          </div>
        </div>
      )}
    </main>
  );
}
