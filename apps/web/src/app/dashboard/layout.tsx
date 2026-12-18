"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { RouteGuard } from "@/components/route-guard";
import { useAuth } from "@/components/auth-provider";

const links = [
  { href: "/dashboard", label: "Overview", icon: "◆" },
  { href: "/dashboard/bookings", label: "My Bookings", icon: "▤" },
  { href: "/dashboard/tickets", label: "My Tickets", icon: "▣" },
  { href: "/dashboard/payments", label: "Payments", icon: "◈" },
  { href: "/dashboard/profile", label: "Profile", icon: "●" },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();

  return (
    <RouteGuard allow={["passenger", "admin", "super_admin"]}>
      <div className="mx-auto max-w-7xl px-4 py-6 print:max-w-none print:p-0 sm:px-6 sm:py-8">
        <div className="grid gap-6 print:block lg:grid-cols-[232px_minmax(0,1fr)]">
          <aside className="no-print lg:sticky lg:top-6 lg:self-start">
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-3 shadow-sm">
              <div className="hidden border-b border-[#EFEAE3] px-3 pb-4 pt-2 lg:block">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-coral-600">
                  Passenger hub
                </p>
                <p className="mt-1 truncate font-display text-lg font-semibold text-navy-950">
                  {user?.name ?? "Traveller"}
                </p>
                <p className="truncate text-xs text-navy-700">{user?.email}</p>
              </div>
              <nav aria-label="Passenger dashboard" className="flex gap-2 overflow-x-auto py-1 lg:mt-2 lg:flex-col lg:overflow-visible">
                {links.map((link) => {
                  const active =
                    link.href === "/dashboard"
                      ? pathname === "/dashboard"
                      : pathname === link.href || pathname.startsWith(`${link.href}/`);
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                        active
                          ? "bg-navy-950 text-white shadow-sm"
                          : "text-navy-700 hover:bg-ivory-100 hover:text-navy-950"
                      }`}
                    >
                      <span aria-hidden="true" className={`text-xs ${active ? "text-coral-500" : "text-coral-600"}`}>
                        {link.icon}
                      </span>
                      {link.label}
                    </Link>
                  );
                })}
              </nav>
              <div className="mt-2 hidden border-t border-[#EFEAE3] px-3 pt-4 lg:block">
                <Link
                  href="/search"
                  className="block rounded-xl border border-[#D6DDE6] px-3 py-2.5 text-center text-sm font-medium text-navy-900 hover:border-coral-500 hover:text-coral-600"
                >
                  Search trains
                </Link>
              </div>
            </div>
          </aside>
          <div className="min-w-0">{children}</div>
        </div>
      </div>
    </RouteGuard>
  );
}
