import mongoose, { Schema } from "mongoose";

const passengerSchema = new Schema(
  {
    bookingId: { type: Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    fullName: { type: String, required: true, trim: true },
    age: { type: Number, min: 0, max: 120 },
    gender: { type: String, enum: ["male", "female", "other", "unspecified"] },
    phone: { type: String, trim: true },
    seatId: { type: Schema.Types.ObjectId, ref: "Seat" },
  },
  { timestamps: true },
);

export const PassengerModel = mongoose.models.Passenger || mongoose.model("Passenger", passengerSchema);
