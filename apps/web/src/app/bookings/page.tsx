"use client";

import { RouteGuard } from "@/components/route-guard";
import { PassengerBookingsView } from "@/components/passenger-bookings";

export default function MyBookingsPage() {
  return (
    <RouteGuard allow={["passenger", "admin", "super_admin"]}>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <PassengerBookingsView detailBase="/bookings" />
      </main>
    </RouteGuard>
  );
}
