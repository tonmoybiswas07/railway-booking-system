import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { BookingModel } from "../../models/booking.model";
import { PassengerModel } from "../../models/passenger.model";
import { SeatAllocationModel } from "../../models/seat-allocation.model";
import { ServiceOccurrenceModel } from "../../models/service-occurrence.model";
import { SeatModel } from "../../models/seat.model";
import { RouteModel } from "../../models/route.model";
import { StationModel } from "../../models/station.model";
import { cancelBookingSchema, createBookingSchema, myBookingsQuerySchema } from "./booking.schema";
import {
  CURRENCY,
  fareForSeat,
  isTransientTxError,
  makeBookingRef,
} from "./booking.rules";
import { enrichBookings, stripBookingSecrets, type BookingLike } from "./booking.enrich";
import {
  cancelBookingByActor,
  expirePendingBookingsForUser,
  getBookingDetailForActor,
} from "./booking.service";
import { getSettingValue } from "../settings/setting.service";

export { fareForSeat, makeBookingRef, isTransientTxError };

export const bookingsRouter = Router();
bookingsRouter.use(requireAuth);

type Occ = {
  _id: mongoose.Types.ObjectId;
  scheduleId: mongoose.Types.ObjectId;
  trainId: mongoose.Types.ObjectId;
  routeId: mongoose.Types.ObjectId;
  journeyDate: string;
  status: string;
  departureAt: Date;
  arrivalAt: Date;
};

async function expireStaleHoldsForSeats(
  occurrenceId: string,
  seatIds: mongoose.Types.ObjectId[],
  session: mongoose.ClientSession,
) {
  const now = new Date();
  const staleBookings = await BookingModel.find({
    occurrenceId,
    status: "pending_payment",
    holdExpiresAt: { $lte: now },
  })
    .select("_id")
    .session(session)
    .lean<Array<{ _id: mongoose.Types.ObjectId }>>();
  const staleBookingIds = staleBookings.map((b) => b._id);

  const allocationFilters: Record<string, unknown>[] = [
    {
      occurrenceId,
      seatId: { $in: seatIds },
      status: "held",
      holdExpiresAt: { $lte: now },
    },
  ];
  if (staleBookingIds.length > 0) {
    allocationFilters.push({ bookingId: { $in: staleBookingIds }, status: "held" });
  }
  await SeatAllocationModel.updateMany(
    { $or: allocationFilters },
    { $set: { status: "expired", releasedAt: now } },
    { session },
  );
  if (staleBookingIds.length > 0) {
    await BookingModel.updateMany(
      { _id: { $in: staleBookingIds }, status: "pending_payment" },
      { $set: { status: "expired", paymentStatus: "unpaid" } },
      { session },
    );
  }
}

bookingsRouter.post(
  "/",
  requireRole("passenger"),
  validateBody(createBookingSchema),
  asyncHandler(async (req, res) => {
    const idempotencyKey = req.header("Idempotency-Key")?.trim();
    if (!idempotencyKey) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Idempotency-Key header is required",
      });
    }

    const userId = req.authUser!.id;
    const { occurrenceId, fromStationId, toStationId, seats, passenger } = req.body as {
      occurrenceId: string;
      fromStationId: string;
      toStationId: string;
      seats: Array<{ seatId: string }>;
      passenger: {
        fullName: string;
        phone?: string;
        age?: number;
        gender?: "male" | "female" | "other" | "unspecified";
      };
    };

    const existing = await BookingModel.findOne({ userId, idempotencyKey }).lean();
    if (existing) {
      res.status(200).json({
        data: {
          booking: stripBookingSecrets(existing as unknown as BookingLike),
          idempotent: true,
        },
      });
      return;
    }

    const seatIds = seats.map((s) => s.seatId);
    if (new Set(seatIds).size !== seatIds.length) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Duplicate seatIds are not allowed",
      });
    }

    const occurrence = await ServiceOccurrenceModel.findById(occurrenceId).lean<Occ>();
    if (!occurrence) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Service occurrence not found" });
    }
    if (occurrence.status !== "scheduled") {
      throw new AppError({
        statusCode: 422,
        code: "BUSINESS_RULE_VIOLATION",
        message: "Service occurrence is not available",
      });
    }
    if (occurrence.journeyDate < new Date().toISOString().slice(0, 10)) {
      throw new AppError({
        statusCode: 422,
        code: "BUSINESS_RULE_VIOLATION",
        message: "Cannot book past journey",
      });
    }

    type RouteLean = {
      _id: mongoose.Types.ObjectId;
      stops: Array<{ stationId: mongoose.Types.ObjectId; stopOrder: number }>;
    };
    type StationLean = { _id: mongoose.Types.ObjectId; code: string; name: string };
    const [route, fromStation, toStation] = await Promise.all([
      RouteModel.findById(occurrence.routeId).lean<RouteLean>(),
      StationModel.findById(fromStationId).lean<StationLean>(),
      StationModel.findById(toStationId).lean<StationLean>(),
    ]);
    if (!route) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Route not found" });
    if (!fromStation || !toStation) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Station not found" });
    }
    const fromStop = route.stops.find((s) => s.stationId.toString() === fromStationId);
    const toStop = route.stops.find((s) => s.stationId.toString() === toStationId);
    if (!fromStop || !toStop || fromStop.stopOrder >= toStop.stopOrder) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Invalid origin/destination for this route",
      });
    }

    type SeatLean = { _id: mongoose.Types.ObjectId; classCode: string };
    const seatDocs = await SeatModel.find({
      _id: { $in: seatIds },
      occurrenceId,
      isActive: true,
    }).lean<SeatLean[]>();
    if (seatDocs.length !== seatIds.length) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "One or more seats are invalid for this occurrence",
      });
    }

    const distance = toStop.stopOrder - fromStop.stopOrder;
    const totalAmountMinor = seatDocs.reduce((sum, s) => sum + fareForSeat(s.classCode, distance), 0);
    const now = new Date();
    const holdMinutes = await getSettingValue<number>("booking.holdMinutes");
    const holdExpiresAt = new Date(now.getTime() + holdMinutes * 60 * 1000);

    const run = async () => {
      const session = await mongoose.startSession();
      try {
        let createdBooking: unknown;
        await session.withTransaction(async () => {
          // Serialize booking creation per occurrence by committing a write to
          // the occurrence document before checking seat conflicts. Concurrent
          // transactions hit a write conflict on this document and retry.
          await ServiceOccurrenceModel.updateOne(
            { _id: occurrenceId },
            { $inc: { bookingLockVersion: 1 } },
            { session },
          );

          // expire stale holds for selected seats inside tx
          await expireStaleHoldsForSeats(
            occurrenceId,
            seatDocs.map((s) => s._id),
            session,
          );

          // lock/check conflicts
          const conflicts = await SeatAllocationModel.find({
            occurrenceId,
            seatId: { $in: seatIds },
            status: { $in: ["held", "confirmed"] },
            fromStopOrder: { $lt: toStop.stopOrder },
            toStopOrder: { $gt: fromStop.stopOrder },
            $or: [
              { status: "confirmed" },
              { status: "held", holdExpiresAt: { $gt: new Date() } },
            ],
          })
            .select("seatId status")
            .session(session)
            .lean();

          if (conflicts.length > 0) {
            throw new AppError({
              statusCode: 409,
              code: "CONFLICT",
              message: "One or more selected seats are no longer available for this segment",
            });
          }

          const booking = await new BookingModel({
            bookingRef: makeBookingRef(),
            userId,
            occurrenceId,
            scheduleId: occurrence.scheduleId,
            fromStationId,
            toStationId,
            fromStopOrder: fromStop.stopOrder,
            toStopOrder: toStop.stopOrder,
            journeyDate: occurrence.journeyDate,
            seatIds,
            totalAmountMinor,
            currency: CURRENCY,
            status: "pending_payment",
            paymentStatus: "unpaid",
            refundStatus: "not_requested",
            holdExpiresAt,
            idempotencyKey,
          }).save({ session });

          const allocations = seatDocs.map((s) => ({
            occurrenceId,
            seatId: s._id,
            bookingId: booking._id,
            userId,
            fromStationId,
            toStationId,
            fromStopOrder: fromStop.stopOrder,
            toStopOrder: toStop.stopOrder,
            status: "held",
            holdExpiresAt,
            idempotencyKey,
          }));
          await SeatAllocationModel.insertMany(allocations, { session });

          // single passenger record for MVP (primary passenger) linked to first seat
          await PassengerModel.create(
            [
              {
                bookingId: booking._id,
                userId,
                fullName: passenger.fullName,
                phone: passenger.phone,
                age: passenger.age,
                gender: passenger.gender,
                seatId: seatIds[0],
              },
            ],
            { session },
          );

          createdBooking = stripBookingSecrets(booking.toObject() as BookingLike);
        });
        return createdBooking;
      } finally {
        await session.endSession();
      }
    };

    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const booking = await run();
        res.status(201).json({ data: { booking } });
        return;
      } catch (e) {
        lastErr = e;
        // idempotency race
        const dup = e as { code?: number; keyPattern?: Record<string, unknown> };
        if (dup.code === 11000) {
          const existingBooking = await BookingModel.findOne({ userId, idempotencyKey }).lean();
          if (existingBooking) {
            res.status(200).json({
              data: {
                booking: stripBookingSecrets(existingBooking as unknown as BookingLike),
                idempotent: true,
              },
            });
            return;
          }
        }
        if (isTransientTxError(e) && attempt < 2) continue;
        throw e;
      }
    }
    throw lastErr;
  }),
);

bookingsRouter.get(
  "/me/overview",
  asyncHandler(async (req, res) => {
    const userId = req.authUser!.id;
    const userObjectId = new mongoose.Types.ObjectId(userId);
    await expirePendingBookingsForUser(userId);

    const today = new Date().toISOString().slice(0, 10);
    const [statusRows, recentRaw, upcomingRaw] = await Promise.all([
      BookingModel.aggregate<{ _id: string; count: number; fare: number }>([
        { $match: { userId: userObjectId } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
            fare: { $sum: "$totalAmountMinor" },
          },
        },
      ]),
      BookingModel.find({ userId }).sort({ createdAt: -1 }).limit(5).lean<BookingLike[]>(),
      BookingModel.find({
        userId,
        status: { $in: ["confirmed", "pending_payment"] },
        journeyDate: { $gte: today },
      })
        .sort({ journeyDate: 1, createdAt: 1 })
        .limit(100)
        .lean<BookingLike[]>(),
    ]);

    const [recentBookings, upcomingEnriched] = await Promise.all([
      enrichBookings(recentRaw),
      enrichBookings(upcomingRaw),
    ]);

    const now = Date.now();
    const upcomingJourneys = upcomingEnriched
      .filter(
        (b) =>
          b.journey &&
          b.cancellation.code !== "HOLD_EXPIRED" &&
          new Date(b.journey.departureAt).getTime() > now,
      )
      .sort(
        (a, b) =>
          new Date(a.journey!.departureAt).getTime() - new Date(b.journey!.departureAt).getTime(),
      );

    const byStatus = new Map(statusRows.map((row) => [row._id, row]));
    const totalBookings = statusRows.reduce((sum, row) => sum + row.count, 0);

    res.status(200).json({
      data: {
        stats: {
          totalBookings,
          pendingPayment: byStatus.get("pending_payment")?.count ?? 0,
          confirmed: byStatus.get("confirmed")?.count ?? 0,
          cancelled: byStatus.get("cancelled")?.count ?? 0,
          expired: byStatus.get("expired")?.count ?? 0,
          upcomingJourneys: upcomingJourneys.length,
          confirmedFareMinor: byStatus.get("confirmed")?.fare ?? 0,
          currency: CURRENCY,
        },
        upcomingJourneys: upcomingJourneys.slice(0, 5),
        recentBookings,
      },
    });
  }),
);

bookingsRouter.get(
  "/me",
  validateQuery(myBookingsQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, status, journeyDate } = req.query as unknown as {
      page: number;
      limit: number;
      status?: string;
      journeyDate?: string;
    };
    const userId = req.authUser!.id;
    const filter: Record<string, unknown> = { userId };
    if (status) filter.status = status;
    if (journeyDate) filter.journeyDate = journeyDate;

    await expirePendingBookingsForUser(userId);

    const [total, raw] = await Promise.all([
      BookingModel.countDocuments(filter),
      BookingModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(paginationSkip(page, limit))
        .limit(limit)
        .lean<BookingLike[]>(),
    ]);

    const data = await enrichBookings(raw);
    res.status(200).json({ data, meta: paginationMeta(total, page, limit) });
  }),
);

bookingsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const detail = await getBookingDetailForActor(
      req.params.id,
      { id: req.authUser!.id, role: req.authUser!.role },
      { allowAdmin: true },
    );
    res.status(200).json({ data: detail });
  }),
);

bookingsRouter.post(
  "/:id/cancel",
  requireRole("passenger"),
  validateBody(cancelBookingSchema),
  asyncHandler(async (req, res) => {
    const reason = (req.body as { reason?: string }).reason;
    const result = await cancelBookingByActor({
      bookingId: req.params.id,
      actor: { id: req.authUser!.id, role: req.authUser!.role },
      mode: "owner",
      reason,
      requestId: req.requestId,
    });
    res.status(200).json({ data: { booking: result.booking } });
  }),
);
