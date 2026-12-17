import mongoose, { Schema } from "mongoose";

const seatAllocationSchema = new Schema(
  {
    occurrenceId: { type: Schema.Types.ObjectId, ref: "ServiceOccurrence", required: true, index: true },
    seatId: { type: Schema.Types.ObjectId, ref: "Seat", required: true, index: true },
    bookingId: { type: Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    fromStationId: { type: Schema.Types.ObjectId, ref: "Station", required: true },
    toStationId: { type: Schema.Types.ObjectId, ref: "Station", required: true },
    fromStopOrder: { type: Number, required: true, min: 1 },
    toStopOrder: { type: Number, required: true, min: 2 },
    status: { type: String, enum: ["held", "confirmed", "released", "expired"], required: true },
    holdExpiresAt: { type: Date, required: true },
    idempotencyKey: { type: String, required: true },
    releasedAt: { type: Date },
  },
  { timestamps: true },
);

seatAllocationSchema.index({ occurrenceId: 1, seatId: 1, status: 1 });
seatAllocationSchema.index({ holdExpiresAt: 1, status: 1 });
seatAllocationSchema.index({ occurrenceId: 1, seatId: 1, fromStopOrder: 1, toStopOrder: 1, status: 1 });

export const SeatAllocationModel =
  mongoose.models.SeatAllocation || mongoose.model("SeatAllocation", seatAllocationSchema);
