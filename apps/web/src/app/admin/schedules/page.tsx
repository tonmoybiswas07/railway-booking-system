"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";
import { Card, Field, Pager, StateBlock, Table, buttonClass, inputClass, secondaryButtonClass } from "@/components/admin-ui";

type Meta = { page: number; totalPages: number; total: number };
type Ref = { _id: string; name?: string; code?: string; trainNumber?: string };
type CoachTemplate = { coachCode: string; classCode: string; seatCount: number };
type Schedule = { _id: string; scheduleCode: string; trainId: Ref | string; routeId: Ref | string; departureTime: string; arrivalTime: string; operatingDays: number[]; status: "active" | "inactive"; coachTemplate: CoachTemplate[] };
type Occurrence = { _id: string; journeyDate: string; status: string; departureAt: string; arrivalAt: string };

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const emptyCoach = (): CoachTemplate => ({ coachCode: "", classCode: "AC", seatCount: 40 });

export default function AdminSchedulesPage() {
  const [trains, setTrains] = useState<Ref[]>([]);
  const [routes, setRoutes] = useState<Ref[]>([]);
  const [items, setItems] = useState<Schedule[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Schedule | null>(null);
  const [form, setForm] = useState({ scheduleCode: "", trainId: "", routeId: "", departureTime: "08:00", arrivalTime: "12:00", operatingDays: [1,2,3,4,5] as number[], status: "active" as "active"|"inactive", coachTemplate: [emptyCoach()] });
  const [occScheduleId, setOccScheduleId] = useState<string | null>(null);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [journeyDate, setJourneyDate] = useState("");
  const [occMsg, setOccMsg] = useState<string | null>(null);

  const loadRefs = useCallback(async () => {
    const [t, r] = await Promise.all([
      apiFetch<{ data: Ref[] }>("/admin/trains?limit=100&isActive=true"),
      apiFetch<{ data: Ref[] }>("/admin/routes?limit=100&isActive=true"),
    ]);
    setTrains(t.data); setRoutes(r.data);
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res = await apiFetch<{ data: Schedule[]; meta: Meta }>(`/admin/schedules?page=${page}&limit=10`);
      setItems(res.data); setMeta(res.meta);
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load schedules"); }
    finally { setLoading(false); }
  }, [page]);

  useEffect(() => { void loadRefs(); }, [loadRefs]);
  useEffect(() => { void load(); }, [load]);

  function reset() {
    setEditing(null);
    setForm({ scheduleCode: "", trainId: "", routeId: "", departureTime: "08:00", arrivalTime: "12:00", operatingDays: [1,2,3,4,5], status: "active", coachTemplate: [emptyCoach()] });
  }

  function startEdit(s: Schedule) {
    setEditing(s);
    setForm({
      scheduleCode: s.scheduleCode,
      trainId: typeof s.trainId === "string" ? s.trainId : s.trainId._id,
      routeId: typeof s.routeId === "string" ? s.routeId : s.routeId._id,
      departureTime: s.departureTime, arrivalTime: s.arrivalTime,
      operatingDays: s.operatingDays, status: s.status,
      coachTemplate: s.coachTemplate?.length ? s.coachTemplate : [emptyCoach()],
    });
  }

  function toggleDay(day: number) {
    setForm((f) => ({ ...f, operatingDays: f.operatingDays.includes(day) ? f.operatingDays.filter((d) => d !== day) : [...f.operatingDays, day].sort() }));
  }

  function updateCoach(i: number, patch: Partial<CoachTemplate>) {
    setForm((f) => ({ ...f, coachTemplate: f.coachTemplate.map((c, idx) => idx === i ? { ...c, ...patch } : c) }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    try {
      const body = { ...form, coachTemplate: form.coachTemplate.filter((c) => c.coachCode.trim()) };
      if (editing) await apiFetch(`/admin/schedules/${editing._id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await apiFetch("/admin/schedules", { method: "POST", body: JSON.stringify(body) });
      reset(); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Save failed"); }
  }

  async function loadOccurrences(scheduleId: string) {
    setOccScheduleId(scheduleId); setOccMsg(null);
    try {
      const res = await apiFetch<{ data: Occurrence[] }>(`/admin/schedules/${scheduleId}/occurrences`);
      setOccurrences(res.data);
    } catch (e) { setOccMsg(e instanceof Error ? e.message : "Failed to load occurrences"); }
  }

  async function generateOccurrence() {
    if (!occScheduleId || !journeyDate) { setOccMsg("Select a schedule and journey date."); return; }
    setOccMsg(null);
    try {
      const res = await apiFetch<{ data: { seatsGenerated: number; idempotent?: boolean } }>(`/admin/schedules/${occScheduleId}/occurrences`, { method: "POST", body: JSON.stringify({ journeyDate }) });
      setOccMsg(`${res.data.idempotent ? "Existing occurrence reused" : "Occurrence generated"}. Seats generated/available: ${res.data.seatsGenerated}.`);
      await loadOccurrences(occScheduleId);
    } catch (e) { setOccMsg(e instanceof Error ? e.message : "Generation failed"); }
  }

  const refLabel = (v: Ref | string, kind: "train" | "route") => {
    if (typeof v === "string") return v.slice(-6);
    if (kind === "train") return `${v.trainNumber ?? ""} ${v.name ?? ""}`.trim();
    return `${v.code ?? ""} ${v.name ?? ""}`.trim();
  };

  return (
    <div className="space-y-6">
      <Card title={editing ? "Edit schedule" : "Create schedule"} description="Coach template defines coaches/seats generated per journey occurrence (inventory is created when you generate an occurrence).">
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Schedule code"><input className={inputClass} value={form.scheduleCode} onChange={(e) => setForm({ ...form, scheduleCode: e.target.value })} required /></Field>
            <Field label="Train">
              <select className={inputClass} value={form.trainId} onChange={(e) => setForm({ ...form, trainId: e.target.value })} required>
                <option value="">Select train</option>
                {trains.map((t) => <option key={t._id} value={t._id}>{t.trainNumber} — {t.name}</option>)}
              </select>
            </Field>
            <Field label="Route">
              <select className={inputClass} value={form.routeId} onChange={(e) => setForm({ ...form, routeId: e.target.value })} required>
                <option value="">Select route</option>
                {routes.map((r) => <option key={r._id} value={r._id}>{r.code} — {r.name}</option>)}
              </select>
            </Field>
            <Field label="Departure (HH:mm)"><input className={inputClass} value={form.departureTime} onChange={(e) => setForm({ ...form, departureTime: e.target.value })} placeholder="08:00" required /></Field>
            <Field label="Arrival (HH:mm)"><input className={inputClass} value={form.arrivalTime} onChange={(e) => setForm({ ...form, arrivalTime: e.target.value })} placeholder="13:30" required /></Field>
            <Field label="Status"><select className={inputClass} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as "active" | "inactive" })}><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>
          </div>
          <div>
            <span className="text-sm font-medium text-navy-900">Operating days</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {dayNames.map((name, i) => (
                <button key={name} type="button" onClick={() => toggleDay(i)} className={`rounded-full px-3 py-1 text-sm border ${form.operatingDays.includes(i) ? "bg-navy-950 text-white border-navy-950" : "border-[#D6DDE6] text-navy-700"}`}>{name}</button>
              ))}
            </div>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-navy-900">Coach template (seat layout)</h3><button type="button" className={secondaryButtonClass} onClick={() => setForm((f) => ({ ...f, coachTemplate: [...f.coachTemplate, emptyCoach()] }))}>Add coach</button></div>
            {form.coachTemplate.map((c, i) => (
              <div key={i} className="grid gap-2 rounded-xl border border-[#E7E2DA] p-3 sm:grid-cols-4">
                <Field label="Coach code"><input className={inputClass} value={c.coachCode} onChange={(e) => updateCoach(i, { coachCode: e.target.value })} placeholder="A1" /></Field>
                <Field label="Class"><input className={inputClass} value={c.classCode} onChange={(e) => updateCoach(i, { classCode: e.target.value })} placeholder="AC / SNIGDHA / S_CHAIR" /></Field>
                <Field label="Seat count"><input className={inputClass} type="number" min={1} max={200} value={c.seatCount} onChange={(e) => updateCoach(i, { seatCount: Number(e.target.value) })} /></Field>
                <div className="flex items-end"><button type="button" className="rounded-md border border-red-200 px-3 py-2 text-sm text-red-700" onClick={() => setForm((f) => ({ ...f, coachTemplate: f.coachTemplate.filter((_, idx) => idx !== i) }))} disabled={form.coachTemplate.length <= 1}>Remove</button></div>
              </div>
            ))}
          </div>
          {error && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          <div className="flex gap-2"><button className={buttonClass} type="submit">{editing ? "Update schedule" : "Create schedule"}</button>{editing && <button type="button" className={secondaryButtonClass} onClick={reset}>Cancel</button>}</div>
        </form>
      </Card>

      <Card title="Schedules">
        <StateBlock loading={loading} error={null} empty={!loading && items.length === 0} />
        {!loading && items.length > 0 && (
          <Table headers={["Code", "Train", "Route", "Time", "Days", "Coaches", "Status", "Actions"]} rows={items.map((s) => [
            <strong key="c">{s.scheduleCode}</strong>,
            refLabel(s.trainId, "train"),
            refLabel(s.routeId, "route"),
            `${s.departureTime} → ${s.arrivalTime}`,
            <span key="d" className="text-xs">{s.operatingDays.map((d) => dayNames[d]).join(", ")}</span>,
            <span key="ct" className="text-xs">{s.coachTemplate?.map((c) => `${c.coachCode}(${c.seatCount})`).join(", ") || "—"}</span>,
            <span key="s" className={s.status === "active" ? "text-green-700" : "text-red-700"}>{s.status}</span>,
            <div key="a" className="flex flex-wrap gap-2"><button className={secondaryButtonClass} onClick={() => startEdit(s)}>Edit</button><button className={secondaryButtonClass} onClick={() => void loadOccurrences(s._id)}>Occurrences</button></div>,
          ])} />
        )}
        <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
      </Card>

      <Card title="Occurrences & seat generation" description="Generate a service occurrence for a journey date. Seats are created from the schedule coach template (unique per occurrence).">
        <div className="grid gap-3 sm:grid-cols-[1fr_220px_auto]">
          <select className={inputClass} value={occScheduleId ?? ""} onChange={(e) => setOccScheduleId(e.target.value || null)}>
            <option value="">Select schedule</option>
            {items.map((s) => <option key={s._id} value={s._id}>{s.scheduleCode}</option>)}
          </select>
          <input className={inputClass} type="date" value={journeyDate} onChange={(e) => setJourneyDate(e.target.value)} />
          <button className={buttonClass} type="button" onClick={() => void generateOccurrence()}>Generate</button>
        </div>
        {occMsg && <div className="mt-3 rounded-md border border-[#D6DDE6] bg-ivory-50 p-3 text-sm text-navy-800">{occMsg}</div>}
        <div className="mt-4">
          {occScheduleId ? (
            occurrences.length === 0 ? <p className="text-sm text-navy-700">No occurrences found for this schedule.</p> : (
              <Table headers={["Journey date", "Status", "Departure", "Arrival", "Coaches/Seats"]} rows={occurrences.map((o) => [
                o.journeyDate, o.status, new Date(o.departureAt).toLocaleString(), new Date(o.arrivalAt).toLocaleString(),
                <Link key="l" className="text-coral-600 underline" href={`/admin/occurrences/${o._id}`}>View coaches & seats</Link>,
              ])} />
            )
          ) : <p className="text-sm text-navy-700">Select a schedule and click “Occurrences”.</p>}
        </div>
      </Card>
    </div>
  );
}
