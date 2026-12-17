"use client";

import { RouteGuard } from "@/components/route-guard";

export default function AdminPage() {
  return (
    <RouteGuard allow={["admin", "super_admin"]}>
      <main className="mx-auto max-w-5xl px-6 py-16">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-coral-600">Admin</p>
        <h1 className="mt-3 font-display text-4xl font-semibold text-navy-950">Operations console</h1>
        <p className="mt-3 max-w-2xl text-navy-700">
          Admin access is protected by backend RBAC. Railway management features will be added in the next milestone.
        </p>
      </main>
    </RouteGuard>
  );
}
