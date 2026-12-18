import mongoose, { Schema } from "mongoose";

const bookingSchema = new Schema(
  {
    bookingRef: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    occurrenceId: { type: Schema.Types.ObjectId, ref: "ServiceOccurrence", required: true, index: true },
    scheduleId: { type: Schema.Types.ObjectId, ref: "Schedule", required: true },
    fromStationId: { type: Schema.Types.ObjectId, ref: "Station", required: true },
    toStationId: { type: Schema.Types.ObjectId, ref: "Station", required: true },
    fromStopOrder: { type: Number, required: true, min: 1 },
    toStopOrder: { type: Number, required: true, min: 2 },
    journeyDate: { type: String, required: true },
    seatIds: [{ type: Schema.Types.ObjectId, ref: "Seat", required: true }],
    totalAmountMinor: { type: Number, required: true, min: 0 },
    currency: { type: String, required: true, default: "BDT" },
    status: { type: String, enum: ["pending_payment", "confirmed", "cancelled", "expired"], required: true, default: "pending_payment" },
    paymentStatus: { type: String, enum: ["unpaid", "pending", "paid", "failed", "refunded"], required: true, default: "unpaid" },
    refundStatus: { type: String, enum: ["not_requested", "requested", "processing", "refunded", "failed", "not_eligible"], required: true, default: "not_requested" },
    holdExpiresAt: { type: Date, required: true },
    idempotencyKey: { type: String, required: true },
    confirmedAt: { type: Date },
    cancelledAt: { type: Date },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User" },
    cancelReason: { type: String },
  },
  { timestamps: true },
);

bookingSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true });
bookingSchema.index({ userId: 1, createdAt: -1 });
bookingSchema.index({ occurrenceId: 1, status: 1 });

export const BookingModel = mongoose.models.Booking || mongoose.model("Booking", bookingSchema);
