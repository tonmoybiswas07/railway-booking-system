import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { BookingModel } from "../../models/booking.model";
import { ServiceOccurrenceModel } from "../../models/service-occurrence.model";
import { UserModel } from "../../models/user.model";
import { enrichBookings, type BookingLike } from "./booking.enrich";
import { adminBookingsQuerySchema, adminCancelBookingSchema } from "./admin-booking.schema";
import { cancelBookingByActor, getBookingDetailForActor } from "./booking.service";

export const adminBookingsRouter = Router();
adminBookingsRouter.use(requireAuth, requireRole("admin", "super_admin"));

type CustomerSummary = {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
};

type UserLean = {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  phone?: string | null;
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function loadCustomerMap(userIds: mongoose.Types.ObjectId[]) {
  if (userIds.length === 0) return new Map<string, CustomerSummary>();
  const users = await UserModel.find({ _id: { $in: userIds } })
    .select("name email phone")
    .lean<UserLean[]>();
  return new Map(
    users.map((u) => [
      u._id.toString(),
      { id: u._id.toString(), name: u.name, email: u.email, phone: u.phone ?? null },
    ]),
  );
}

adminBookingsRouter.get(
  "/",
  validateQuery(adminBookingsQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, status, journeyDate, trainId, occurrenceId, userId, q } =
      req.query as unknown as {
        page: number;
        limit: number;
        status?: string;
        journeyDate?: string;
        trainId?: string;
        occurrenceId?: string;
        userId?: string;
        q?: string;
      };

    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;
    if (journeyDate) filter.journeyDate = journeyDate;
    if (userId) filter.userId = new mongoose.Types.ObjectId(userId);

    if (trainId) {
      const occurrences = await ServiceOccurrenceModel.find({ trainId: new mongoose.Types.ObjectId(trainId) })
        .select("_id")
        .lean<Array<{ _id: mongoose.Types.ObjectId }>>();
      const occurrenceIds = occurrences.map((o) => o._id.toString());
      if (occurrenceId) {
        if (!occurrenceIds.includes(occurrenceId)) {
          res.status(200).json({ data: [], meta: paginationMeta(0, page, limit) });
          return;
        }
        filter.occurrenceId = new mongoose.Types.ObjectId(occurrenceId);
      } else {
        filter.occurrenceId = { $in: occurrences.map((o) => o._id) };
      }
    } else if (occurrenceId) {
      filter.occurrenceId = new mongoose.Types.ObjectId(occurrenceId);
    }

    if (q) {
      const pattern = escapeRegex(q);
      const matchingUsers = await UserModel.find({
        $or: [
          { name: { $regex: pattern, $options: "i" } },
          { email: { $regex: pattern, $options: "i" } },
          { phone: { $regex: pattern, $options: "i" } },
        ],
      })
        .select("_id")
        .lean<Array<{ _id: mongoose.Types.ObjectId }>>();
      const clauses: Record<string, unknown>[] = [
        { bookingRef: { $regex: pattern, $options: "i" } },
      ];
      if (matchingUsers.length > 0) {
        clauses.push({ userId: { $in: matchingUsers.map((u) => u._id) } });
      }
      filter.$or = clauses;
    }

    const [total, raw] = await Promise.all([
      BookingModel.countDocuments(filter),
      BookingModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(paginationSkip(page, limit))
        .limit(limit)
        .lean<BookingLike[]>(),
    ]);

    const enriched = await enrichBookings(raw);
    const customerMap = await loadCustomerMap([
      ...new Set(raw.map((b) => b.userId.toString())),
    ].map((id) => new mongoose.Types.ObjectId(id)));

    const data = enriched.map((booking) => ({
      ...booking,
      customer: customerMap.get(booking.userId.toString()) ?? null,
    }));

    res.status(200).json({ data, meta: paginationMeta(total, page, limit) });
  }),
);

adminBookingsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const detail = await getBookingDetailForActor(
      req.params.id,
      { id: req.authUser!.id, role: req.authUser!.role },
      { allowAdmin: true },
    );
    const customerMap = await loadCustomerMap([detail.booking.userId]);
    res.status(200).json({
      data: {
        ...detail,
        customer: customerMap.get(detail.booking.userId.toString()) ?? null,
      },
    });
  }),
);

adminBookingsRouter.patch(
  "/:id/cancel",
  validateBody(adminCancelBookingSchema),
  asyncHandler(async (req, res) => {
    const { reason } = req.body as { reason: string };
    const result = await cancelBookingByActor({
      bookingId: req.params.id,
      actor: { id: req.authUser!.id, role: req.authUser!.role },
      mode: "admin",
      reason,
      requestId: req.requestId,
    });
    res.status(200).json({ data: { booking: result.booking, refund: result.refund } });
  }),
);
