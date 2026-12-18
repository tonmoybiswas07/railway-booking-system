import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateQuery } from "../../middlewares/validate";
import { PaymentModel } from "../../models/payment.model";
import { UserModel } from "../../models/user.model";
import { adminPaymentsQuerySchema } from "./admin-payment.schema";
import { enrichPayments, type LeanPayment } from "./payment.enrich";

export const adminPaymentsRouter = Router();
adminPaymentsRouter.use(requireAuth, requireRole("admin", "super_admin"));

type UserLean = {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  phone?: string | null;
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

adminPaymentsRouter.get(
  "/",
  validateQuery(adminPaymentsQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, status, bookingId, userId, q } = req.query as unknown as {
      page: number;
      limit: number;
      status?: string;
      bookingId?: string;
      userId?: string;
      q?: string;
    };
    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;
    if (bookingId) filter.bookingId = new mongoose.Types.ObjectId(bookingId);
    if (userId) filter.userId = new mongoose.Types.ObjectId(userId);
    if (q) {
      const pattern = escapeRegex(q);
      filter.$or = [
        { providerOrderId: { $regex: pattern, $options: "i" } },
        { providerPaymentId: { $regex: pattern, $options: "i" } },
      ];
    }

    const [total, payments] = await Promise.all([
      PaymentModel.countDocuments(filter),
      PaymentModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(paginationSkip(page, limit))
        .limit(limit)
        .lean<LeanPayment[]>(),
    ]);

    const enriched = await enrichPayments(payments);
    const userIds = [...new Set(payments.map((p) => p.userId.toString()))].map(
      (id) => new mongoose.Types.ObjectId(id),
    );
    const users =
      userIds.length > 0
        ? await UserModel.find({ _id: { $in: userIds } })
            .select("name email phone")
            .lean<UserLean[]>()
        : [];
    const customerMap = new Map(
      users.map((u) => [
        u._id.toString(),
        { id: u._id.toString(), name: u.name, email: u.email, phone: u.phone ?? null },
      ]),
    );

    const data = enriched.map((payment, index) => ({
      ...payment,
      customer: customerMap.get(payments[index].userId.toString()) ?? null,
    }));

    res.status(200).json({ data, meta: paginationMeta(total, page, limit) });
  }),
);
