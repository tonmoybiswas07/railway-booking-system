"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { fetchAllActiveStations } from "@/lib/stations";
import { Card, ConfirmDialog, Field, Pager, StateBlock, Table, buttonClass, inputClass, secondaryButtonClass } from "@/components/admin-ui";

type Meta = { page: number; totalPages: number; total: number };
type Station = { _id: string; code: string; name: string };
type RouteStop = { stationId: string; stopOrder: number; arrivalOffsetMinutes: number | null; departureOffsetMinutes: number | null; dayOffset: number };
type Route = { _id: string; code: string; name: string; isActive: boolean; stops: Array<{ stationId: Station | string; stopOrder: number; arrivalOffsetMinutes?: number | null; departureOffsetMinutes?: number | null; dayOffset: number }> };

const emptyStop = (order: number): RouteStop => ({ stationId: "", stopOrder: order, arrivalOffsetMinutes: order === 1 ? null : 0, departureOffsetMinutes: 0, dayOffset: 0 });

export default function AdminRoutesPage() {
  const [stations, setStations] = useState<Station[]>([]);
  const [items, setItems] = useState<Route[]>([]);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Route | null>(null);
  const [form, setForm] = useState({ code: "", name: "", isActive: true, stops: [emptyStop(1), emptyStop(2)] as RouteStop[] });

  const loadStations = useCallback(async () => {
    const list = await fetchAllActiveStations();
    setStations(list);
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (q) params.set("q", q);
      const res = await apiFetch<{ data: Route[]; meta: Meta }>(`/admin/routes?${params.toString()}`);
      setItems(res.data); setMeta(res.meta);
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load routes"); }
    finally { setLoading(false); }
  }, [page, q]);

  useEffect(() => { void loadStations(); }, [loadStations]);
  useEffect(() => { void load(); }, [load]);

  function reset() { setEditing(null); setForm({ code: "", name: "", isActive: true, stops: [emptyStop(1), emptyStop(2)] }); }

  function startEdit(r: Route) {
    setEditing(r);
    setForm({
      code: r.code, name: r.name, isActive: r.isActive,
      stops: r.stops.map((s) => ({
        stationId: typeof s.stationId === "string" ? s.stationId : s.stationId._id,
        stopOrder: s.stopOrder,
        arrivalOffsetMinutes: s.arrivalOffsetMinutes ?? null,
        departureOffsetMinutes: s.departureOffsetMinutes ?? null,
        dayOffset: s.dayOffset ?? 0,
      })).sort((a,b)=>a.stopOrder-b.stopOrder),
    });
  }

  function updateStop(i: number, patch: Partial<RouteStop>) {
    setForm((f) => {
      const stops = f.stops.map((s, idx) => idx === i ? { ...s, ...patch } : s);
      return { ...f, stops };
    });
  }

  function addStop() {
    setForm((f) => ({ ...f, stops: [...f.stops, { ...emptyStop(f.stops.length + 1), arrivalOffsetMinutes: 0, departureOffsetMinutes: 0 }] }));
  }
  function removeStop(i: number) {
    setForm((f) => {
      const stops = f.stops.filter((_, idx) => idx !== i).map((s, idx) => ({ ...s, stopOrder: idx + 1 }));
      if (stops.length > 0) { stops[0].arrivalOffsetMinutes = null; stops[stops.length - 1].departureOffsetMinutes = null; }
      return { ...f, stops };
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    try {
      const stops = form.stops.map((s, idx) => ({
        stationId: s.stationId,
        stopOrder: idx + 1,
        arrivalOffsetMinutes: idx === 0 ? null : (s.arrivalOffsetMinutes === null ? null : Number(s.arrivalOffsetMinutes)),
        departureOffsetMinutes: idx === form.stops.length - 1 ? null : (s.departureOffsetMinutes === null ? null : Number(s.departureOffsetMinutes)),
        dayOffset: Number(s.dayOffset || 0),
      }));
      const body = { code: form.code, name: form.name, isActive: form.isActive, stops };
      if (editing) await apiFetch(`/admin/routes/${editing._id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await apiFetch("/admin/routes", { method: "POST", body: JSON.stringify(body) });
      reset(); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Save failed"); }
  }

  async function deactivate(id: string) {
    try { await apiFetch(`/admin/routes/${id}`, { method: "DELETE" }); setConfirmId(null); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Deactivation failed"); setConfirmId(null); }
  }

  return (
    <div className="space-y-6">
      <Card title={editing ? "Edit route" : "Create route"} description="Define ordered stops. Origin has no arrival; destination has no departure. Offsets are minutes from origin departure.">
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Route code"><input className={inputClass} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required /></Field>
            <Field label="Name"><input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
            <Field label="Status"><select className={inputClass} value={String(form.isActive)} onChange={(e) => setForm({ ...form, isActive: e.target.value === "true" })}><option value="true">Active</option><option value="false">Inactive</option></select></Field>
          </div>
          <div className="space-y-3">
            <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-navy-900">Stops (ordered)</h3><button type="button" className={secondaryButtonClass} onClick={addStop}>Add stop</button></div>
            {form.stops.map((s, i) => (
              <div key={i} className="grid gap-2 rounded-xl border border-[#E7E2DA] p-3 sm:grid-cols-6">
                <div className="sm:col-span-2">
                  <label className="text-xs text-navy-700">Station</label>
                  <select className={inputClass} value={s.stationId} onChange={(e) => updateStop(i, { stationId: e.target.value })} required>
                    <option value="">Select station</option>
                    {stations.map((st) => <option key={st._id} value={st._id}>{st.code} — {st.name}</option>)}
                  </select>
                </div>
                <div><label className="text-xs text-navy-700">Order</label><input className={inputClass} value={i + 1} readOnly /></div>
                <div><label className="text-xs text-navy-700">Arrival min</label><input className={inputClass} type="number" min={0} value={s.arrivalOffsetMinutes ?? ""} disabled={i===0} onChange={(e) => updateStop(i, { arrivalOffsetMinutes: e.target.value === "" ? null : Number(e.target.value) })} /></div>
                <div><label className="text-xs text-navy-700">Departure min</label><input className={inputClass} type="number" min={0} value={s.departureOffsetMinutes ?? ""} disabled={i===form.stops.length-1} onChange={(e) => updateStop(i, { departureOffsetMinutes: e.target.value === "" ? null : Number(e.target.value) })} /></div>
                <div className="flex items-end gap-2">
                  <div className="flex-1"><label className="text-xs text-navy-700">Day offset</label><input className={inputClass} type="number" min={0} value={s.dayOffset} onChange={(e) => updateStop(i, { dayOffset: Number(e.target.value) })} /></div>
                  <button type="button" className="rounded-md border border-red-200 px-2 py-2 text-sm text-red-700" onClick={() => removeStop(i)} disabled={form.stops.length <= 2}>X</button>
                </div>
              </div>
            ))}
          </div>
          {error && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          <div className="flex gap-2"><button className={buttonClass} type="submit">{editing ? "Update route" : "Create route"}</button>{editing && <button type="button" className={secondaryButtonClass} onClick={reset}>Cancel</button>}</div>
        </form>
      </Card>

      <Card title="Routes" description="Route station ordering is validated server-side.">
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto]">
          <input className={inputClass} placeholder="Search routes..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <button className={secondaryButtonClass} onClick={() => void load()}>Refresh</button>
        </div>
        <StateBlock loading={loading} error={null} empty={!loading && items.length === 0} />
        {!loading && items.length > 0 && (
          <Table headers={["Code", "Name", "Stops", "Status", "Actions"]} rows={items.map((r) => [
            <strong key="c">{r.code}</strong>, r.name,
            <span key="st" className="text-xs text-navy-700">{r.stops.map((s) => (typeof s.stationId === "string" ? s.stationId.slice(-4) : s.stationId.code)).join(" → ")}</span>,
            <span key="s" className={r.isActive ? "text-green-700" : "text-red-700"}>{r.isActive ? "Active" : "Inactive"}</span>,
            <div key="a" className="flex gap-2"><button className={secondaryButtonClass} onClick={() => startEdit(r)}>Edit</button><button className="rounded-md border border-red-200 px-3 py-2 text-sm text-red-700" onClick={() => setConfirmId(r._id)}>Deactivate</button></div>,
          ])} />
        )}
        <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
      </Card>

      <ConfirmDialog open={Boolean(confirmId)} title="Deactivate route?" message="Referenced routes are deactivated to preserve historical schedules/bookings." onCancel={() => setConfirmId(null)} onConfirm={() => {
          if (confirmId) void deactivate(confirmId);
        }} />
    </div>
  );
}
