import mongoose, { Schema } from "mongoose";

const coachTemplateSchema = new Schema(
  {
    coachCode: { type: String, required: true, trim: true },
    classCode: { type: String, required: true, trim: true },
    seatCount: { type: Number, required: true, min: 1 },
  },
  { _id: false },
);

const scheduleSchema = new Schema(
  {
    trainId: { type: Schema.Types.ObjectId, ref: "Train", required: true, index: true },
    routeId: { type: Schema.Types.ObjectId, ref: "Route", required: true, index: true },
    scheduleCode: { type: String, required: true, unique: true, trim: true, uppercase: true },
    departureTime: { type: String, required: true },
    arrivalTime: { type: String, required: true },
    operatingDays: { type: [Number], required: true },
    status: { type: String, enum: ["active", "inactive"], required: true, default: "active" },
    coachTemplate: { type: [coachTemplateSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export const ScheduleModel = mongoose.models.Schedule || mongoose.model("Schedule", scheduleSchema);
