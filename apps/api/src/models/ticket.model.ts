import mongoose, { Schema } from "mongoose";

const ticketSchema = new Schema(
  {
    ticketRef: { type: String, required: true, unique: true, index: true },
    bookingId: { type: Schema.Types.ObjectId, ref: "Booking", required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    occurrenceId: { type: Schema.Types.ObjectId, ref: "ServiceOccurrence", required: true },
    qrTokenHash: { type: String, required: true },
    status: { type: String, enum: ["active", "cancelled", "used"], required: true, default: "active" },
    issuedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true },
);

ticketSchema.index({ userId: 1, issuedAt: -1 });

export const TicketModel = mongoose.models.Ticket || mongoose.model("Ticket", ticketSchema);
