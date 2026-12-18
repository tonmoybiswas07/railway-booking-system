import mongoose from "mongoose";
import type { RefundRecordStatus, Role } from "@railway/shared";
import { logger } from "../../lib/logger";
import { AppError } from "../../lib/errors";
import { isTransientTxError } from "../bookings/booking.rules";
import { BookingModel } from "../../models/booking.model";
import { PaymentModel } from "../../models/payment.model";
import { RefundModel } from "../../models/refund.model";
import { canTransitionRefundStatus, isRefundRecordStatus } from "./refund.rules";
import { writeAuditLog } from "../audit/audit.service";

export type RefundLike = {
  _id: mongoose.Types.ObjectId;
  bookingId: mongoose.Types.ObjectId;
  paymentId?: mongoose.Types.ObjectId | null;
  userId: mongoose.Types.ObjectId;
  amount: number;
  currency: string;
  status: RefundRecordStatus;
  reason?: string;
  providerRefundId?: string;
  note?: string;
  processedBy?: mongoose.Types.ObjectId;
  processedAt?: Date;
  failureReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

export function serializeRefund(refund: RefundLike | null | undefined) {
  if (!refund) return null;
  return {
    _id: refund._id.toString(),
    bookingId: refund.bookingId.toString(),
    paymentId: refund.paymentId ? refund.paymentId.toString() : null,
    userId: refund.userId.toString(),
    amount: refund.amount,
    currency: refund.currency,
    status: refund.status,
    reason: refund.reason ?? null,
    providerRefundId: refund.providerRefundId ?? null,
    note: refund.note ?? null,
    processedAt: refund.processedAt ?? null,
    failureReason: refund.failureReason ?? null,
    createdAt: refund.createdAt ?? null,
    updatedAt: refund.updatedAt ?? null,
  };
}

export type UpdateRefundStatusInput = {
  refundId: string;
  status: RefundRecordStatus;
  providerRefundId?: string;
  note?: string;
  failureReason?: string;
  actorId: string;
  actorRole: Role;
  requestId?: string;
};

/**
 * Admin refund status update: transactionally keeps refund record, booking
 * refundStatus and paid payment status consistent. Duplicate/unchanged
 * updates return the existing record without re-processing the refund.
 */
export async function updateRefundStatus(input: UpdateRefundStatusInput) {
  if (!mongoose.isValidObjectId(input.refundId)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid refund id" });
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const session = await mongoose.startSession();
    try {
      let result:
        | {
            refund: ReturnType<typeof serializeRefund>;
            idempotent: boolean;
            bookingRefundStatus: string | null;
            paymentStatus: string | null;
          }
        | undefined;

      await session.withTransaction(async () => {
        const refund = await RefundModel.findById(input.refundId).session(session);
        if (!refund) {
          throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Refund not found" });
        }

        const from = refund.status as RefundRecordStatus;
        if (!isRefundRecordStatus(from) || !canTransitionRefundStatus(from, input.status)) {
          throw new AppError({
            statusCode: 422,
            code: "BUSINESS_RULE_VIOLATION",
            message: `Refund cannot transition from ${from} to ${input.status}`,
          });
        }

        if (from === input.status) {
          result = {
            refund: serializeRefund(refund.toObject() as RefundLike),
            idempotent: true,
            bookingRefundStatus: null,
            paymentStatus: null,
          };
          return;
        }

        const now = new Date();
        const beforeSnapshot = {
          status: from,
          note: refund.note ?? null,
          providerRefundId: refund.providerRefundId ?? null,
          failureReason: refund.failureReason ?? null,
          processedAt: refund.processedAt ?? null,
        };
        refund.status = input.status;
        if (input.providerRefundId) refund.providerRefundId = input.providerRefundId;
        if (input.note) refund.note = input.note;
        refund.processedBy = new mongoose.Types.ObjectId(input.actorId);
        if (input.status === "refunded" || input.status === "failed") {
          refund.processedAt = now;
        }
        if (input.status === "failed") {
          refund.failureReason = input.failureReason ?? input.note ?? "Refund could not be completed";
        } else if (input.status === "refunded") {
          refund.failureReason = undefined;
        }
        await refund.save({ session });

        await BookingModel.updateOne(
          { _id: refund.bookingId },
          { $set: { refundStatus: input.status } },
          { session },
        );

        let paymentStatus: string | null = null;
        if (input.status === "refunded") {
          paymentStatus = "refunded";
          if (refund.paymentId) {
            await PaymentModel.updateOne(
              { _id: refund.paymentId, status: "paid" },
              { $set: { status: "refunded" } },
              { session },
            );
          } else {
            await PaymentModel.updateMany(
              { bookingId: refund.bookingId, status: "paid" },
              { $set: { status: "refunded" } },
              { session },
            );
          }
        }

        logger.info("Refund status updated", {
          refundId: input.refundId,
          bookingId: refund.bookingId.toString(),
          from,
          to: input.status,
          actorId: input.actorId,
        });

        await writeAuditLog(
          {
            actor: { id: input.actorId, role: input.actorRole },
            action: "REFUND_STATUS_UPDATED",
            entityType: "refund",
            entityId: refund._id,
            before: beforeSnapshot,
            after: {
              status: refund.status,
              note: refund.note ?? null,
              providerRefundId: refund.providerRefundId ?? null,
              failureReason: refund.failureReason ?? null,
              processedAt: refund.processedAt ?? null,
            },
            metadata: {
              bookingId: refund.bookingId.toString(),
              paymentId: refund.paymentId ? refund.paymentId.toString() : null,
              amount: refund.amount,
              currency: refund.currency,
              paymentStatus,
            },
            requestId: input.requestId,
          },
          session,
        );

        result = {
          refund: serializeRefund(refund.toObject() as RefundLike),
          idempotent: false,
          bookingRefundStatus: input.status,
          paymentStatus,
        };
      });

      if (!result) throw new Error("Refund update did not complete");
      return result;
    } catch (error) {
      lastError = error;
      if (isTransientTxError(error) && attempt < 2) continue;
      throw error;
    } finally {
      await session.endSession();
    }
  }
  throw lastError;
}
