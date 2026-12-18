"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { RouteGuard } from "@/components/route-guard";

const links = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/stations", label: "Stations" },
  { href: "/admin/trains", label: "Trains" },
  { href: "/admin/routes", label: "Routes" },
  { href: "/admin/schedules", label: "Schedules" },
  { href: "/admin/refunds", label: "Refunds" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <RouteGuard allow={["admin", "super_admin"]}>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex flex-col gap-4 border-b border-[#E7E2DA] pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-coral-600">Admin console</p>
            <h1 className="mt-2 font-display text-3xl font-semibold text-navy-950">Railway operations</h1>
            <p className="mt-1 text-sm text-navy-700">Manage core railway data, cancellation refunds and payment exceptions.</p>
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
          <aside className="rounded-2xl border border-[#E7E2DA] bg-white p-3 shadow-sm">
            <nav className="flex gap-2 overflow-x-auto lg:flex-col">
              {links.map((l) => {
                const active = pathname === l.href;
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    className={`rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap ${active ? "bg-navy-950 text-white" : "text-navy-700 hover:bg-ivory-100"}`}
                  >
                    {l.label}
                  </Link>
                );
              })}
            </nav>
          </aside>
          <div className="min-w-0">{children}</div>
        </div>
      </div>
    </RouteGuard>
  );
}
