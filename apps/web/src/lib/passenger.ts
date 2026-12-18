export type BookingStatus = "pending_payment" | "confirmed" | "cancelled" | "expired";

export type RefundStatus =
  | "not_requested"
  | "requested"
  | "processing"
  | "refunded"
  | "failed"
  | "not_eligible";

export type PaymentRecordStatus =
  | "initiated"
  | "pending_verification"
  | "paid"
  | "failed"
  | "cancelled"
  | "refunded";

export type RefundRecordStatus = "requested" | "processing" | "refunded" | "failed";

export type RefundRecord = {
  _id: string;
  bookingId: string;
  paymentId: string | null;
  userId: string;
  amount: number;
  currency: string;
  status: RefundRecordStatus;
  reason: string | null;
  providerRefundId: string | null;
  note: string | null;
  processedAt: string | null;
  failureReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type CancellationInfo = {
  eligible: boolean;
  code: string;
  reason: string;
  refundPolicy: "not_applicable" | "refund_requested";
  refundEligible: boolean;
  hoursBeforeDeparture: number | null;
  windowHours: number;
};

export type JourneyInfo = {
  journeyDate: string;
  status: string;
  departureAt: string;
  arrivalAt: string;
  durationMinutes: number;
  overallDepartureAt: string;
  overallArrivalAt: string;
  train: { id: string; trainNumber: string; name: string } | null;
  route: { id: string; code: string; name: string } | null;
  from: { stationId: string; code: string; name: string; stopOrder: number; departureAt: string };
  to: { stationId: string; code: string; name: string; stopOrder: number; arrivalAt: string };
};

export type BookingSeat = {
  seatId: string;
  coachCode: string;
  seatNumber: string;
  classCode: string;
};

export type PassengerBooking = {
  _id: string;
  bookingRef: string;
  userId: string;
  occurrenceId: string;
  fromStationId: string;
  toStationId: string;
  fromStopOrder: number;
  toStopOrder: number;
  journeyDate: string;
  seatIds: string[];
  totalAmountMinor: number;
  currency: string;
  status: BookingStatus;
  paymentStatus: string;
  refundStatus: RefundStatus;
  holdExpiresAt: string;
  createdAt?: string;
  confirmedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  journey: JourneyInfo | null;
  seats: BookingSeat[];
  cancellation: CancellationInfo;
};

export type BookingPassenger = {
  _id?: string;
  fullName: string;
  phone?: string;
  age?: number;
  gender?: string;
  seatId?: string;
};

export type TicketSummary = {
  _id?: string;
  ticketRef: string;
  bookingId: string;
  status: string;
  issuedAt: string;
};

export type BookingDetailData = {
  booking: PassengerBooking;
  passengers: BookingPassenger[];
  allocations: Array<{
    seatId: string;
    status: string;
    holdExpiresAt: string;
    fromStopOrder: number;
    toStopOrder: number;
  }>;
  seats: Array<{ _id: string; coachCode: string; seatNumber: string; classCode: string }>;
  ticket: TicketSummary | null;
  refund?: RefundRecord | null;
};

export type TicketRecord = {
  _id: string;
  ticketRef: string;
  bookingId: string;
  userId: string;
  occurrenceId: string;
  status: "active" | "cancelled" | "used";
  issuedAt: string;
  createdAt?: string;
  updatedAt?: string;
  qrPayload: string | null;
  booking: PassengerBooking | null;
  journey: JourneyInfo | null;
  seats: BookingSeat[];
  passengers: BookingPassenger[];
};

export type PaymentBookingSummary = {
  id: string;
  bookingRef: string;
  status: BookingStatus;
  paymentStatus: string;
  refundStatus: RefundStatus;
  journeyDate: string;
};

export type PaymentRecord = {
  _id: string;
  bookingId: string;
  userId: string;
  provider: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  amount: number;
  currency: string;
  status: PaymentRecordStatus;
  checkoutUrl?: string | null;
  verifiedAt?: string;
  failureReason?: string;
  createdAt?: string;
  updatedAt?: string;
  transactionRef: string;
  booking: PaymentBookingSummary | null;
  refundStatus: RefundStatus;
  refund?: RefundRecord | null;
};

/** Serialized payment attempt returned by initiate/verify/simulate endpoints. */
export type PaymentAttempt = {
  _id: string;
  bookingId: string;
  userId: string;
  provider: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  amount: number;
  currency: string;
  status: PaymentRecordStatus;
  checkoutUrl?: string | null;
  verifiedAt?: string | null;
  failureReason?: string;
  createdAt?: string;
  updatedAt?: string;
  transactionRef: string;
};

export type PaymentInitiateResult = {
  payment: PaymentAttempt;
  checkoutUrl: string | null;
  idempotent: boolean;
};

export type PaymentVerifyResult = {
  verified: boolean;
  payment: PaymentAttempt;
  booking: PaymentBookingSummary | null;
};

export type PaymentSimulateOutcome = "success" | "failed" | "cancelled" | "amount_mismatch";

export type PaymentSimulateResult = {
  received: boolean;
  idempotent: boolean;
  outcome: string | null;
  payment: PaymentAttempt | null;
  bookingStatus: string | null;
  ticketId: string | null;
};

export type AdminRefundRecord = RefundRecord & {
  booking: {
    id: string;
    bookingRef: string;
    status: BookingStatus;
    paymentStatus: string;
    refundStatus: RefundStatus;
    journeyDate: string;
    userId: string;
  } | null;
  payment: {
    id: string;
    provider: string;
    transactionRef: string;
    amount: number;
    currency: string;
    status: PaymentRecordStatus;
  } | null;
};

export type OverviewStats = {
  totalBookings: number;
  pendingPayment: number;
  confirmed: number;
  cancelled: number;
  expired: number;
  upcomingJourneys: number;
  confirmedFareMinor: number;
  currency: string;
};

export type PassengerOverview = {
  stats: OverviewStats;
  upcomingJourneys: PassengerBooking[];
  recentBookings: PassengerBooking[];
};

export type PaginationMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type PassengerProfile = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: "passenger" | "admin" | "super_admin";
  status: "active" | "inactive" | "locked";
  lastLoginAt?: string;
  createdAt?: string;
  updatedAt?: string;
};

export function formatMoney(amount: number, currency = "BDT") {
  const value = Number.isFinite(amount) ? amount : 0;
  return `${currency} ${value.toLocaleString()}`;
}

export function formatJourneyDate(value?: string | null) {
  if (!value) return "—";
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function formatDateTime(value?: string | Date | null) {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTime(value?: string | Date | null) {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function formatDuration(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "—";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

export function bookingStatusLabel(status: string) {
  switch (status) {
    case "pending_payment":
      return "Pending payment";
    case "confirmed":
      return "Confirmed";
    case "cancelled":
      return "Cancelled";
    case "expired":
      return "Expired";
    default:
      return status;
  }
}

export function paymentStatusLabel(status: string) {
  switch (status) {
    case "pending_verification":
      return "Pending verification";
    case "initiated":
      return "Initiated";
    case "paid":
      return "Paid";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "refunded":
      return "Refunded";
    default:
      return status;
  }
}

export function refundStatusLabel(status: string) {
  switch (status) {
    case "not_requested":
      return "Not requested";
    case "requested":
      return "Refund requested";
    case "processing":
      return "Refund processing";
    case "refunded":
      return "Refunded";
    case "failed":
      return "Refund failed";
    case "not_eligible":
      return "Not eligible";
    default:
      return status;
  }
}

export function ticketStatusLabel(status: string) {
  switch (status) {
    case "active":
      return "Active";
    case "cancelled":
      return "Cancelled";
    case "used":
      return "Used";
    default:
      return status;
  }
}

export type BadgeTone = "success" | "warning" | "danger" | "neutral" | "info";

export function bookingStatusTone(status: string): BadgeTone {
  if (status === "confirmed") return "success";
  if (status === "pending_payment") return "warning";
  if (status === "cancelled") return "danger";
  return "neutral";
}

export function paymentStatusTone(status: string): BadgeTone {
  if (status === "paid") return "success";
  if (status === "initiated" || status === "pending_verification") return "warning";
  if (status === "failed" || status === "cancelled") return "danger";
  if (status === "refunded") return "info";
  return "neutral";
}

export function refundStatusTone(status: string): BadgeTone {
  if (status === "refunded" || status === "not_requested") return "neutral";
  if (status === "requested" || status === "processing") return "warning";
  if (status === "failed") return "danger";
  return "neutral";
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function paymentRefundSummary(refund: RefundRecord | null | undefined): string | null {
  if (!refund) return null;
  const parts = [
    `${formatMoney(refund.amount, refund.currency)}`,
    refundStatusLabel(refund.status).toLowerCase(),
  ];
  if (refund.providerRefundId) parts.push(`ref ${refund.providerRefundId}`);
  if (refund.processedAt) parts.push(`processed ${formatDateTime(refund.processedAt)}`);
  return parts.join(" · ");
}
