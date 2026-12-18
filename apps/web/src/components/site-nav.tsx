"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "./auth-provider";
import { IconClose, IconMenu, IconShieldCheck, IconTrain } from "./icons";

export function SiteNav() {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isAdmin = Boolean(user && (user.role === "admin" || user.role === "super_admin"));

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const navLinkClass = (href: string) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition ${
      isActive(href)
        ? "bg-navy-950 text-white shadow-sm"
        : "text-navy-700 hover:bg-ivory-100 hover:text-navy-950"
    }`;

  const initials =
    user?.name
      ?.split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "RL";

  return (
    <header className="no-print sticky top-0 z-40 border-b border-[#E7E2DA]/90 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link href="/" className="group flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-950 text-white shadow-sm transition group-hover:bg-coral-500">
            <IconTrain className="h-5 w-5" />
          </span>
          <span className="flex flex-col">
            <span className="font-display text-lg font-semibold leading-none tracking-tight text-navy-950">
              RailLedger
            </span>
            <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-coral-600">
              Express Rail
            </span>
          </span>
        </Link>

        <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
          <Link href="/" className={navLinkClass("/")}>
            Home
          </Link>
          <Link href="/search" className={navLinkClass("/search")}>
            Search trains
          </Link>
          {!loading && user && (
            <>
              <Link href="/dashboard" className={navLinkClass("/dashboard")}>
                Dashboard
              </Link>
              <Link href="/dashboard/bookings" className={navLinkClass("/dashboard/bookings")}>
                Bookings
              </Link>
              <Link href="/dashboard/tickets" className={navLinkClass("/dashboard/tickets")}>
                Tickets
              </Link>
              <Link href="/dashboard/payments" className={navLinkClass("/dashboard/payments")}>
                Payments
              </Link>
            </>
          )}
          {!loading && isAdmin && (
            <Link
              href="/admin"
              className={`ml-1 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                isActive("/admin")
                  ? "bg-coral-500 text-white shadow-sm"
                  : "border border-coral-200 bg-coral-50 text-coral-600 hover:bg-coral-100"
              }`}
            >
              <IconShieldCheck className="h-4 w-4" />
              Admin
            </Link>
          )}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          {!loading && !user && (
            <>
              <Link
                href="/login"
                className="rounded-lg px-3.5 py-2 text-sm font-medium text-navy-800 transition hover:bg-ivory-100"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="rounded-lg bg-coral-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-coral-600"
              >
                Create account
              </Link>
            </>
          )}
          {!loading && user && (
            <div className="flex items-center gap-2.5">
              <Link
                href="/dashboard/profile"
                className="flex items-center gap-2 rounded-full border border-[#E7E2DA] bg-ivory-50 py-1 pl-1 pr-3 transition hover:border-coral-500/50"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-navy-950 text-xs font-semibold text-white">
                  {initials}
                </span>
                <span className="max-w-[130px] truncate text-xs font-semibold text-navy-950">
                  {user.name}
                </span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-navy-700 ring-1 ring-inset ring-[#E7E2DA]">
                  {user.role.replace("_", " ")}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-lg border border-[#D6DDE6] bg-white px-3 py-1.5 text-sm font-medium text-navy-800 transition hover:bg-ivory-100"
              >
                Logout
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E7E2DA] bg-white text-navy-900 md:hidden"
        >
          {mobileOpen ? <IconClose /> : <IconMenu />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-[#E7E2DA] bg-white px-4 py-4 md:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1.5">
            <Link href="/" onClick={() => setMobileOpen(false)} className={navLinkClass("/")}>
              Home
            </Link>
            <Link href="/search" onClick={() => setMobileOpen(false)} className={navLinkClass("/search")}>
              Search trains
            </Link>
            {!loading && user && (
              <>
                <Link href="/dashboard" onClick={() => setMobileOpen(false)} className={navLinkClass("/dashboard")}>
                  Dashboard
                </Link>
                <Link
                  href="/dashboard/bookings"
                  onClick={() => setMobileOpen(false)}
                  className={navLinkClass("/dashboard/bookings")}
                >
                  My bookings
                </Link>
                <Link
                  href="/dashboard/tickets"
                  onClick={() => setMobileOpen(false)}
                  className={navLinkClass("/dashboard/tickets")}
                >
                  My tickets
                </Link>
                <Link
                  href="/dashboard/payments"
                  onClick={() => setMobileOpen(false)}
                  className={navLinkClass("/dashboard/payments")}
                >
                  Payments
                </Link>
                <Link
                  href="/dashboard/profile"
                  onClick={() => setMobileOpen(false)}
                  className={navLinkClass("/dashboard/profile")}
                >
                  Profile
                </Link>
              </>
            )}
            {!loading && isAdmin && (
              <Link href="/admin" onClick={() => setMobileOpen(false)} className={navLinkClass("/admin")}>
                Admin console
              </Link>
            )}
            <div className="mt-2 border-t border-[#EFEAE3] pt-3">
              {!loading && !user ? (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/login"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg border border-[#D6DDE6] px-3 py-2 text-center text-sm font-medium text-navy-900"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg bg-coral-500 px-3 py-2 text-center text-sm font-semibold text-white"
                  >
                    Register
                  </Link>
                </div>
              ) : !loading && user ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-navy-950">{user.name}</p>
                    <p className="truncate text-xs text-navy-700">{user.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      void logout();
                    }}
                    className="rounded-lg border border-[#D6DDE6] px-3 py-1.5 text-sm font-medium text-navy-800"
                  >
                    Logout
                  </button>
                </div>
              ) : null}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
