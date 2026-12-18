import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { BookingModel } from "../../models/booking.model";
import { UserModel, toSafeUser } from "../../models/user.model";
import { adminPassengersQuerySchema, adminUpdatePassengerSchema } from "./admin-passenger.schema";
import { updateManagedUser } from "../users/user.service";

export const adminPassengersRouter = Router();
adminPassengersRouter.use(requireAuth, requireRole("admin", "super_admin"));

type PassengerBookingLean = {
  _id: mongoose.Types.ObjectId;
  bookingRef: string;
  status: string;
  paymentStatus: string;
  refundStatus?: string;
  journeyDate: string;
  totalAmountMinor: number;
  currency: string;
  createdAt?: Date | string;
  cancelledAt?: Date | string;
  cancelReason?: string;
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function serializePassengerBooking(booking: PassengerBookingLean) {
  return {
    id: booking._id.toString(),
    bookingRef: booking.bookingRef,
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    refundStatus: booking.refundStatus ?? "not_requested",
    journeyDate: booking.journeyDate,
    totalAmountMinor: booking.totalAmountMinor,
    currency: booking.currency,
    createdAt: booking.createdAt ?? null,
    cancelledAt: booking.cancelledAt ?? null,
    cancelReason: booking.cancelReason ?? null,
  };
}

async function findPassengerById(id: string) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid passenger id" });
  }
  const user = await UserModel.findById(id);
  if (!user) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Passenger not found" });
  }
  // Only passenger accounts are manageable through passenger support endpoints.
  if (user.role !== "passenger") {
    throw new AppError({
      statusCode: 403,
      code: "FORBIDDEN",
      message: "Account is not a passenger account",
    });
  }
  return user;
}

adminPassengersRouter.get(
  "/",
  validateQuery(adminPassengersQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, status, q } = req.query as unknown as {
      page: number;
      limit: number;
      status?: string;
      q?: string;
    };
    const filter: Record<string, unknown> = { role: "passenger" };
    if (status) filter.status = status;
    if (q) {
      const pattern = escapeRegex(q);
      filter.$or = [
        { name: { $regex: pattern, $options: "i" } },
        { email: { $regex: pattern, $options: "i" } },
        { phone: { $regex: pattern, $options: "i" } },
      ];
    }

    const [total, users] = await Promise.all([
      UserModel.countDocuments(filter),
      UserModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(paginationSkip(page, limit))
        .limit(limit),
    ]);

    res.status(200).json({
      data: users.map(toSafeUser),
      meta: paginationMeta(total, page, limit),
    });
  }),
);

adminPassengersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = await findPassengerById(req.params.id);
    const bookings = await BookingModel.find({ userId: user._id })
      .sort({ createdAt: -1 })
      .limit(20)
      .select(
        "_id bookingRef status paymentStatus refundStatus journeyDate totalAmountMinor currency createdAt cancelledAt cancelReason",
      )
      .lean<PassengerBookingLean[]>();

    res.status(200).json({
      data: {
        passenger: toSafeUser(user),
        bookings: bookings.map(serializePassengerBooking),
      },
    });
  }),
);

adminPassengersRouter.patch(
  "/:id",
  validateBody(adminUpdatePassengerSchema),
  asyncHandler(async (req, res) => {
    const target = await findPassengerById(req.params.id);
    const body = req.body as {
      name?: string;
      phone?: string;
      status?: "active" | "inactive" | "locked";
    };
    const passenger = await updateManagedUser({
      targetId: target._id.toString(),
      updates: body,
      actor: { id: req.authUser!.id, role: req.authUser!.role },
      requestId: req.requestId,
      passengerOnly: true,
    });
    res.status(200).json({ data: { passenger } });
  }),
);
