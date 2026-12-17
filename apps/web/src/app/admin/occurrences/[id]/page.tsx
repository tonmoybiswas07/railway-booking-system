"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Card, Pager, StateBlock, Table, inputClass, secondaryButtonClass } from "@/components/admin-ui";

type Coach = { _id: string; coachCode: string; classCode: string; seatCount: number; isActive: boolean };
type Seat = { _id: string; coachCode: string; seatNumber: string; classCode: string; isActive: boolean };
type Meta = { page: number; totalPages: number; total: number };
type Occurrence = { _id: string; journeyDate: string; status: string; departureAt: string; arrivalAt: string; trainId?: { trainNumber: string; name: string }; routeId?: { code: string; name: string } };

export default function OccurrenceDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [occurrence, setOccurrence] = useState<Occurrence | null>(null);
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [coachCode, setCoachCode] = useState("");
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [o, c, s] = await Promise.all([
        apiFetch<{ data: Occurrence }>(`/admin/occurrences/${id}`),
        apiFetch<{ data: Coach[] }>(`/admin/occurrences/${id}/coaches`),
        apiFetch<{ data: Seat[]; meta: Meta }>(`/admin/occurrences/${id}/seats?page=${page}&limit=50${coachCode ? `&coachCode=${encodeURIComponent(coachCode)}` : ""}`),
      ]);
      setOccurrence(o.data); setCoaches(c.data); setSeats(s.data); setMeta(s.meta);
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load occurrence"); }
    finally { setLoading(false); }
  }, [id, page, coachCode]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-6">
      <div><Link href="/admin/schedules" className="text-sm text-coral-600 underline">← Back to schedules</Link></div>
      <Card title="Service occurrence" description="Coach and seat inventory generated for this journey date. Seats are unique per occurrence/coach/seat number.">
        {occurrence && (
          <div className="grid gap-3 text-sm text-navy-800 sm:grid-cols-2 lg:grid-cols-4">
            <div><span className="text-navy-700">Journey date</span><div className="font-semibold">{occurrence.journeyDate}</div></div>
            <div><span className="text-navy-700">Status</span><div className="font-semibold capitalize">{occurrence.status}</div></div>
            <div><span className="text-navy-700">Train</span><div className="font-semibold">{occurrence.trainId ? `${occurrence.trainId.trainNumber} ${occurrence.trainId.name}` : "—"}</div></div>
            <div><span className="text-navy-700">Route</span><div className="font-semibold">{occurrence.routeId ? `${occurrence.routeId.code} ${occurrence.routeId.name}` : "—"}</div></div>
          </div>
        )}
      </Card>

      <Card title="Coaches">
        <StateBlock loading={loading} error={error} empty={!loading && !error && coaches.length === 0} />
        {!loading && !error && coaches.length > 0 && (
          <Table headers={["Coach", "Class", "Seat count", "Active"]} rows={coaches.map((c) => [c.coachCode, c.classCode, String(c.seatCount), c.isActive ? "Yes" : "No"])} />
        )}
      </Card>

      <Card title="Seats" description="Filter by coach code. Seat uniqueness is enforced by the database (occurrence + coach + seat number).">
        <div className="mb-4 flex gap-3">
          <input className={inputClass} placeholder="Filter by coach code (e.g. A1)" value={coachCode} onChange={(e) => { setCoachCode(e.target.value); setPage(1); }} />
          <button className={secondaryButtonClass} onClick={() => void load()}>Refresh</button>
        </div>
        <StateBlock loading={loading && seats.length === 0} error={null} empty={!loading && seats.length === 0} />
        {seats.length > 0 && (
          <Table headers={["Coach", "Seat #", "Class", "Active"]} rows={seats.map((s) => [s.coachCode, s.seatNumber, s.classCode, s.isActive ? "Yes" : "No"])} />
        )}
        <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
      </Card>
    </div>
  );
}
