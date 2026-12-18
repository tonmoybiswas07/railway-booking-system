"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { RouteGuard } from "@/components/route-guard";
import { useAuth } from "@/components/auth-provider";
import { IconQr, IconShieldCheck } from "@/components/icons";

const operationalLinks = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/verify", label: "Verify Ticket" },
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
        <div className="mb-6 flex flex-col gap-4 rounded-2xl border border-navy-900/10 bg-navy-950 p-5 text-ivory-50 shadow-card sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.22em] text-coral-500">
              <IconShieldCheck className="h-4 w-4" />
              {isSuperAdmin ? "Super admin console" : "Admin console"}
            </p>
            <h1 className="mt-2 font-display text-2xl font-semibold text-white sm:text-3xl">
              Railway operations
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-[#C9D3DF]">
              Manage bookings, payments, ticket QR verification, passenger support, refunds and core railway data.
            </p>
          </div>
          {user && (
            <div className="flex flex-wrap items-center gap-3 self-start sm:self-center">
              <Link
                href="/admin/verify"
                className="inline-flex items-center gap-2 rounded-xl bg-coral-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-coral-600"
              >
                <IconQr className="h-4 w-4" />
                Verify QR ticket
              </Link>
              <div className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs text-[#C9D3DF]">
                <span className="font-semibold text-white">{user.name}</span>
                <span className="mx-2 text-white/30">·</span>
                <span>{user.email}</span>
              </div>
            </div>
          )}
        </div>
        <div className="grid gap-6 lg:grid-cols-[236px_minmax(0,1fr)]">
          <aside className="rounded-2xl border border-[#E7E2DA] bg-white p-3 shadow-card lg:sticky lg:top-20 lg:self-start">
            <nav aria-label="Admin navigation" className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
              {links.map((link) => {
                const active = isActive(link.href);
                const isSuperLink = superAdminLinks.some((item) => item.href === link.href);
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className={`shrink-0 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium transition ${
                      active
                        ? "bg-navy-950 text-white shadow-sm"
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
