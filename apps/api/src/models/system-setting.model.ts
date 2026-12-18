import mongoose, { Schema } from "mongoose";

const systemSettingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, trim: true, index: true },
    value: { type: Schema.Types.Mixed, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export const SystemSettingModel =
  mongoose.models.SystemSetting || mongoose.model("SystemSetting", systemSettingSchema);
