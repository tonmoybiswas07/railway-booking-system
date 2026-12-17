import mongoose, { Schema } from "mongoose";

const stationSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, minlength: 2, maxlength: 10 },
    name: { type: String, required: true, trim: true },
    city: { type: String, trim: true },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

export const StationModel = mongoose.models.Station || mongoose.model("Station", stationSchema);
