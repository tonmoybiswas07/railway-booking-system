"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import {
  Card,
  ConfirmDialog,
  Field,
  SuperAdminGuard,
  buttonClass,
  inputClass,
  secondaryButtonClass,
} from "@/components/admin-ui";
import { LoadingState, Notice, PageHeading } from "@/components/passenger-ui";
import { formatDateTime } from "@/lib/passenger";
import { shortId, type SystemSetting } from "@/lib/admin";

type PendingChange = {
  key: string;
  label: string;
  from: number;
  to: number;
};

export default function AdminSettingsPage() {
  return (
    <SuperAdminGuard>
      <AdminSettingsContent />
    </SuperAdminGuard>
  );
}

function AdminSettingsContent() {
  const [settings, setSettings] = useState<SystemSetting[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingChanges, setPendingChanges] = useState<PendingChange[] | null>(null);

  const applySettings = useCallback((next: SystemSetting[]) => {
    setSettings(next);
    setDrafts(Object.fromEntries(next.map((setting) => [setting.key, String(setting.value)])));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ data: { settings: SystemSetting[] } }>("/admin/settings");
      applySettings(res.data.settings);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, [applySettings]);

  useEffect(() => {
    void load();
  }, [load]);

  function prepareSave() {
    setFormError(null);
    setNotice(null);
    const changes: PendingChange[] = [];
    for (const setting of settings) {
      const raw = (drafts[setting.key] ?? "").trim();
      if (!/^-?\d+$/.test(raw)) {
        setFormError(`${setting.label} must be a whole number.`);
        return;
      }
      const value = Number(raw);
      if (!Number.isInteger(value) || value < setting.min || value > setting.max) {
        setFormError(
          `${setting.label} must be a whole number between ${setting.min} and ${setting.max}.`,
        );
        return;
      }
      if (value !== setting.value) {
        changes.push({
          key: setting.key,
          label: setting.label,
          from: setting.value,
          to: value,
        });
      }
    }
    if (changes.length === 0) {
      setFormError("No settings have changed.");
      return;
    }
    setPendingChanges(changes);
  }

  async function confirmSave() {
    if (!pendingChanges) return;
    setSaving(true);
    setFormError(null);
    setNotice(null);
    try {
      const payload = Object.fromEntries(pendingChanges.map((change) => [change.key, change.to]));
      const res = await apiFetch<{ data: { settings: SystemSetting[]; updatedKeys: string[] } }>(
        "/admin/settings",
        {
          method: "PATCH",
          body: JSON.stringify({ settings: payload }),
        },
      );
      applySettings(res.data.settings);
      setNotice(
        `Updated ${res.data.updatedKeys.length} setting${res.data.updatedKeys.length === 1 ? "" : "s"}. Every change was recorded in the audit log.`,
      );
      setPendingChanges(null);
    } catch (e) {
      setPendingChanges(null);
      setFormError(e instanceof Error ? e.message : "Failed to update settings");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-5">
        <PageHeading
          eyebrow="Super admin"
          title="System settings"
          description="Manage approved operational settings. Every change is validated and audited."
        />
        <LoadingState label="Loading settings..." />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-5">
        <PageHeading
          eyebrow="Super admin"
          title="System settings"
          description="Manage approved operational settings. Every change is validated and audited."
        />
        <Notice tone="error">
          {error}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      </div>
    );
  }

  const changedKeys = new Set(
    settings
      .filter((setting) => (drafts[setting.key] ?? "").trim() !== String(setting.value))
      .map((setting) => setting.key),
  );

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Super admin"
        title="System settings"
        description="Only approved settings can be changed here. Values are validated against their allowed range, applied to new operations, and every update is recorded in the audit log."
        actions={
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => void load()}
            disabled={loading || saving}
          >
            Reload
          </button>
        }
      />

      {notice && <Notice tone="success">{notice}</Notice>}
      {formError && <Notice tone="error">{formError}</Notice>}

      <Notice tone="info">
        Changes apply to new booking holds and cancellation checks. Existing bookings keep the rules
        evaluated when they were created or cancelled. Out-of-range or unknown settings are rejected
        by the backend.
      </Notice>

      <Card
        title="Approved settings"
        description="Edit the numeric values below and review the confirmation before saving."
      >
        <div className="space-y-4">
          {settings.map((setting) => {
            const draft = drafts[setting.key] ?? String(setting.value);
            const changed = changedKeys.has(setting.key);
            return (
              <div
                key={setting.key}
                className={`rounded-xl border p-4 ${
                  changed ? "border-coral-500 bg-coral-50/40" : "border-[#E7E2DA] bg-ivory-50"
                }`}
              >
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_190px]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-navy-950">{setting.label}</h3>
                      {changed && (
                        <span className="rounded-full bg-coral-500 px-2 py-0.5 text-[11px] font-semibold text-white">
                          Changed
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-navy-700">{setting.description}</p>
                    <p className="mt-2 text-xs text-navy-700">
                      Key: <code className="rounded bg-white px-1 py-0.5">{setting.key}</code> · Range{" "}
                      {setting.min}–{setting.max} · Default {setting.defaultValue}
                    </p>
                    <p className="mt-1 text-xs text-navy-700">
                      Last updated {formatDateTime(setting.updatedAt)}
                      {setting.updatedBy ? ` by ${shortId(setting.updatedBy)}` : ""}
                    </p>
                  </div>
                  <div>
                    <Field label="Value">
                      <input
                        className={inputClass}
                        type="number"
                        min={setting.min}
                        max={setting.max}
                        step={1}
                        value={draft}
                        disabled={saving}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [setting.key]: e.target.value }))
                        }
                      />
                    </Field>
                    <p className="mt-1 text-xs text-navy-700">
                      Current saved value: <span className="font-medium">{setting.value}</span>
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={buttonClass}
            onClick={prepareSave}
            disabled={saving || changedKeys.size === 0}
          >
            {saving ? "Saving..." : "Review & save changes"}
          </button>
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => {
              applySettings(settings);
              setFormError(null);
            }}
            disabled={saving || changedKeys.size === 0}
          >
            Discard edits
          </button>
          <span className="text-sm text-navy-700 sm:ml-auto">
            {changedKeys.size === 0
              ? "No pending changes"
              : `${changedKeys.size} pending change${changedKeys.size === 1 ? "" : "s"}`}
          </span>
        </div>
      </Card>

      <ConfirmDialog
        open={pendingChanges !== null}
        title="Update system settings?"
        message={
          pendingChanges
            ? `${pendingChanges
                .map((change) => `${change.label}: ${change.from} → ${change.to}`)
                .join("; ")}. These changes apply to new operations and are recorded in the audit log.`
            : ""
        }
        onCancel={() => setPendingChanges(null)}
        onConfirm={confirmSave}
      />
    </div>
  );
}
