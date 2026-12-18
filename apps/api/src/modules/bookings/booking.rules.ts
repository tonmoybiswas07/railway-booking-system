import crypto from "crypto";

export const CANCELLATION_WINDOW_HOURS = 2;
export const CANCELLATION_WINDOW_MS = CANCELLATION_WINDOW_HOURS * 60 * 60 * 1000;
export const CURRENCY = "BDT";

export function fareForSeat(classCode: string, stopDistance: number) {
  const normalized = classCode.toUpperCase();
  const multiplier = normalized.includes("AC")
    ? 2.0
    : normalized.includes("SNIGDHA")
      ? 1.8
      : normalized.includes("S_CHAIR") || normalized.includes("CHAIR")
        ? 1.2
        : 1.0;
  const amount = Math.max(100, Math.round(stopDistance * 50 * multiplier));
  return amount;
}

export function makeBookingRef(now: Date = new Date()) {
  const d = now.toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `RL-${d}-${rand}`;
}

export function isTransientTxError(e: unknown) {
  const err = e as { codeName?: string; errorLabels?: string[]; message?: string };
  const labels = err.errorLabels ?? [];
  return (
    labels.includes("TransientTransactionError") ||
    labels.includes("UnknownTransactionCommitResult") ||
    err.codeName === "WriteConflict"
  );
}

/** Segment overlap rule: requested < existingTo && requestedTo > existingFrom */
export function segmentsOverlap(aFrom: number, aTo: number, bFrom: number, bTo: number) {
  return aFrom < bTo && aTo > bFrom;
}

export type CancellationStatusCode =
  | "ELIGIBLE"
  | "ALREADY_CANCELLED"
  | "ALREADY_EXPIRED"
  | "HOLD_EXPIRED"
  | "DEPARTURE_PASSED"
  | "WITHIN_CUTOFF"
  | "UNSUPPORTED_STATUS";

export type CancellationEvaluation = {
  eligible: boolean;
  code: CancellationStatusCode;
  reason: string;
  refundPolicy: "not_applicable" | "refund_requested";
  refundEligible: boolean;
  hoursBeforeDeparture: number | null;
  windowHours: number;
};

export type CancellationInput = {
  status: "pending_payment" | "confirmed" | "cancelled" | "expired";
  paymentStatus: "unpaid" | "pending" | "paid" | "failed" | "refunded";
  holdExpiresAt?: Date | string | null;
  departureAt?: Date | string | null;
  now?: Date;
  windowHours?: number;
};

/**
 * Approved MVP cancellation policy (PRD 4.4):
 * - pending_payment: owner may cancel while the hold is still active.
 * - confirmed: owner may cancel only more than 2 hours before departure.
 * - eligible paid cancellation requests a refund (tracked via refundStatus).
 */
export function evaluateCancellation(input: CancellationInput): CancellationEvaluation {
  const now = input.now ?? new Date();
  const windowHours = input.windowHours ?? CANCELLATION_WINDOW_HOURS;
  const base = {
    windowHours,
    hoursBeforeDeparture: null as number | null,
    refundEligible: false,
    refundPolicy: "not_applicable" as "not_applicable" | "refund_requested",
  };

  if (input.status === "cancelled") {
    return {
      ...base,
      eligible: false,
      code: "ALREADY_CANCELLED",
      reason: "Booking is already cancelled.",
    };
  }
  if (input.status === "expired") {
    return {
      ...base,
      eligible: false,
      code: "ALREADY_EXPIRED",
      reason: "Booking hold has expired.",
    };
  }

  if (input.status === "pending_payment") {
    const holdExpiresAt = input.holdExpiresAt ? new Date(input.holdExpiresAt) : null;
    if (holdExpiresAt && holdExpiresAt.getTime() <= now.getTime()) {
      return {
        ...base,
        eligible: false,
        code: "HOLD_EXPIRED",
        reason: "Booking hold has expired and can no longer be cancelled.",
      };
    }
    return {
      ...base,
      eligible: true,
      code: "ELIGIBLE",
      reason: "Unpaid booking can be cancelled while the seat hold is active.",
    };
  }

  if (input.status === "confirmed") {
    const departureAt = input.departureAt ? new Date(input.departureAt) : null;
    if (!departureAt || Number.isNaN(departureAt.getTime())) {
      return {
        ...base,
        eligible: false,
        code: "UNSUPPORTED_STATUS",
        reason: "Journey departure time is unavailable; contact support for cancellation.",
      };
    }
    const msBefore = departureAt.getTime() - now.getTime();
    const hoursBefore = Math.round((msBefore / (60 * 60 * 1000)) * 100) / 100;

    if (msBefore <= 0) {
      return {
        ...base,
        eligible: false,
        code: "DEPARTURE_PASSED",
        hoursBeforeDeparture: hoursBefore,
        reason: "Journey has already departed.",
      };
    }
    if (msBefore <= windowHours * 60 * 60 * 1000) {
      return {
        ...base,
        eligible: false,
        code: "WITHIN_CUTOFF",
        hoursBeforeDeparture: hoursBefore,
        reason: `Confirmed bookings can only be cancelled more than ${windowHours} hours before departure.`,
      };
    }

    const paid = input.paymentStatus === "paid";
    return {
      ...base,
      eligible: true,
      code: "ELIGIBLE",
      hoursBeforeDeparture: hoursBefore,
      refundEligible: paid,
      refundPolicy: paid ? "refund_requested" : "not_applicable",
      reason: paid
        ? "Eligible for cancellation. A refund request will be created and processed per policy."
        : `Eligible for cancellation more than ${CANCELLATION_WINDOW_HOURS} hours before departure.`,
    };
  }

  return {
    ...base,
    eligible: false,
    code: "UNSUPPORTED_STATUS",
    reason: "Booking status does not allow cancellation.",
  };
}

/**
 * Operational cancellation used by admin/super_admin booking management:
 * staff may cancel pending or confirmed bookings for operational reasons
 * (including inside the passenger cutoff). The action is audited by callers.
 */
export function evaluateOperationalCancellation(
  input: CancellationInput,
): CancellationEvaluation {
  if (
    input.status === "cancelled" ||
    input.status === "expired" ||
    input.status === "pending_payment"
  ) {
    return evaluateCancellation(input);
  }

  if (input.status !== "confirmed") {
    return evaluateCancellation(input);
  }

  const now = input.now ?? new Date();
  const windowHours = input.windowHours ?? CANCELLATION_WINDOW_HOURS;
  const departureAt = input.departureAt ? new Date(input.departureAt) : null;
  const hoursBeforeDeparture =
    departureAt && !Number.isNaN(departureAt.getTime())
      ? Math.round(((departureAt.getTime() - now.getTime()) / (60 * 60 * 1000)) * 100) / 100
      : null;
  const paid = input.paymentStatus === "paid";

  return {
    eligible: true,
    code: "ELIGIBLE",
    reason: paid
      ? "Eligible for operational cancellation. A refund request will be created."
      : "Eligible for operational cancellation.",
    refundPolicy: paid ? "refund_requested" : "not_applicable",
    refundEligible: paid,
    hoursBeforeDeparture,
    windowHours,
  };
}

export function refundStatusAfterCancel(input: {
  status: "pending_payment" | "confirmed";
  paymentStatus: CancellationInput["paymentStatus"];
}): "requested" | "not_eligible" {
  if (input.status === "confirmed" && input.paymentStatus === "paid") return "requested";
  return "not_eligible";
}
