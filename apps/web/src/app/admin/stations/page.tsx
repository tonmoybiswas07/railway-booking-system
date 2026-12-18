"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Card, ConfirmDialog, Field, Pager, StateBlock, Table, buttonClass, inputClass, secondaryButtonClass } from "@/components/admin-ui";

type Station = { _id: string; code: string; name: string; city?: string; isActive: boolean };
type ListResponse = { data: Station[]; meta: { page: number; totalPages: number; total: number } };

export default function AdminStationsPage() {
  const [items, setItems] = useState<Station[]>([]);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Station | null>(null);
  const [form, setForm] = useState({ code: "", name: "", city: "", isActive: true });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (q) params.set("q", q);
      if (status) params.set("isActive", status);
      const res = await apiFetch<ListResponse>(`/stations?${params.toString()}`);
      setItems(res.data);
      setMeta(res.meta);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load stations");
    } finally {
      setLoading(false);
    }
  }, [page, q, status]);

  useEffect(() => { void load(); }, [load]);

  function startEdit(s: Station) {
    setEditing(s);
    setForm({ code: s.code, name: s.name, city: s.city ?? "", isActive: s.isActive });
  }

  function resetForm() {
    setEditing(null);
    setForm({ code: "", name: "", city: "", isActive: true });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const body = { code: form.code, name: form.name, city: form.city || undefined, isActive: form.isActive };
      if (editing) await apiFetch(`/admin/stations/${editing._id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await apiFetch("/admin/stations", { method: "POST", body: JSON.stringify(body) });
      resetForm();
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Save failed"); }
  }

  async function deactivate(id: string) {
    try {
      await apiFetch(`/admin/stations/${id}`, { method: "DELETE" });
      setConfirmId(null);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Deactivation failed"); setConfirmId(null); }
  }

  return (
    <div className="space-y-6">
      <Card title={editing ? "Edit station" : "Create station"}>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label="Code"><input className={inputClass} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required minLength={2} maxLength={10} /></Field>
          <Field label="Name"><input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
          <Field label="City"><input className={inputClass} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
          <Field label="Status"><select className={inputClass} value={String(form.isActive)} onChange={(e) => setForm({ ...form, isActive: e.target.value === "true" })}><option value="true">Active</option><option value="false">Inactive</option></select></Field>
          <div className="flex gap-2 sm:col-span-2">
            <button className={buttonClass} type="submit">{editing ? "Update" : "Create"}</button>
            {editing && <button className={secondaryButtonClass} type="button" onClick={resetForm}>Cancel edit</button>}
          </div>
        </form>
      </Card>

      <Card title="Stations" description="Search by code, name, or city and filter by active state.">
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_180px_auto]">
          <input className={inputClass} placeholder="Search stations..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select className={inputClass} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option><option value="true">Active</option><option value="false">Inactive</option>
          </select>
          <button className={secondaryButtonClass} onClick={() => void load()}>Refresh</button>
        </div>
        <StateBlock loading={loading} error={error} empty={!loading && !error && items.length === 0} />
        {!loading && !error && items.length > 0 && (
          <Table headers={["Code", "Name", "City", "Status", "Actions"]} rows={items.map((s) => [
            <strong key="c">{s.code}</strong>, s.name, s.city ?? "—",
            <span key="s" className={s.isActive ? "text-green-700" : "text-red-700"}>{s.isActive ? "Active" : "Inactive"}</span>,
            <div key="a" className="flex gap-2"><button className={secondaryButtonClass} onClick={() => startEdit(s)}>Edit</button><button className="rounded-md border border-red-200 px-3 py-2 text-sm text-red-700" onClick={() => setConfirmId(s._id)}>Deactivate</button></div>,
          ])} />
        )}
        <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
      </Card>

      <ConfirmDialog open={Boolean(confirmId)} title="Deactivate station?" message="Referenced stations are deactivated to preserve historical booking data." onCancel={() => setConfirmId(null)} onConfirm={() => {
          if (confirmId) void deactivate(confirmId);
        }} />
    </div>
  );
}
