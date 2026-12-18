import crypto from "crypto";

export type WebhookEventType = "payment.succeeded" | "payment.failed" | "payment.cancelled";
export type NormalizedWebhookEventType = WebhookEventType | "payment.pending";

/** HMAC-SHA256 hex signature over the exact raw webhook request body. */
export function signWebhookPayload(rawBody: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

/**
 * Constant-time verification of a provider webhook signature. Accepts an
 * optional `sha256=` prefix to match common gateway header conventions.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string | undefined | null,
  secret: string,
): boolean {
  if (!signature) return false;
  const provided = signature.trim().replace(/^sha256=/i, "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(provided)) return false;
  const expected = signWebhookPayload(rawBody, secret);
  const a = Buffer.from(provided, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Maps SSLCommerz validation/IPN statuses to normalized payment events. */
export function mapSslCommerzStatus(
  status: string | undefined | null,
): WebhookEventType | "pending" {
  const normalized = (status ?? "").trim().toUpperCase();
  if (normalized === "VALID" || normalized === "VALIDATED") return "payment.succeeded";
  if (normalized === "FAILED") return "payment.failed";
  if (normalized === "CANCELLED" || normalized === "CANCELED") return "payment.cancelled";
  return "pending";
}

export type VerifiedPaymentCheck = {
  expectedAmount: number;
  expectedCurrency: string;
  verifiedAmount: number | string | null | undefined;
  verifiedCurrency: string | null | undefined;
  expectedOrderId?: string;
  verifiedOrderId?: string | null;
  expectedStoreId?: string;
  verifiedStoreId?: string | null;
};

/**
 * Server-side verification guard: the provider-confirmed amount, currency,
 * transaction reference and store must all match the local payment record.
 */
export function validateVerifiedPayment(
  input: VerifiedPaymentCheck,
): { ok: true } | { ok: false; reason: string } {
  const amount =
    typeof input.verifiedAmount === "string" ? Number(input.verifiedAmount) : input.verifiedAmount;
  if (amount == null || !Number.isFinite(amount) || Math.abs(amount - input.expectedAmount) > 0.005) {
    return { ok: false, reason: "Paid amount does not match the booking amount" };
  }
  if ((input.verifiedCurrency ?? "").trim().toUpperCase() !== input.expectedCurrency.trim().toUpperCase()) {
    return { ok: false, reason: "Payment currency does not match the booking currency" };
  }
  if (input.expectedOrderId) {
    const verifiedOrderId = (input.verifiedOrderId ?? "").trim();
    if (!verifiedOrderId || verifiedOrderId !== input.expectedOrderId) {
      return { ok: false, reason: "Provider transaction reference mismatch" };
    }
  }
  if (input.expectedStoreId) {
    const verifiedStoreId = (input.verifiedStoreId ?? "").trim();
    if (!verifiedStoreId || verifiedStoreId !== input.expectedStoreId) {
      return { ok: false, reason: "Provider store mismatch" };
    }
  }
  return { ok: true };
}

export type WebhookDecisionPayment = {
  status: string;
  amount: number;
  currency: string;
};

export type WebhookDecisionBooking = {
  status: string;
  holdExpiresAt: Date | string;
};

export type WebhookDecisionInput = {
  eventType: NormalizedWebhookEventType;
  eventAmount: number;
  eventCurrency: string;
  payment: WebhookDecisionPayment;
  booking: WebhookDecisionBooking | null;
  mismatchReason?: string | null;
  now?: Date;
};

export type WebhookDecision =
  | { action: "confirm" }
  | { action: "mark_pending_verification"; reason: string; expireBooking: boolean }
  | {
      action: "fail";
      paymentStatus: "failed" | "cancelled";
      reason: string;
      expireBooking: boolean;
    }
  | { action: "noop"; reason: string };

/**
 * Pure, deterministic webhook state machine.
 * - Never confirms a payment unless the event is a verified success with
 *   matching amount/currency, an active hold, a pending-paid attempt and a
 *   pending_payment booking.
 * - Delayed/duplicate/out-of-order or mismatched events never double-confirm;
 *   ambiguous success events move to `pending_verification` for reconciliation.
 * - Failed/cancelled events leave the booking `pending_payment` until hold expiry.
 */
export function decideWebhookTransition(input: WebhookDecisionInput): WebhookDecision {
  const now = input.now ?? new Date();
  const paymentSettled = input.payment.status === "paid" || input.payment.status === "refunded";

  // Already paid/refunded payments are final: ignore duplicate success and late
  // failure events without mutating anything.
  if (paymentSettled) {
    return { action: "noop", reason: "Payment was already settled" };
  }

  if (input.mismatchReason) {
    return {
      action: "mark_pending_verification",
      reason: `${input.mismatchReason}; manual reconciliation required`,
      expireBooking: false,
    };
  }

  const amountOk = Math.abs(input.eventAmount - input.payment.amount) <= 0.005;
  const currencyOk =
    input.eventCurrency.trim().toUpperCase() === input.payment.currency.trim().toUpperCase();
  if (!amountOk || !currencyOk) {
    return {
      action: "mark_pending_verification",
      reason: !amountOk
        ? "Payment amount mismatch; manual reconciliation required"
        : "Payment currency mismatch; manual reconciliation required",
      expireBooking: false,
    };
  }

  const holdExpired =
    Boolean(input.booking) &&
    new Date(input.booking!.holdExpiresAt).getTime() <= now.getTime();

  if (input.eventType === "payment.pending") {
    return {
      action: "mark_pending_verification",
      reason: "Provider reported an unrecognized payment state; manual reconciliation required",
      expireBooking: false,
    };
  }

  if (input.eventType === "payment.succeeded") {
    if (input.payment.status === "failed" || input.payment.status === "cancelled") {
      return {
        action: "mark_pending_verification",
        reason: `Delayed success received for a ${input.payment.status} payment attempt; manual reconciliation required`,
        expireBooking: false,
      };
    }
    if (!input.booking) {
      return {
        action: "mark_pending_verification",
        reason: "Booking not found for payment; manual reconciliation required",
        expireBooking: false,
      };
    }
    if (input.booking.status === "pending_payment" && holdExpired) {
      return {
        action: "mark_pending_verification",
        reason: "Delayed payment received after hold expired; manual reconciliation required",
        expireBooking: true,
      };
    }
    if (input.booking.status !== "pending_payment") {
      return {
        action: "mark_pending_verification",
        reason: `Delayed payment received after booking became ${input.booking.status}; manual reconciliation required`,
        expireBooking: false,
      };
    }
    if (input.payment.status !== "initiated" && input.payment.status !== "pending_verification") {
      return {
        action: "mark_pending_verification",
        reason: `Payment attempt is ${input.payment.status}; manual reconciliation required`,
        expireBooking: false,
      };
    }
    return { action: "confirm" };
  }

  // payment.failed / payment.cancelled
  if (input.payment.status === "failed" || input.payment.status === "cancelled") {
    return { action: "noop", reason: "Payment attempt is already closed" };
  }

  return {
    action: "fail",
    paymentStatus: input.eventType === "payment.cancelled" ? "cancelled" : "failed",
    reason: input.eventType === "payment.cancelled" ? "Payment cancelled" : "Payment failed",
    expireBooking:
      Boolean(input.booking) &&
      input.booking!.status === "pending_payment" &&
      holdExpired,
  };
}

export function isTestSimulationAllowed(
  provider: string = process.env.PAYMENT_PROVIDER ?? "test",
  nodeEnv: string = process.env.NODE_ENV ?? "development",
): boolean {
  return provider === "test" && nodeEnv !== "production";
}

/** Formats currency amount for provider APIs (BDT major units with 2 decimals). */
export function formatProviderAmount(amount: number): string {
  return (Math.round(amount * 100) / 100).toFixed(2);
}

export function makeProviderOrderId(now: Date = new Date()): string {
  const date = now.toISOString().slice(0, 10).replace(/-/g, "");
  const random = crypto.randomBytes(5).toString("hex").toUpperCase();
  return `PAY-${date}-${random}`;
}

export function makeTestWebhookEventId(paymentId: string): string {
  return `test_${paymentId}_${crypto.randomBytes(6).toString("hex")}`;
}
