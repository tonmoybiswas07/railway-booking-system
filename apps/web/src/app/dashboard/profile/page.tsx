"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import { Card, Field, buttonClass, inputClass } from "@/components/admin-ui";
import { LoadingState, Notice, PageHeading } from "@/components/passenger-ui";
import { formatDateTime, type PassengerProfile } from "@/lib/passenger";

type FieldErrors = Record<string, string>;

function extractFieldErrors(details: unknown): FieldErrors {
  const result: FieldErrors = {};
  if (!Array.isArray(details)) return result;
  for (const item of details) {
    const detail = item as { path?: string; message?: string };
    if (detail.path && detail.message) result[detail.path] = detail.message;
  }
  return result;
}

export default function ProfilePage() {
  const { user, refresh } = useAuth();
  const [profile, setProfile] = useState<PassengerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [profileErrors, setProfileErrors] = useState<FieldErrors>({});
  const [profileNotice, setProfileNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordErrors, setPasswordErrors] = useState<FieldErrors>({});
  const [passwordNotice, setPasswordNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await apiFetch<{ data: { user: PassengerProfile } }>("/users/me");
      setProfile(res.data.user);
      setName(res.data.user.name);
      setPhone(res.data.user.phone ?? "");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Failed to load profile");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileNotice(null);
    const errors: FieldErrors = {};
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    if (trimmedName.length < 2) errors.name = "Name must be at least 2 characters.";
    if (trimmedName.length > 100) errors.name = "Name must be at most 100 characters.";
    if (trimmedPhone && trimmedPhone.length < 5) errors.phone = "Phone must be at least 5 characters.";
    if (trimmedPhone && trimmedPhone.length > 30) errors.phone = "Phone must be at most 30 characters.";
    setProfileErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const payload: { name?: string; phone?: string } = {};
    if (trimmedName !== (profile?.name ?? "")) payload.name = trimmedName;
    if (trimmedPhone !== (profile?.phone ?? "")) payload.phone = trimmedPhone;
    if (Object.keys(payload).length === 0) {
      setProfileNotice({ tone: "success", text: "No profile changes to save." });
      return;
    }

    setSavingProfile(true);
    try {
      const res = await apiFetch<{ data: { user: PassengerProfile } }>("/users/me", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setProfile(res.data.user);
      setName(res.data.user.name);
      setPhone(res.data.user.phone ?? "");
      await refresh();
      setProfileNotice({ tone: "success", text: "Profile information updated successfully." });
    } catch (err) {
      const apiErr = err as Error & { details?: unknown };
      const fieldErrors = extractFieldErrors(apiErr.details);
      setProfileErrors(fieldErrors);
      setProfileNotice({
        tone: "error",
        text: Object.keys(fieldErrors).length > 0 ? "Please fix the highlighted fields." : apiErr.message || "Profile update failed.",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordNotice(null);
    const errors: FieldErrors = {};
    if (!currentPassword) errors.currentPassword = "Current password is required.";
    if (newPassword.length < 8) errors.newPassword = "New password must be at least 8 characters.";
    if (newPassword.length > 128) errors.newPassword = "New password is too long.";
    if (currentPassword && newPassword && currentPassword === newPassword) {
      errors.newPassword = "New password must be different from current password.";
    }
    if (newPassword !== confirmPassword) errors.confirmPassword = "Passwords do not match.";
    setPasswordErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSavingPassword(true);
    try {
      await apiFetch<{ data: { success: boolean; revokedOtherSessions: number } }>("/users/me/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordNotice({
        tone: "success",
        text: "Password updated. Other active sessions have been signed out.",
      });
    } catch (err) {
      const apiErr = err as Error & { details?: unknown; code?: string };
      const fieldErrors = extractFieldErrors(apiErr.details);
      if (apiErr.code === "BUSINESS_RULE_VIOLATION") {
        fieldErrors.currentPassword = apiErr.message;
      }
      setPasswordErrors(fieldErrors);
      setPasswordNotice({
        tone: "error",
        text:
          apiErr.code === "BUSINESS_RULE_VIOLATION"
            ? apiErr.message
            : Object.keys(fieldErrors).length > 0
              ? "Please fix the highlighted fields."
              : apiErr.message || "Password change failed.",
      });
    } finally {
      setSavingPassword(false);
    }
  }

  const displayed = profile ?? (user as PassengerProfile | null);

  return (
    <div className="space-y-5">
      <PageHeading
        eyebrow="Profile"
        title="Account settings"
        description="View and update your passenger profile and change your account password securely."
      />

      {loading && !profile ? (
        <LoadingState label="Loading profile..." />
      ) : loadError && !profile ? (
        <Notice tone="error">
          {loadError}{" "}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Retry
          </button>
        </Notice>
      ) : (
        <>
          <section className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-coral-600">Passenger profile</p>
                <h2 className="mt-1 font-display text-2xl font-semibold text-navy-950">{displayed?.name}</h2>
                <p className="mt-1 text-sm text-navy-700">{displayed?.email}</p>
              </div>
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold capitalize text-emerald-800 ring-1 ring-inset ring-emerald-200">
                {displayed?.status ?? "active"}
              </span>
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div className="rounded-xl bg-ivory-50 p-3">
                <dt className="text-xs uppercase tracking-wide text-navy-700">Role</dt>
                <dd className="mt-1 font-medium capitalize text-navy-950">
                  {displayed?.role?.replace("_", " ")}
                </dd>
              </div>
              <div className="rounded-xl bg-ivory-50 p-3">
                <dt className="text-xs uppercase tracking-wide text-navy-700">Phone</dt>
                <dd className="mt-1 font-medium text-navy-950">{displayed?.phone || "Not added"}</dd>
              </div>
              <div className="rounded-xl bg-ivory-50 p-3">
                <dt className="text-xs uppercase tracking-wide text-navy-700">Member since</dt>
                <dd className="mt-1 font-medium text-navy-950">{formatDateTime(displayed?.createdAt)}</dd>
              </div>
            </dl>
          </section>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card title="Personal information" description="Update your display name and contact phone number.">
              <form onSubmit={(e) => void saveProfile(e)} noValidate className="space-y-4">
                {profileNotice && <Notice tone={profileNotice.tone}>{profileNotice.text}</Notice>}
                <Field label="Email address">
                  <input className={`${inputClass} bg-ivory-50 text-navy-700`} value={displayed?.email ?? ""} readOnly aria-readonly="true" />
                  <span className="mt-1 block text-xs text-navy-700">Email cannot be changed from self-service profile.</span>
                </Field>
                <Field label="Full name">
                  <input
                    className={inputClass}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={100}
                    autoComplete="name"
                    aria-invalid={Boolean(profileErrors.name)}
                  />
                  {profileErrors.name && <span className="mt-1 block text-xs text-red-700">{profileErrors.name}</span>}
                </Field>
                <Field label="Phone number">
                  <input
                    className={inputClass}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={30}
                    autoComplete="tel"
                    aria-invalid={Boolean(profileErrors.phone)}
                  />
                  {profileErrors.phone && <span className="mt-1 block text-xs text-red-700">{profileErrors.phone}</span>}
                </Field>
                <button type="submit" className={buttonClass} disabled={savingProfile}>
                  {savingProfile ? "Saving..." : "Save profile"}
                </button>
              </form>
            </Card>

            <Card
              title="Change password"
              description="Confirm your current password, then choose a new password of at least 8 characters."
            >
              <form onSubmit={(e) => void changePassword(e)} noValidate className="space-y-4">
                {passwordNotice && <Notice tone={passwordNotice.tone}>{passwordNotice.text}</Notice>}
                <Field label="Current password">
                  <input
                    type="password"
                    className={inputClass}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    aria-invalid={Boolean(passwordErrors.currentPassword)}
                  />
                  {passwordErrors.currentPassword && (
                    <span className="mt-1 block text-xs text-red-700">{passwordErrors.currentPassword}</span>
                  )}
                </Field>
                <Field label="New password">
                  <input
                    type="password"
                    className={inputClass}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                    aria-invalid={Boolean(passwordErrors.newPassword)}
                  />
                  {passwordErrors.newPassword && (
                    <span className="mt-1 block text-xs text-red-700">{passwordErrors.newPassword}</span>
                  )}
                </Field>
                <Field label="Confirm new password">
                  <input
                    type="password"
                    className={inputClass}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    aria-invalid={Boolean(passwordErrors.confirmPassword)}
                  />
                  {passwordErrors.confirmPassword && (
                    <span className="mt-1 block text-xs text-red-700">{passwordErrors.confirmPassword}</span>
                  )}
                </Field>
                <button type="submit" className={buttonClass} disabled={savingPassword}>
                  {savingPassword ? "Updating password..." : "Change password"}
                </button>
                <p className="text-xs text-navy-700">
                  Changing your password signs out all other active sessions. Your current session stays signed in.
                </p>
              </form>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
