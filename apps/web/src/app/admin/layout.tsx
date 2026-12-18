"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { RouteGuard } from "@/components/route-guard";
import { useAuth } from "@/components/auth-provider";

const operationalLinks = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/bookings", label: "Bookings" },
  { href: "/admin/payments", label: "Payments" },
  { href: "/admin/passengers", label: "Passengers" },
  { href: "/admin/refunds", label: "Refunds" },
  { href: "/admin/stations", label: "Stations" },
  { href: "/admin/trains", label: "Trains" },
  { href: "/admin/routes", label: "Routes" },
  { href: "/admin/schedules", label: "Schedules" },
];

const superAdminLinks = [
  { href: "/admin/users", label: "Admin accounts" },
  { href: "/admin/audit-logs", label: "Audit logs" },
  { href: "/admin/settings", label: "Settings" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const isSuperAdmin = user?.role === "super_admin";
  const links = isSuperAdmin ? [...operationalLinks, ...superAdminLinks] : operationalLinks;

  const isActive = (href: string) =>
    href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <RouteGuard allow={["admin", "super_admin"]}>
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6 flex flex-col gap-4 border-b border-[#E7E2DA] pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-coral-600 sm:text-sm">
              {isSuperAdmin ? "Super admin console" : "Admin console"}
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold text-navy-950">Railway operations</h1>
            <p className="mt-1 max-w-2xl text-sm text-navy-700">
              Manage bookings, payments, passenger support, refunds and core railway data.
              {isSuperAdmin ? " System access, settings and audit history are available below." : ""}
            </p>
          </div>
          {user && (
            <div className="rounded-xl border border-[#E7E2DA] bg-white px-4 py-2 text-xs text-navy-700 shadow-sm">
              <span className="font-semibold text-navy-950">{user.name}</span>
              <span className="mx-2 text-[#C9B9A8]">·</span>
              <span>{user.email}</span>
            </div>
          )}
        </div>
        <div className="grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
          <aside className="rounded-2xl border border-[#E7E2DA] bg-white p-3 shadow-sm lg:sticky lg:top-6 lg:self-start">
            <nav aria-label="Admin navigation" className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
              {links.map((link) => {
                const active = isActive(link.href);
                const isSuperLink = superAdminLinks.some((item) => item.href === link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${
                      active
                        ? "bg-navy-950 text-white"
                        : "text-navy-700 hover:bg-ivory-100 hover:text-navy-950"
                    } ${isSuperLink && !active ? "lg:border-l-2 lg:border-coral-500 lg:rounded-l-none" : ""}`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>
            {isSuperAdmin && (
              <p className="mt-3 hidden border-t border-[#E7E2DA] px-3 pt-3 text-[11px] leading-4 text-navy-700 lg:block">
                Admin accounts, audit logs and settings are restricted to super admins.
              </p>
            )}
          </aside>
          <main className="min-w-0">{children}</main>
        </div>
      </div>
    </RouteGuard>
  );
}
