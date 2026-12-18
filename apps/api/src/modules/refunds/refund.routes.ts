import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { requireIdempotencyKey } from "../../lib/idempotency";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { BookingModel } from "../../models/booking.model";
import { PaymentModel } from "../../models/payment.model";
import { RefundModel } from "../../models/refund.model";
import { refundListQuerySchema, updateRefundSchema } from "./refund.schema";
import { serializeRefund, updateRefundStatus, type RefundLike } from "./refund.service";

export const refundsRouter = Router();
refundsRouter.use(requireAuth, requireRole("admin", "super_admin"));

type BookingSummary = {
  _id: mongoose.Types.ObjectId;
  bookingRef: string;
  status: string;
  paymentStatus: string;
  refundStatus: string;
  journeyDate: string;
  userId: mongoose.Types.ObjectId;
};

type PaymentSummary = {
  _id: mongoose.Types.ObjectId;
  provider: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  amount: number;
  currency: string;
  status: string;
};

async function enrichRefunds(refunds: RefundLike[]) {
  if (refunds.length === 0) return [];
  const bookingIds = [...new Set(refunds.map((r) => r.bookingId.toString()))].map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const paymentIds = refunds
    .filter((r) => r.paymentId)
    .map((r) => new mongoose.Types.ObjectId(r.paymentId!.toString()));

  const [bookings, payments] = await Promise.all([
    BookingModel.find({ _id: { $in: bookingIds } })
      .select("_id bookingRef status paymentStatus refundStatus journeyDate userId")
      .lean<BookingSummary[]>(),
    paymentIds.length > 0
      ? PaymentModel.find({ _id: { $in: paymentIds } })
          .select("_id provider providerOrderId providerPaymentId amount currency status")
          .lean<PaymentSummary[]>()
      : Promise.resolve([] as PaymentSummary[]),
  ]);

  const bookingMap = new Map(bookings.map((b) => [b._id.toString(), b]));
  const paymentMap = new Map(payments.map((p) => [p._id.toString(), p]));

  return refunds.map((refund) => {
    const booking = bookingMap.get(refund.bookingId.toString());
    const payment = refund.paymentId ? paymentMap.get(refund.paymentId.toString()) : undefined;
    return {
      ...serializeRefund(refund),
      booking: booking
        ? {
            id: booking._id.toString(),
            bookingRef: booking.bookingRef,
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            refundStatus: booking.refundStatus,
            journeyDate: booking.journeyDate,
            userId: booking.userId.toString(),
          }
        : null,
      payment: payment
        ? {
            id: payment._id.toString(),
            provider: payment.provider,
            transactionRef:
              payment.providerPaymentId ?? payment.providerOrderId ?? payment._id.toString(),
            amount: payment.amount,
            currency: payment.currency,
            status: payment.status,
          }
        : null,
    };
  });
}

refundsRouter.get(
  "/",
  validateQuery(refundListQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, status } = req.query as unknown as {
      page: number;
      limit: number;
      status?: string;
    };
    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;

    const [total, refunds] = await Promise.all([
      RefundModel.countDocuments(filter),
      RefundModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(paginationSkip(page, limit))
        .limit(limit)
        .lean<RefundLike[]>(),
    ]);

    const data = await enrichRefunds(refunds);
    res.status(200).json({ data, meta: paginationMeta(total, page, limit) });
  }),
);

refundsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid refund id" });
    }
    const refund = await RefundModel.findById(req.params.id).lean<RefundLike>();
    if (!refund) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Refund not found" });
    }
    const [data] = await enrichRefunds([refund]);
    res.status(200).json({ data });
  }),
);

refundsRouter.patch(
  "/:id",
  validateBody(updateRefundSchema),
  asyncHandler(async (req, res) => {
    requireIdempotencyKey(req);
    const body = req.body as {
      status: "requested" | "processing" | "refunded" | "failed";
      providerRefundId?: string;
      note?: string;
    };
    const result = await updateRefundStatus({
      refundId: req.params.id,
      status: body.status,
      providerRefundId: body.providerRefundId,
      note: body.note,
      actorId: req.authUser!.id,
      actorRole: req.authUser!.role,
      requestId: req.requestId,
    });
    res.status(200).json({ data: result });
  }),
);
