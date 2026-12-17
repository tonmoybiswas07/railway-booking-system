"use client";

import { RouteGuard } from "@/components/route-guard";
import { useAuth } from "@/components/auth-provider";

export default function DashboardPage() {
  const { user } = useAuth();
  return (
    <RouteGuard allow={["passenger", "admin", "super_admin"]}>
      <main className="mx-auto max-w-5xl px-6 py-16">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-coral-600">Dashboard</p>
        <h1 className="mt-3 font-display text-4xl font-semibold text-navy-950">Welcome, {user?.name}</h1>
        <p className="mt-3 text-navy-700">This protected dashboard confirms authentication and role-based access are working.</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-[#E7E2DA] bg-white p-5">
            <p className="text-sm text-navy-700">Role</p>
            <p className="mt-2 text-xl font-semibold capitalize">{user?.role.replace("_", " ")}</p>
          </div>
          <div className="rounded-xl border border-[#E7E2DA] bg-white p-5">
            <p className="text-sm text-navy-700">Email</p>
            <p className="mt-2 text-xl font-semibold">{user?.email}</p>
          </div>
        </div>
      </main>
    </RouteGuard>
  );
}
