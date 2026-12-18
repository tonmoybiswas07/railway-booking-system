import mongoose from "mongoose";
import { ServiceOccurrenceModel } from "../../models/service-occurrence.model";
import { RouteModel } from "../../models/route.model";
import { TrainModel } from "../../models/train.model";
import { StationModel } from "../../models/station.model";
import { SeatModel } from "../../models/seat.model";
import { computeSegmentTimes, type RouteLike } from "../../lib/journey";
import { evaluateCancellation, type CancellationEvaluation } from "./booking.rules";

export type BookingStatus = "pending_payment" | "confirmed" | "cancelled" | "expired";
export type BookingPaymentStatus = "unpaid" | "pending" | "paid" | "failed" | "refunded";

export type BookingLike = {
  _id: mongoose.Types.ObjectId;
  bookingRef: string;
  userId: mongoose.Types.ObjectId;
  occurrenceId: mongoose.Types.ObjectId;
  scheduleId: mongoose.Types.ObjectId;
  fromStationId: mongoose.Types.ObjectId;
  toStationId: mongoose.Types.ObjectId;
  fromStopOrder: number;
  toStopOrder: number;
  journeyDate: string;
  seatIds: mongoose.Types.ObjectId[];
  totalAmountMinor: number;
  currency: string;
  status: BookingStatus;
  paymentStatus: BookingPaymentStatus;
  refundStatus?: string;
  holdExpiresAt: Date | string;
  createdAt?: Date | string;
  confirmedAt?: Date | string;
  cancelledAt?: Date | string;
  cancelReason?: string;
  [key: string]: unknown;
};

type OccLean = {
  _id: mongoose.Types.ObjectId;
  scheduleId: mongoose.Types.ObjectId;
  trainId: mongoose.Types.ObjectId;
  routeId: mongoose.Types.ObjectId;
  journeyDate: string;
  status: string;
  departureAt: Date;
  arrivalAt: Date;
};
type RouteLean = RouteLike & { _id: mongoose.Types.ObjectId; code: string; name: string };
type TrainLean = { _id: mongoose.Types.ObjectId; trainNumber: string; name: string };
type StationLean = { _id: mongoose.Types.ObjectId; code: string; name: string };
type SeatLean = {
  _id: mongoose.Types.ObjectId;
  coachCode: string;
  seatNumber: string;
  classCode: string;
};

export type EnrichedSeat = {
  seatId: string;
  coachCode: string;
  seatNumber: string;
  classCode: string;
};

export type JourneyInfo = {
  journeyDate: string;
  status: string;
  departureAt: string;
  arrivalAt: string;
  durationMinutes: number;
  overallDepartureAt: string;
  overallArrivalAt: string;
  train: { id: string; trainNumber: string; name: string } | null;
  route: { id: string; code: string; name: string } | null;
  from: { stationId: string; code: string; name: string; stopOrder: number; departureAt: string };
  to: { stationId: string; code: string; name: string; stopOrder: number; arrivalAt: string };
};

export type EnrichedBooking = BookingLike & {
  refundStatus: string;
  journey: JourneyInfo | null;
  seats: EnrichedSeat[];
  cancellation: CancellationEvaluation;
  paymentStatus: BookingPaymentStatus;
};

/**
 * Removes server internals (idempotency keys) from booking objects before they
 * are serialized to any API response.
 */
export function stripBookingSecrets<T extends BookingLike>(booking: T): T {
  const copy: Record<string, unknown> = { ...booking };
  delete copy.idempotencyKey;
  return copy as T;
}

/**
 * Batch-loads journey, station, train, seat and cancellation information for
 * booking records. Keeps passenger booking responses self-contained without
 * duplicating fare/eligibility rules on the frontend.
 */
export async function enrichBookings<T extends BookingLike>(bookings: T[]): Promise<Array<T & EnrichedBooking>> {
  if (bookings.length === 0) return [];

  const occurrenceIds = unique(bookings.map((b) => b.occurrenceId.toString())).map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const seatIds = unique(bookings.flatMap((b) => (b.seatIds ?? []).map((s) => s.toString()))).map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const stationIds = unique(
    bookings.flatMap((b) => [b.fromStationId.toString(), b.toStationId.toString()]),
  ).map((id) => new mongoose.Types.ObjectId(id));

  const [occurrences, seats, stations] = await Promise.all([
    ServiceOccurrenceModel.find({ _id: { $in: occurrenceIds } })
      .select("scheduleId trainId routeId journeyDate status departureAt arrivalAt")
      .lean<OccLean[]>(),
    seatIds.length > 0
      ? SeatModel.find({ _id: { $in: seatIds } })
          .select("_id coachCode seatNumber classCode")
          .lean<SeatLean[]>()
      : Promise.resolve([] as SeatLean[]),
    stationIds.length > 0
      ? StationModel.find({ _id: { $in: stationIds } }).select("_id code name").lean<StationLean[]>()
      : Promise.resolve([] as StationLean[]),
  ]);

  const routeIds = unique(occurrences.map((o) => o.routeId.toString())).map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const trainIds = unique(occurrences.map((o) => o.trainId.toString())).map(
    (id) => new mongoose.Types.ObjectId(id),
  );

  const [routes, trains] = await Promise.all([
    routeIds.length > 0
      ? RouteModel.find({ _id: { $in: routeIds } }).select("_id code name stops").lean<RouteLean[]>()
      : Promise.resolve([] as RouteLean[]),
    trainIds.length > 0
      ? TrainModel.find({ _id: { $in: trainIds } })
          .select("_id trainNumber name")
          .lean<TrainLean[]>()
      : Promise.resolve([] as TrainLean[]),
  ]);

  const occMap = toMap(occurrences);
  const routeMap = toMap(routes);
  const trainMap = toMap(trains);
  const stationMap = toMap(stations);
  const seatMap = toMap(seats);

  return bookings.map((booking) => {
    const base = stripBookingSecrets(booking) as T & EnrichedBooking;
    const occ = occMap.get(booking.occurrenceId.toString());
    const stationFrom = stationMap.get(booking.fromStationId.toString());
    const stationTo = stationMap.get(booking.toStationId.toString());

    const bookingSeats: EnrichedSeat[] = (booking.seatIds ?? []).flatMap((seatId) => {
      const seat = seatMap.get(seatId.toString());
      if (!seat) return [];
      return [
        {
          seatId: seat._id.toString(),
          coachCode: seat.coachCode,
          seatNumber: seat.seatNumber,
          classCode: seat.classCode,
        },
      ];
    });

    let journey: JourneyInfo | null = null;
    if (occ) {
      const route = routeMap.get(occ.routeId.toString());
      const train = trainMap.get(occ.trainId.toString());
      const overallDeparture = new Date(occ.departureAt);
      const overallArrival = new Date(occ.arrivalAt);
      let departureAt = overallDeparture;
      let arrivalAt = overallArrival;
      let durationMinutes = Math.max(
        0,
        Math.round((overallArrival.getTime() - overallDeparture.getTime()) / 60000),
      );

      if (route) {
        const seg = computeSegmentTimes(
          overallDeparture,
          route,
          booking.fromStationId.toString(),
          booking.toStationId.toString(),
        );
        if (seg) {
          departureAt = seg.departureAt;
          arrivalAt = seg.arrivalAt;
          durationMinutes = seg.durationMinutes;
        }
      }

      journey = {
        journeyDate: occ.journeyDate,
        status: occ.status,
        departureAt: departureAt.toISOString(),
        arrivalAt: arrivalAt.toISOString(),
        durationMinutes,
        overallDepartureAt: overallDeparture.toISOString(),
        overallArrivalAt: overallArrival.toISOString(),
        train: train
          ? { id: train._id.toString(), trainNumber: train.trainNumber, name: train.name }
          : null,
        route: route ? { id: route._id.toString(), code: route.code, name: route.name } : null,
        from: {
          stationId: booking.fromStationId.toString(),
          code: stationFrom?.code ?? "—",
          name: stationFrom?.name ?? "Origin",
          stopOrder: booking.fromStopOrder,
          departureAt: departureAt.toISOString(),
        },
        to: {
          stationId: booking.toStationId.toString(),
          code: stationTo?.code ?? "—",
          name: stationTo?.name ?? "Destination",
          stopOrder: booking.toStopOrder,
          arrivalAt: arrivalAt.toISOString(),
        },
      };
    }

    const cancellation = evaluateCancellation({
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      holdExpiresAt: booking.holdExpiresAt,
      departureAt: journey?.departureAt ?? null,
    });

    base.refundStatus = booking.refundStatus ?? "not_requested";
    base.journey = journey;
    base.seats = bookingSeats;
    base.cancellation = cancellation;
    return base;
  });
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function toMap<T extends { _id: mongoose.Types.ObjectId }>(docs: T[]): Map<string, T> {
  return new Map(docs.map((d) => [d._id.toString(), d]));
}
