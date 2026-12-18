import mongoose from "mongoose";
import { BookingModel } from "../../models/booking.model";
import { RefundModel } from "../../models/refund.model";
import { serializeRefund, type RefundLike } from "../refunds/refund.service";

export type LeanPayment = {
  _id: mongoose.Types.ObjectId;
  bookingId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  provider: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  providerEventId?: string;
  providerCheckoutUrl?: string;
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

/**
 * Serializes payment records with safe booking/refund context. Never exposes
 * provider event IDs, idempotency keys, or gateway internals.
 */
export async function enrichPayments(payments: LeanPayment[]) {
  if (payments.length === 0) return [];
  const bookingIds = [...new Set(payments.map((p) => p.bookingId.toString()))].map(
    (id) => new mongoose.Types.ObjectId(id),
  );
  const [bookings, refunds] = await Promise.all([
    BookingModel.find({ _id: { $in: bookingIds } })
      .select("_id bookingRef status refundStatus journeyDate paymentStatus")
      .lean<BookingSummaryLean[]>(),
    RefundModel.find({ bookingId: { $in: bookingIds } }).lean<RefundLike[]>(),
  ]);
  const bookingMap = new Map(bookings.map((b) => [b._id.toString(), b]));
  const refundMap = new Map(refunds.map((r) => [r.bookingId.toString(), r]));

  return payments.map((payment) => {
    const booking = bookingMap.get(payment.bookingId.toString());
    const refund = refundMap.get(payment.bookingId.toString());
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
      checkoutUrl: payment.providerCheckoutUrl ?? null,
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
      refund: serializeRefund(refund ?? null),
    };
  });
}
