import { Router } from "express";
import mongoose from "mongoose";
import crypto from "crypto";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { BookingModel } from "../../models/booking.model";
import { PassengerModel } from "../../models/passenger.model";
import { SeatAllocationModel } from "../../models/seat-allocation.model";
import { ServiceOccurrenceModel } from "../../models/service-occurrence.model";
import { SeatModel } from "../../models/seat.model";
import { RouteModel } from "../../models/route.model";
import { StationModel } from "../../models/station.model";
import { cancelBookingSchema, createBookingSchema, myBookingsQuerySchema } from "./booking.schema";

type Occ = { _id: mongoose.Types.ObjectId; scheduleId: mongoose.Types.ObjectId; routeId: mongoose.Types.ObjectId; journeyDate: string; status: string; departureAt: Date };

export const bookingsRouter = Router();
bookingsRouter.use(requireAuth);

const HOLD_MINUTES = 10;
const CURRENCY = "BDT";

export function fareForSeat(classCode: string, stopDistance: number) {
  const normalized = classCode.toUpperCase();
  const multiplier = normalized.includes("AC") ? 2.0
    : normalized.includes("SNIGDHA") ? 1.8
    : normalized.includes("S_CHAIR") || normalized.includes("CHAIR") ? 1.2
    : 1.0;
  const amount = Math.max(100, Math.round(stopDistance * 50 * multiplier));
  return amount;
}

export function makeBookingRef() {
  const d = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `RL-${d}-${rand}`;
}

export function isTransientTxError(e: unknown) {
  const err = e as { codeName?: string; errorLabels?: string[]; message?: string };
  const labels = err.errorLabels ?? [];
  return labels.includes("TransientTransactionError") || labels.includes("UnknownTransactionCommitResult") || err.codeName === "WriteConflict";
}

async function expireStaleHoldsForSeats(occurrenceId: string, seatIds: mongoose.Types.ObjectId[], session?: mongoose.ClientSession) {
  const now = new Date();
  const filter = { occurrenceId, seatId: { $in: seatIds }, status: "held", holdExpiresAt: { $lte: now } };
  await SeatAllocationModel.updateMany(filter, { $set: { status: "expired", releasedAt: now } }, { session });
  await BookingModel.updateMany(
    { occurrenceId, status: "pending_payment", holdExpiresAt: { $lte: now } },
    { $set: { status: "expired", paymentStatus: "unpaid" } },
    { session },
  );
}

async function expireBookingIfNeeded(booking: { _id: mongoose.Types.ObjectId; status: string; holdExpiresAt: Date; occurrenceId: mongoose.Types.ObjectId | string }) {
  if (booking.status !== "pending_payment") return booking;
  if (new Date(booking.holdExpiresAt).getTime() > Date.now()) return booking;
  const now = new Date();
  await SeatAllocationModel.updateMany(
    { bookingId: booking._id, status: "held", holdExpiresAt: { $lte: now } },
    { $set: { status: "expired", releasedAt: now } },
  );
  const updated = await BookingModel.findOneAndUpdate(
    { _id: booking._id, status: "pending_payment" },
    { $set: { status: "expired", paymentStatus: "unpaid" } },
    { new: true },
  ).lean();
  return updated ?? { ...booking, status: "expired", paymentStatus: "unpaid" };
}

bookingsRouter.post("/", requireRole("passenger"), validateBody(createBookingSchema), asyncHandler(async (req, res) => {
  const idempotencyKey = req.header("Idempotency-Key")?.trim();
  if (!idempotencyKey) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Idempotency-Key header is required" });
  }

  const userId = req.authUser!.id;
  const { occurrenceId, fromStationId, toStationId, seats, passenger } = req.body as {
    occurrenceId: string; fromStationId: string; toStationId: string;
    seats: Array<{ seatId: string }>; passenger: { fullName: string; phone?: string; age?: number; gender?: "male"|"female"|"other"|"unspecified" };
  };

  const existing = await BookingModel.findOne({ userId, idempotencyKey }).lean();
  if (existing) {
    res.status(200).json({ data: { booking: existing, idempotent: true } });
    return;
  }

  const seatIds = seats.map((s) => s.seatId);
  if (new Set(seatIds).size !== seatIds.length) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Duplicate seatIds are not allowed" });
  }

  const occurrence = await ServiceOccurrenceModel.findById(occurrenceId).lean<Occ>();
  if (!occurrence) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Service occurrence not found" });
  if (occurrence.status !== "scheduled") throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Service occurrence is not available" });
  if (occurrence.journeyDate < new Date().toISOString().slice(0, 10)) {
    throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Cannot book past journey" });
  }

  type RouteLean = { _id: mongoose.Types.ObjectId; stops: Array<{ stationId: mongoose.Types.ObjectId; stopOrder: number }> };
  type StationLean = { _id: mongoose.Types.ObjectId; code: string; name: string };
  const [route, fromStation, toStation] = await Promise.all([
    RouteModel.findById(occurrence.routeId).lean<RouteLean>(),
    StationModel.findById(fromStationId).lean<StationLean>(),
    StationModel.findById(toStationId).lean<StationLean>(),
  ]);
  if (!route) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Route not found" });
  if (!fromStation || !toStation) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Station not found" });
  const fromStop = route.stops.find((s) => s.stationId.toString() === fromStationId);
  const toStop = route.stops.find((s) => s.stationId.toString() === toStationId);
  if (!fromStop || !toStop || fromStop.stopOrder >= toStop.stopOrder) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid origin/destination for this route" });
  }

  type SeatLean = { _id: mongoose.Types.ObjectId; classCode: string };
  const seatDocs = await SeatModel.find({ _id: { $in: seatIds }, occurrenceId, isActive: true }).lean<SeatLean[]>();
  if (seatDocs.length !== seatIds.length) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "One or more seats are invalid for this occurrence" });
  }

  const distance = toStop.stopOrder - fromStop.stopOrder;
  const totalAmountMinor = seatDocs.reduce((sum, s) => sum + fareForSeat(s.classCode, distance), 0);
  const now = new Date();
  const holdExpiresAt = new Date(now.getTime() + HOLD_MINUTES * 60 * 1000);

  const run = async () => {
    const session = await mongoose.startSession();
    try {
      let createdBooking: unknown;
      await session.withTransaction(async () => {
        // expire stale holds for selected seats inside tx
        await expireStaleHoldsForSeats(occurrenceId, seatDocs.map((s) => (s as { _id: mongoose.Types.ObjectId })._id), session);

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
        }).select("seatId status").session(session).lean();

        if (conflicts.length > 0) {
          throw new AppError({ statusCode: 409, code: "CONFLICT", message: "One or more selected seats are no longer available for this segment" });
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
        await PassengerModel.create([{
          bookingId: booking._id,
          userId,
          fullName: passenger.fullName,
          phone: passenger.phone,
          age: passenger.age,
          gender: passenger.gender,
          seatId: seatIds[0],
        }], { session });

        createdBooking = booking.toObject();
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
          res.status(200).json({ data: { booking: existingBooking, idempotent: true } });
          return;
        }
      }
      if (isTransientTxError(e) && attempt < 2) continue;
      throw e;
    }
  }
  throw lastErr;
}));

bookingsRouter.get("/me", validateQuery(myBookingsQuerySchema), asyncHandler(async (req, res) => {
  const { page, limit, status } = req.query as unknown as { page: number; limit: number; status?: string };
  const filter: Record<string, unknown> = { userId: req.authUser!.id };
  if (status) filter.status = status;
  // Lazy expiry for pending bookings in this user's page scope.
  const now = new Date();
  const pending = await BookingModel.find({ userId: req.authUser!.id, status: "pending_payment", holdExpiresAt: { $lte: now } }).select("_id").lean();
  if (pending.length > 0) {
    const ids = pending.map((b) => b._id);
    await SeatAllocationModel.updateMany({ bookingId: { $in: ids }, status: "held" }, { $set: { status: "expired", releasedAt: now } });
    await BookingModel.updateMany({ _id: { $in: ids }, status: "pending_payment" }, { $set: { status: "expired", paymentStatus: "unpaid" } });
  }
  const total = await BookingModel.countDocuments(filter);
  const data = await BookingModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean();
  res.json({ data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } });
}));

bookingsRouter.get("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid booking id" });
  type BookingLean = { _id: mongoose.Types.ObjectId; userId: mongoose.Types.ObjectId; occurrenceId: mongoose.Types.ObjectId; status: string; holdExpiresAt: Date; [k: string]: unknown };
  const found = await BookingModel.findById(req.params.id).lean<BookingLean>();
  if (!found) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Booking not found" });
  const user = req.authUser!;
  if (user.role === "passenger" && found.userId.toString() !== user.id) {
    throw new AppError({ statusCode: 403, code: "FORBIDDEN", message: "You do not have access to this booking" });
  }
  const booking = await expireBookingIfNeeded(found);
  const [passengers, allocations, seats] = await Promise.all([
    PassengerModel.find({ bookingId: found._id }).lean(),
    SeatAllocationModel.find({ bookingId: found._id }).select("seatId status holdExpiresAt fromStopOrder toStopOrder").lean(),
    SeatModel.find({ _id: { $in: (booking as { seatIds?: mongoose.Types.ObjectId[] }).seatIds ?? [] } }).select("_id coachCode seatNumber classCode").lean(),
  ]);
  res.json({ data: { booking, passengers, allocations, seats } });
}));

bookingsRouter.post("/:id/cancel", requireRole("passenger"), validateBody(cancelBookingSchema), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid booking id" });
  const reason = (req.body as { reason?: string }).reason;

  const session = await mongoose.startSession();
  try {
    let resultBooking: unknown;
    await session.withTransaction(async () => {
      const booking = await BookingModel.findById(req.params.id).session(session);
      if (!booking) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Booking not found" });
      const user = req.authUser!;
      if (booking.userId.toString() !== user.id) {
        throw new AppError({ statusCode: 403, code: "FORBIDDEN", message: "You do not have access to this booking" });
      }

      if (["cancelled", "expired"].includes(booking.status)) {
        throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Booking is already cancelled/expired" });
      }
      if (booking.status === "pending_payment" && booking.holdExpiresAt && new Date(booking.holdExpiresAt).getTime() <= Date.now()) {
        booking.status = "expired";
        booking.paymentStatus = "unpaid";
        await booking.save({ session });
        await SeatAllocationModel.updateMany({ bookingId: booking._id, status: "held" }, { $set: { status: "expired", releasedAt: new Date() } }, { session });
        throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Booking hold has expired" });
      }

      const occurrence = await ServiceOccurrenceModel.findById(booking.occurrenceId).session(session).lean<Occ>();
      if (!occurrence) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Occurrence not found" });

      const now = new Date();
      const departureAt = new Date(occurrence.departureAt);
      const msBeforeDeparture = departureAt.getTime() - now.getTime();
      const twoHours = 2 * 60 * 60 * 1000;

      if (booking.status === "confirmed") {
        // Payment integration not implemented yet; only allow confirmed+unpaid/none in this MVP state.
        if (booking.paymentStatus === "paid") {
          throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Paid booking cancellation/refund is not supported before payment module is implemented" });
        }
        if (msBeforeDeparture <= twoHours) {
          throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Confirmed bookings can only be cancelled more than 2 hours before departure" });
        }
      }
      // pending_payment can be cancelled by owner

      booking.status = "cancelled";
      booking.cancelledAt = now;
      booking.cancelledBy = new mongoose.Types.ObjectId(user.id);
      booking.cancelReason = reason;
      await booking.save({ session });

      await SeatAllocationModel.updateMany(
        { bookingId: booking._id, status: { $in: ["held", "confirmed"] } },
        { $set: { status: "released", releasedAt: now } },
        { session },
      );

      resultBooking = booking.toObject();
    });
    res.json({ data: { booking: resultBooking } });
  } finally {
    await session.endSession();
  }
}));
