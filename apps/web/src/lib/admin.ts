import type {
  BadgeTone,
  BookingPassenger,
  BookingDetailData,
  PaginationMeta,
  PassengerBooking,
  PassengerProfile,
  PaymentRecord,
  RefundRecord,
} from "./passenger";
import { formatMoney } from "./passenger";

export type AdminCustomer = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

export type AdminBooking = PassengerBooking & {
  customer: AdminCustomer | null;
  cancelledBy?: string | null;
};

export type AdminBookingDetail = {
  booking: AdminBooking;
  passengers: BookingPassenger[];
  allocations: BookingDetailData["allocations"];
  seats: BookingDetailData["seats"];
  ticket: BookingDetailData["ticket"];
  refund: RefundRecord | null;
  customer: AdminCustomer | null;
};

export type AdminPaymentRecord = PaymentRecord & {
  customer: AdminCustomer | null;
};

export type AdminPassenger = PassengerProfile;

export type AdminPassengerBooking = {
  id: string;
  bookingRef: string;
  status: string;
  paymentStatus: string;
  refundStatus: string;
  journeyDate: string;
  totalAmountMinor: number;
  currency: string;
  createdAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
};

export type AdminPassengerDetail = {
  passenger: AdminPassenger;
  bookings: AdminPassengerBooking[];
};

export type AdminDashboardSummary = {
  totals: {
    bookings: number;
    passengers: number;
    activeTrains: number;
    activeSchedules: number;
    activeStations: number;
    activeRoutes: number;
  };
  revenue: {
    currency: string;
    grossCollectedMinor: number;
    refundedAmountMinor: number;
    netRevenueMinor: number;
    paidPaymentsCount: number;
    pendingVerificationPayments: number;
    failedPayments: number;
    pendingPayments: number;
    pendingRefundRequests: number;
  };
  recentBookings: AdminBooking[];
  pendingCancellations: AdminBooking[];
  system?: {
    totalUsers: number;
    totalAdmins: number;
    totalSuperAdmins: number;
    activeSessions: number;
    auditLogEntries: number;
  };
};

export type AdminUserListResponse = {
  data: AdminPassenger[];
  meta: PaginationMeta;
};

export type AuditLogEntry = {
  id: string;
  actorUserId: string | null;
  actorRole: "passenger" | "admin" | "super_admin" | "system";
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  metadata: unknown;
  requestId: string | null;
  createdAt: string | null;
};

export type SystemSetting = {
  key: string;
  label: string;
  description: string;
  defaultValue: number;
  min: number;
  max: number;
  value: number;
  updatedAt: string | null;
  updatedBy: string | null;
};

export const AUDIT_ACTIONS = [
  "ADMIN_ACCOUNT_CREATED",
  "ADMIN_ACCOUNT_UPDATED",
  "ADMIN_ACCOUNT_STATUS_CHANGED",
  "ADMIN_ROLE_CHANGED",
  "PASSENGER_ACCOUNT_UPDATED",
  "BOOKING_CANCELLED_BY_ADMIN",
  "REFUND_STATUS_UPDATED",
  "SYSTEM_SETTING_UPDATED",
] as const;

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  ADMIN_ACCOUNT_CREATED: "Admin account created",
  ADMIN_ACCOUNT_UPDATED: "Admin account updated",
  ADMIN_ACCOUNT_STATUS_CHANGED: "Admin status changed",
  ADMIN_ROLE_CHANGED: "Admin role changed",
  PASSENGER_ACCOUNT_UPDATED: "Passenger account updated",
  BOOKING_CANCELLED_BY_ADMIN: "Booking cancelled by admin",
  REFUND_STATUS_UPDATED: "Refund status updated",
  SYSTEM_SETTING_UPDATED: "System setting updated",
};

export const BOOKING_STATUS_OPTIONS = [
  { value: "", label: "All booking statuses" },
  { value: "pending_payment", label: "Pending payment" },
  { value: "confirmed", label: "Confirmed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "expired", label: "Expired" },
];

export const PAYMENT_STATUS_OPTIONS = [
  { value: "", label: "All payment statuses" },
  { value: "initiated", label: "Initiated" },
  { value: "pending_verification", label: "Pending verification" },
  { value: "paid", label: "Paid" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "refunded", label: "Refunded" },
];

export const USER_STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "locked", label: "Locked" },
];

export function formatMinorAmount(minor: number, currency = "BDT") {
  return formatMoney(minor, currency);
}

export function userStatusLabel(status: string) {
  if (status === "active") return "Active";
  if (status === "inactive") return "Inactive";
  if (status === "locked") return "Locked";
  return status;
}

export function userStatusTone(status: string): BadgeTone {
  if (status === "active") return "success";
  if (status === "locked") return "danger";
  return "neutral";
}

export function roleLabel(role: string) {
  if (role === "super_admin") return "Super admin";
  if (role === "admin") return "Admin";
  if (role === "passenger") return "Passenger";
  if (role === "system") return "System";
  return role;
}

export function roleTone(role: string): BadgeTone {
  if (role === "super_admin") return "warning";
  if (role === "admin") return "info";
  if (role === "system") return "neutral";
  return "neutral";
}

export function auditActionLabel(action: string) {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

export function entityTypeLabel(entityType: string) {
  switch (entityType) {
    case "user":
      return "User account";
    case "booking":
      return "Booking";
    case "refund":
      return "Refund";
    case "system_setting":
      return "System setting";
    default:
      return entityType;
  }
}

export function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function shortId(id?: string | null): string {
  if (!id) return "—";
  if (id.length <= 10) return id;
  return `${id.slice(0, 6)}…${id.slice(-4)}`;
}
