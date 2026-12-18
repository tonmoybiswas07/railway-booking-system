import mongoose, { Schema } from "mongoose";
import { PAYMENT_STATUSES } from "@railway/shared";

const paymentSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    provider: { type: String, required: true, trim: true },
    providerOrderId: { type: String, trim: true },
    providerPaymentId: { type: String, trim: true },
    providerEventId: { type: String, trim: true },
    providerCheckoutUrl: { type: String, trim: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: "BDT" },
    status: { type: String, enum: PAYMENT_STATUSES, required: true, default: "initiated" },
    idempotencyKey: { type: String, trim: true },
    verifiedAt: { type: Date },
    failureReason: { type: String },
  },
  { timestamps: true },
);

paymentSchema.index({ userId: 1, createdAt: -1 });
paymentSchema.index({ provider: 1, providerOrderId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ provider: 1, providerPaymentId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ provider: 1, providerEventId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true, sparse: true });

export const PaymentModel = mongoose.models.Payment || mongoose.model("Payment", paymentSchema);
