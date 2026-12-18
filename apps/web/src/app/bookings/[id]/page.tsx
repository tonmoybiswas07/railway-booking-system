"use client";

import { useParams } from "next/navigation";
import { RouteGuard } from "@/components/route-guard";
import { PassengerBookingDetailView } from "@/components/passenger-booking-detail";

export default function BookingDetailPage() {
  const params = useParams<{ id: string }>();
  return (
    <RouteGuard allow={["passenger", "admin", "super_admin"]}>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <PassengerBookingDetailView bookingId={params.id} backHref="/bookings" />
      </main>
    </RouteGuard>
  );
}
