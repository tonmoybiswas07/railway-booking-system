"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/components/auth-provider";
import {
  BookingStatusBadge,
  EmptyState,
  JourneySummary,
  LoadingState,
  Notice,
  PageHeading,
  ResponsiveTableShell,
  StatCard,
} from "@/components/passenger-ui";
import {
  formatJourneyDate,
  formatMoney,
  formatTime,
  type PaginationMeta,
  type PassengerOverview,
} from "@/lib/passenger";

type TicketList = { data: unknown[]; meta: PaginationMeta };
type PaymentList = { data: unknown[]; meta: PaginationMeta };

export default function DashboardOverviewPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [overview, setOverview] = useState<PassengerOverview | null>(null);
  const [ticketCount, setTicketCount] = useState<number | null>(null);
  const [paymentCount, setPaymentCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [overviewRes, ticketsRes, paymentsRes] = await Promise.all([
        apiFetch<{ data: PassengerOverview }>("/bookings/me/overview"),
        apiFetch<TicketList>("/tickets/me?page=1&limit=1"),
        apiFetch<PaymentList>("/payments/me?page=1&limit=1"),
      ]);
      setOverview(overviewRes.data);
      setTicketCount(ticketsRes.meta.total);
      setPaymentCount(paymentsRes.meta.total);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) {
        router.push("/login");
        return;
      }
      setError(err.message || "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = overview?.stats;

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="Passenger dashboard"
        title={`Welcome back, ${user?.name?.split(" ")[0] ?? "traveller"}`}
        description="Your journeys, bookings, tickets and payments in one place."
        actions={
          <Link
            href="/search"
            className="rounded-md bg-coral-500 px-4 py-2.5 text-sm font-medium text-white hover:bg-coral-600"
          >
            Book a journey
          </Link>
        }
      />

      {error && <Notice tone="error">{error}</Notice>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-coral-600">Passenger profile</p>
          <p className="mt-2 font-display text-xl font-semibold text-navy-950">{user?.name}</p>
          <dl className="mt-3 space-y-1 text-sm text-navy-700">
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-navy-700/80">Email</dt>
              <dd className="truncate text-navy-900">{user?.email}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-navy-700/80">Phone</dt>
              <dd className="text-navy-900">{user?.phone || "Not added"}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-16 shrink-0 text-navy-700/80">Role</dt>
              <dd className="capitalize text-navy-900">{user?.role?.replace("_", " ")}</dd>
            </div>
          </dl>
          <Link href="/dashboard/profile" className="mt-4 inline-block text-sm font-medium text-coral-600 underline">
            Manage profile
          </Link>
        </div>
        <StatCard
          label="Total bookings"
          value={loading ? "…" : (stats?.totalBookings ?? 0)}
          hint="All reservations on this account"
          accent
        />
        <StatCard
          label="Upcoming journeys"
          value={loading ? "…" : (stats?.upcomingJourneys ?? 0)}
          hint="Confirmed or held departures ahead"
        />
        <StatCard
          label="Confirmed fare"
          value={loading ? "…" : formatMoney(stats?.confirmedFareMinor ?? 0, stats?.currency ?? "BDT")}
          hint="Total value of confirmed bookings"
        />
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#E7E2DA] bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-navy-700">Confirmed bookings</p>
          <p className="mt-1 text-2xl font-semibold text-navy-950">{loading ? "…" : (stats?.confirmed ?? 0)}</p>
        </div>
        <div className="rounded-2xl border border-[#E7E2DA] bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-navy-700">Pending payment</p>
          <p className="mt-1 text-2xl font-semibold text-navy-950">{loading ? "…" : (stats?.pendingPayment ?? 0)}</p>
        </div>
        <div className="rounded-2xl border border-[#E7E2DA] bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-navy-700">Cancelled / expired</p>
          <p className="mt-1 text-2xl font-semibold text-navy-950">
            {loading ? "…" : (stats?.cancelled ?? 0) + (stats?.expired ?? 0)}
          </p>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <Link
          href="/dashboard/tickets"
          className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm transition hover:border-coral-500"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-coral-600">My tickets</p>
          <p className="mt-2 text-2xl font-semibold text-navy-950">{ticketCount === null ? "…" : ticketCount}</p>
          <p className="mt-1 text-sm text-navy-700">Active confirmed e-tickets with QR codes</p>
        </Link>
        <Link
          href="/dashboard/payments"
          className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm transition hover:border-coral-500"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-coral-600">Payment history</p>
          <p className="mt-2 text-2xl font-semibold text-navy-950">{paymentCount === null ? "…" : paymentCount}</p>
          <p className="mt-1 text-sm text-navy-700">Transactions and refund status</p>
        </Link>
      </section>

      {loading ? (
        <LoadingState label="Loading your dashboard..." />
      ) : error && !overview ? null : (
        <>
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold text-navy-950">Upcoming journeys</h2>
              <Link href="/dashboard/bookings" className="text-sm font-medium text-coral-600 underline">
                All bookings
              </Link>
            </div>
            {overview && overview.upcomingJourneys.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-2">
                {overview.upcomingJourneys.map((booking) => (
                  <Link
                    key={booking._id}
                    href={`/dashboard/bookings/${booking._id}`}
                    className="rounded-2xl border border-[#E7E2DA] bg-white p-5 shadow-sm transition hover:border-coral-500"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-navy-700">
                          {formatJourneyDate(booking.journeyDate)}
                        </p>
                        <p className="mt-1 text-xs text-navy-700">{booking.bookingRef}</p>
                      </div>
                      <BookingStatusBadge status={booking.status} />
                    </div>
                    <div className="mt-3">
                      <JourneySummary journey={booking.journey} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE3] pt-3 text-sm">
                      <span className="text-navy-700">
                        {booking.journey ? `Departs ${formatTime(booking.journey.departureAt)}` : "—"}
                      </span>
                      <span className="font-semibold text-navy-950">
                        {formatMoney(booking.totalAmountMinor, booking.currency)}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState
                title="No upcoming journeys"
                description="Search for a train and reserve seats to see your next journey here."
                actionHref="/search"
                actionLabel="Search trains"
              />
            )}
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold text-navy-950">Recent bookings</h2>
              <Link href="/dashboard/bookings" className="text-sm font-medium text-coral-600 underline">
                View all
              </Link>
            </div>
            {overview && overview.recentBookings.length > 0 ? (
              <ResponsiveTableShell>
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-ivory-100 text-xs uppercase tracking-wide text-navy-700">
                    <tr>
                      <th className="px-4 py-3">Reference</th>
                      <th className="px-4 py-3">Journey</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Fare</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFEAE3]">
                    {overview.recentBookings.map((booking) => (
                      <tr key={booking._id}>
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-navy-950">{booking.bookingRef}</td>
                        <td className="px-4 py-3">
                          <JourneySummary journey={booking.journey} />
                          <p className="mt-1 text-xs text-navy-700">{formatJourneyDate(booking.journeyDate)}</p>
                        </td>
                        <td className="px-4 py-3">
                          <BookingStatusBadge status={booking.status} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-navy-900">
                          {formatMoney(booking.totalAmountMinor, booking.currency)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <Link
                            href={`/dashboard/bookings/${booking._id}`}
                            className="rounded-md border border-[#D6DDE6] px-3 py-1.5 text-xs font-medium text-navy-900 hover:bg-ivory-100"
                          >
                            View details
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ResponsiveTableShell>
            ) : (
              <EmptyState
                title="No bookings yet"
                description="Your recent reservations will appear here after your first booking."
                actionHref="/search"
                actionLabel="Find a train"
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}
