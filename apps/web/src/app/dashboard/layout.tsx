"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { RouteGuard } from "@/components/route-guard";
import { useAuth } from "@/components/auth-provider";
import {
  IconCard,
  IconGrid,
  IconSearch,
  IconTicket,
  IconTrain,
  IconUser,
} from "@/components/icons";

const links = [
  { href: "/dashboard", label: "Overview", Icon: IconGrid },
  { href: "/dashboard/bookings", label: "My Bookings", Icon: IconTrain },
  { href: "/dashboard/tickets", label: "My Tickets", Icon: IconTicket },
  { href: "/dashboard/payments", label: "Payments", Icon: IconCard },
  { href: "/dashboard/profile", label: "Profile", Icon: IconUser },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();

  return (
    <RouteGuard allow={["passenger", "admin", "super_admin"]}>
      <div className="mx-auto max-w-7xl px-4 py-6 print:max-w-none print:p-0 sm:px-6 sm:py-8">
        <div className="grid gap-6 print:block lg:grid-cols-[248px_minmax(0,1fr)]">
          <aside className="no-print lg:sticky lg:top-20 lg:self-start">
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-3.5 shadow-card">
              <div className="hidden border-b border-[#EFEAE3] px-3 pb-4 pt-2 lg:block">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-coral-600">
                  Passenger hub
                </p>
                <p className="mt-1.5 truncate font-display text-lg font-semibold text-navy-950">
                  {user?.name ?? "Traveller"}
                </p>
                <p className="truncate text-xs text-navy-700">{user?.email}</p>
              </div>
              <nav aria-label="Passenger dashboard" className="flex gap-1.5 overflow-x-auto py-1 lg:mt-2 lg:flex-col lg:overflow-visible">
                {links.map(({ href, label, Icon }) => {
                  const active =
                    href === "/dashboard"
                      ? pathname === "/dashboard"
                      : pathname === href || pathname.startsWith(`${href}/`);
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? "page" : undefined}
                      className={`flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                        active
                          ? "bg-navy-950 text-white shadow-sm"
                          : "text-navy-700 hover:bg-ivory-100 hover:text-navy-950"
                      }`}
                    >
                      <Icon className={`h-4 w-4 shrink-0 ${active ? "text-coral-500" : "text-navy-500"}`} />
                      {label}
                    </Link>
                  );
                })}
              </nav>
              <div className="mt-3 hidden border-t border-[#EFEAE3] px-2 pt-4 lg:block">
                <Link
                  href="/search"
                  className="flex items-center justify-center gap-2 rounded-xl bg-coral-500 px-3 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-coral-600"
                >
                  <IconSearch className="h-4 w-4" />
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
