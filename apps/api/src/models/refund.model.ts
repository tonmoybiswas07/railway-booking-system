import mongoose, { Schema } from "mongoose";
import { REFUND_RECORD_STATUSES } from "@railway/shared";

/**
 * Refund record created when an eligible paid cancellation is accepted.
 * Unique bookingId prevents duplicate refund processing for one booking.
 */
const refundSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: "Booking", required: true, unique: true, index: true },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: "BDT" },
    status: { type: String, enum: REFUND_RECORD_STATUSES, required: true, default: "requested" },
    reason: { type: String, trim: true },
    providerRefundId: { type: String, trim: true },
    note: { type: String, trim: true },
    processedBy: { type: Schema.Types.ObjectId, ref: "User" },
    processedAt: { type: Date },
    failureReason: { type: String, trim: true },
  },
  { timestamps: true },
);

refundSchema.index({ userId: 1, createdAt: -1 });
refundSchema.index({ status: 1, createdAt: -1 });

export const RefundModel = mongoose.models.Refund || mongoose.model("Refund", refundSchema);
