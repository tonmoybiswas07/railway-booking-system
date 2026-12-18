"use client";

import { useParams } from "next/navigation";
import { PassengerBookingDetailView } from "@/components/passenger-booking-detail";

export default function DashboardBookingDetailPage() {
  const params = useParams<{ id: string }>();
  return <PassengerBookingDetailView bookingId={params.id} />;
}
