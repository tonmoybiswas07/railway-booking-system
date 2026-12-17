import mongoose, { Schema } from "mongoose";

const seatSchema = new Schema(
  {
    occurrenceId: { type: Schema.Types.ObjectId, ref: "ServiceOccurrence", required: true, index: true },
    coachId: { type: Schema.Types.ObjectId, ref: "Coach", required: true },
    coachCode: { type: String, required: true, trim: true },
    seatNumber: { type: String, required: true, trim: true },
    classCode: { type: String, required: true, trim: true },
    seatKey: { type: String, required: true, unique: true },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

seatSchema.index({ occurrenceId: 1, coachCode: 1, seatNumber: 1 }, { unique: true });
export const SeatModel = mongoose.models.Seat || mongoose.model("Seat", seatSchema);
