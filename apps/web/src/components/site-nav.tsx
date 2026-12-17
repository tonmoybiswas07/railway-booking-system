"use client";

import Link from "next/link";
import { useAuth } from "./auth-provider";

export function SiteNav() {
  const { user, loading, logout } = useAuth();

  return (
    <header className="border-b border-[#E7E2DA] bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/" className="font-display text-xl font-semibold text-navy-950">
          RailLedger
        </Link>
        <nav className="flex items-center gap-4 text-sm text-navy-700">
          <Link href="/" className="hover:text-coral-600">Home</Link>
          <Link href="/search" className="hover:text-coral-600">Search trains</Link>
          {!loading && user && (
            <Link href="/dashboard" className="hover:text-coral-600">Dashboard</Link>
          )}
          {!loading && user && (
            <Link href="/bookings" className="hover:text-coral-600">My bookings</Link>
          )}
          {!loading && user && (user.role === "admin" || user.role === "super_admin") && (
            <Link href="/admin" className="hover:text-coral-600">Admin</Link>
          )}
          {!loading && !user && (
            <>
              <Link href="/login" className="hover:text-coral-600">Login</Link>
              <Link href="/register" className="rounded-md bg-coral-500 px-3 py-2 text-white hover:bg-coral-600">Register</Link>
            </>
          )}
          {!loading && user && (
            <>
              <span className="hidden text-navy-700 sm:inline">{user.name} ({user.role})</span>
              <button onClick={() => void logout()} className="rounded-md border border-[#D6DDE6] px-3 py-2 hover:bg-ivory-100">
                Logout
              </button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
