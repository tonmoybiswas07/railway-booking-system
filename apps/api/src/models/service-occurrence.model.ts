import mongoose, { Schema } from "mongoose";

const serviceOccurrenceSchema = new Schema(
  {
    scheduleId: { type: Schema.Types.ObjectId, ref: "Schedule", required: true, index: true },
    trainId: { type: Schema.Types.ObjectId, ref: "Train", required: true },
    routeId: { type: Schema.Types.ObjectId, ref: "Route", required: true },
    journeyDate: { type: String, required: true },
    status: { type: String, enum: ["scheduled", "cancelled", "completed"], required: true, default: "scheduled" },
    departureAt: { type: Date, required: true },
    arrivalAt: { type: Date, required: true },
  },
  { timestamps: true },
);

serviceOccurrenceSchema.index({ scheduleId: 1, journeyDate: 1 }, { unique: true });
export const ServiceOccurrenceModel =
  mongoose.models.ServiceOccurrence || mongoose.model("ServiceOccurrence", serviceOccurrenceSchema);
