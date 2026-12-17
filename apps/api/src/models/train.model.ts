import mongoose, { Schema } from "mongoose";

const trainSchema = new Schema(
  {
    trainNumber: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true, trim: true },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true },
);

export const TrainModel = mongoose.models.Train || mongoose.model("Train", trainSchema);
