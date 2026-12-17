import mongoose, { Schema } from "mongoose";

const coachSchema = new Schema(
  {
    scheduleId: { type: Schema.Types.ObjectId, ref: "Schedule", required: true, index: true },
    occurrenceId: { type: Schema.Types.ObjectId, ref: "ServiceOccurrence", default: null, index: true },
    coachCode: { type: String, required: true, trim: true },
    classCode: { type: String, required: true, trim: true },
    seatCount: { type: Number, required: true, min: 1 },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

coachSchema.index({ scheduleId: 1, coachCode: 1, occurrenceId: 1 }, { unique: true });
export const CoachModel = mongoose.models.Coach || mongoose.model("Coach", coachSchema);
