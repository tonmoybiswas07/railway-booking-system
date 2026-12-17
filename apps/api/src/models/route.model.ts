import mongoose, { Schema } from "mongoose";

const routeStopSchema = new Schema(
  {
    stationId: { type: Schema.Types.ObjectId, ref: "Station", required: true },
    stopOrder: { type: Number, required: true, min: 1 },
    arrivalOffsetMinutes: { type: Number, min: 0 },
    departureOffsetMinutes: { type: Number, min: 0 },
    dayOffset: { type: Number, required: true, min: 0, default: 0 },
  },
  { _id: false },
);

const routeSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    stops: { type: [routeStopSchema], required: true },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

routeSchema.index({ "stops.stationId": 1 });
export const RouteModel = mongoose.models.Route || mongoose.model("Route", routeSchema);
