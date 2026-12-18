"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Card, ConfirmDialog, Field, Pager, StateBlock, Table, buttonClass, inputClass, secondaryButtonClass } from "@/components/admin-ui";

type Train = { _id: string; trainNumber: string; name: string; isActive: boolean };
type ListResponse = { data: Train[]; meta: { page: number; totalPages: number; total: number } };

export default function AdminTrainsPage() {
  const [items, setItems] = useState<Train[]>([]);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Train | null>(null);
  const [form, setForm] = useState({ trainNumber: "", name: "", isActive: true });

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (q) params.set("q", q);
      if (status) params.set("isActive", status);
      const res = await apiFetch<ListResponse>(`/admin/trains?${params.toString()}`);
      setItems(res.data); setMeta(res.meta);
    } catch (e) { setError(e instanceof Error ? e.message : "Failed to load trains"); }
    finally { setLoading(false); }
  }, [page, q, status]);

  useEffect(() => { void load(); }, [load]);

  function startEdit(t: Train) { setEditing(t); setForm({ trainNumber: t.trainNumber, name: t.name, isActive: t.isActive }); }
  function resetForm() { setEditing(null); setForm({ trainNumber: "", name: "", isActive: true }); }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(null);
    try {
      if (editing) await apiFetch(`/admin/trains/${editing._id}`, { method: "PATCH", body: JSON.stringify(form) });
      else await apiFetch("/admin/trains", { method: "POST", body: JSON.stringify(form) });
      resetForm(); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Save failed"); }
  }

  async function deactivate(id: string) {
    try { await apiFetch(`/admin/trains/${id}`, { method: "DELETE" }); setConfirmId(null); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Deactivation failed"); setConfirmId(null); }
  }

  return (
    <div className="space-y-6">
      <Card title={editing ? "Edit train" : "Create train"}>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label="Train number"><input className={inputClass} value={form.trainNumber} onChange={(e) => setForm({ ...form, trainNumber: e.target.value })} required /></Field>
          <Field label="Name"><input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
          <Field label="Status"><select className={inputClass} value={String(form.isActive)} onChange={(e) => setForm({ ...form, isActive: e.target.value === "true" })}><option value="true">Active</option><option value="false">Inactive</option></select></Field>
          <div className="flex items-end gap-2">
            <button className={buttonClass} type="submit">{editing ? "Update" : "Create"}</button>
            {editing && <button className={secondaryButtonClass} type="button" onClick={resetForm}>Cancel</button>}
          </div>
        </form>
      </Card>

      <Card title="Trains" description="Manage unique train numbers and active status.">
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_180px_auto]">
          <input className={inputClass} placeholder="Search by number or name..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select className={inputClass} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option><option value="true">Active</option><option value="false">Inactive</option></select>
          <button className={secondaryButtonClass} onClick={() => void load()}>Refresh</button>
        </div>
        <StateBlock loading={loading} error={error} empty={!loading && !error && items.length === 0} />
        {!loading && !error && items.length > 0 && (
          <Table headers={["Train #", "Name", "Status", "Actions"]} rows={items.map((t) => [
            <strong key="n">{t.trainNumber}</strong>, t.name,
            <span key="s" className={t.isActive ? "text-green-700" : "text-red-700"}>{t.isActive ? "Active" : "Inactive"}</span>,
            <div key="a" className="flex gap-2"><button className={secondaryButtonClass} onClick={() => startEdit(t)}>Edit</button><button className="rounded-md border border-red-200 px-3 py-2 text-sm text-red-700" onClick={() => setConfirmId(t._id)}>Deactivate</button></div>,
          ])} />
        )}
        <Pager page={meta.page} totalPages={meta.totalPages} onPage={setPage} />
      </Card>

      <ConfirmDialog open={Boolean(confirmId)} title="Deactivate train?" message="Referenced trains are deactivated to preserve historical schedules/bookings." onCancel={() => setConfirmId(null)} onConfirm={() => {
          if (confirmId) void deactivate(confirmId);
        }} />
    </div>
  );
}
