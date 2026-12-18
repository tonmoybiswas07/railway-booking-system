import mongoose, { Schema } from "mongoose";

/**
 * Idempotency ledger for provider webhook events. A unique (provider, eventId)
 * index guarantees each provider event is processed at most once, while the
 * record is written inside the same transaction as payment/booking changes so
 * failed transactions remain retryable.
 */
export const WEBHOOK_EVENT_STATUSES = ["processed"] as const;

const webhookEventSchema = new Schema(
  {
    provider: { type: String, required: true, trim: true },
    eventId: { type: String, required: true, trim: true },
    eventType: { type: String, required: true, trim: true },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment" },
    status: { type: String, enum: WEBHOOK_EVENT_STATUSES, required: true, default: "processed" },
    outcome: { type: String, trim: true },
  },
  { timestamps: true },
);

webhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });
webhookEventSchema.index({ paymentId: 1, createdAt: -1 });

export const WebhookEventModel =
  mongoose.models.WebhookEvent || mongoose.model("WebhookEvent", webhookEventSchema);
