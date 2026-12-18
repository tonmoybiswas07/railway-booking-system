export const BOOKING_STATUSES = [
  "pending_payment",
  "confirmed",
  "cancelled",
  "expired",
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "initiated",
  "pending_verification",
  "paid",
  "failed",
  "cancelled",
  "refunded",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REFUND_STATUSES = [
  "not_requested",
  "requested",
  "processing",
  "refunded",
  "failed",
  "not_eligible",
] as const;

export type RefundStatus = (typeof REFUND_STATUSES)[number];

/** Refund record lifecycle (one record per booking/refund request). */
export const REFUND_RECORD_STATUSES = ["requested", "processing", "refunded", "failed"] as const;

export type RefundRecordStatus = (typeof REFUND_RECORD_STATUSES)[number];

export const TICKET_STATUSES = ["active", "cancelled", "used"] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];
