import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { canAccessOwnedResource } from "../../lib/access";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { PaymentModel } from "../../models/payment.model";
import { BookingModel } from "../../models/booking.model";
import { myPaymentsQuerySchema } from "./payment.schema";

export const paymentsRouter = Router();
paymentsRouter.use(requireAuth);

type LeanPayment = {
  _id: mongoose.Types.ObjectId;
  bookingId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  provider: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  providerEventId?: string;
  amount: number;
  currency: string;
  status: string;
  verifiedAt?: Date;
  failureReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
  [key: string]: unknown;
};

type BookingSummaryLean = {
  _id: mongoose.Types.ObjectId;
  bookingRef: string;
  status: string;
  refundStatus?: string;
  journeyDate: string;
  paymentStatus: string;
};

async function enrichPayments(payments: LeanPayment[]) {
  if (payments.length === 0) return [];
  const bookingIds = [...new Set(payments.map((p) => p.bookingId.toString()))].map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const bookings = await BookingModel.find({ _id: { $in: bookingIds } })
    .select("_id bookingRef status refundStatus journeyDate paymentStatus")
    .lean<BookingSummaryLean[]>();
  const bookingMap = new Map(bookings.map((b) => [b._id.toString(), b]));

  return payments.map((payment) => {
    const booking = bookingMap.get(payment.bookingId.toString());
    // Never expose provider event IDs or internal idempotency keys to clients.
    const safePayment: Record<string, unknown> = {
      _id: payment._id,
      bookingId: payment.bookingId,
      userId: payment.userId,
      provider: payment.provider,
      providerOrderId: payment.providerOrderId,
      providerPaymentId: payment.providerPaymentId,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      verifiedAt: payment.verifiedAt,
      failureReason: payment.failureReason,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    };
    return {
      ...safePayment,
      transactionRef: payment.providerPaymentId ?? payment.providerOrderId ?? payment._id.toString(),
      booking: booking
        ? {
            id: booking._id.toString(),
            bookingRef: booking.bookingRef,
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            refundStatus: booking.refundStatus ?? "not_requested",
            journeyDate: booking.journeyDate,
          }
        : null,
      refundStatus: booking?.refundStatus ?? "not_requested",
    };
  });
}

paymentsRouter.get(
  "/me",
  validateQuery(myPaymentsQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, status } = req.query as unknown as {
      page: number;
      limit: number;
      status?: string;
    };
    const filter: Record<string, unknown> = {
      userId: new mongoose.Types.ObjectId(req.authUser!.id),
    };
    if (status) filter.status = status;

    const [total, payments] = await Promise.all([
      PaymentModel.countDocuments(filter),
      PaymentModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(paginationSkip(page, limit))
        .limit(limit)
        .lean<LeanPayment[]>(),
    ]);

    const data = await enrichPayments(payments);
    res.status(200).json({ data, meta: paginationMeta(total, page, limit) });
  }),
);

paymentsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Invalid payment id",
      });
    }
    const payment = await PaymentModel.findById(req.params.id).lean<LeanPayment>();
    if (!payment) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Payment not found" });
    }
    if (!canAccessOwnedResource(req.authUser!, payment, { allowAdmin: false })) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have access to this payment",
      });
    }
    const [data] = await enrichPayments([payment]);
    res.status(200).json({ data });
  }),
);
