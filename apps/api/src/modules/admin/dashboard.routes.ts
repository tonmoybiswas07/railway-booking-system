import mongoose from "mongoose";
import { Router } from "express";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { AuditLogModel } from "../../models/audit-log.model";
import { BookingModel } from "../../models/booking.model";
import { PaymentModel } from "../../models/payment.model";
import { RefundModel } from "../../models/refund.model";
import { RouteModel } from "../../models/route.model";
import { ScheduleModel } from "../../models/schedule.model";
import { SessionModel } from "../../models/session.model";
import { StationModel } from "../../models/station.model";
import { TrainModel } from "../../models/train.model";
import { UserModel } from "../../models/user.model";
import { enrichBookings, type BookingLike } from "../bookings/booking.enrich";

export const adminDashboardRouter = Router();
adminDashboardRouter.use(requireAuth, requireRole("admin", "super_admin"));

type CustomerSummary = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

type UserLean = {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  phone?: string | null;
};

type PaymentAmountLean = { amount: number };
type RevenuePaymentLean = { amount: number; status: string };

async function loadCustomerMap(userIds: mongoose.Types.ObjectId[]) {
  const map = new Map<string, CustomerSummary>();
  const unique = [...new Map(userIds.map((id) => [id.toString(), id])).values()];
  if (unique.length === 0) return map;
  const users = await UserModel.find({ _id: { $in: unique } })
    .select("name email phone")
    .lean<UserLean[]>();
  for (const user of users) {
    map.set(user._id.toString(), {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone ?? null,
    });
  }
  return map;
}

adminDashboardRouter.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const now = new Date();

    const [
      totalBookings,
      totalPassengers,
      activeTrains,
      activeSchedules,
      activeStations,
      activeRoutes,
      recentRaw,
      pendingCancellationRaw,
      revenuePayments,
      refundedRefunds,
      paidPaymentsCount,
      pendingVerificationPayments,
      failedPayments,
      pendingPayments,
      pendingRefundRequests,
    ] = await Promise.all([
      BookingModel.countDocuments({}),
      UserModel.countDocuments({ role: "passenger" }),
      TrainModel.countDocuments({ isActive: true }),
      ScheduleModel.countDocuments({ status: "active" }),
      StationModel.countDocuments({ isActive: true }),
      RouteModel.countDocuments({ isActive: true }),
      BookingModel.find({})
        .sort({ createdAt: -1 })
        .limit(5)
        .lean<BookingLike[]>(),
      BookingModel.find({
        status: "cancelled",
        refundStatus: { $in: ["requested", "processing"] },
      })
        .sort({ cancelledAt: -1 })
        .limit(5)
        .lean<BookingLike[]>(),
      PaymentModel.find({ status: { $in: ["paid", "refunded"] } })
        .select("amount status")
        .lean<RevenuePaymentLean[]>(),
      RefundModel.find({ status: "refunded" })
        .select("amount")
        .lean<PaymentAmountLean[]>(),
      PaymentModel.countDocuments({ status: "paid" }),
      PaymentModel.countDocuments({ status: "pending_verification" }),
      PaymentModel.countDocuments({ status: "failed" }),
      PaymentModel.countDocuments({ status: "initiated" }),
      RefundModel.countDocuments({ status: { $in: ["requested", "processing"] } }),
    ]);

    const [recentBookings, pendingBookings] = await Promise.all([
      enrichBookings(recentRaw),
      enrichBookings(pendingCancellationRaw),
    ]);

    const customerMap = await loadCustomerMap([
      ...recentBookings.map((booking) => booking.userId),
      ...pendingBookings.map((booking) => booking.userId),
    ]);

    const grossCollectedMinor = revenuePayments.reduce(
      (sum, payment) => sum + (payment.amount ?? 0),
      0,
    );
    const refundedAmountMinor = refundedRefunds.reduce(
      (sum, refund) => sum + (refund.amount ?? 0),
      0,
    );
    const netRevenueMinor = grossCollectedMinor - refundedAmountMinor;

    const data: Record<string, unknown> = {
      totals: {
        bookings: totalBookings,
        passengers: totalPassengers,
        activeTrains,
        activeSchedules,
        activeStations,
        activeRoutes,
      },
      revenue: {
        currency: "BDT",
        grossCollectedMinor,
        refundedAmountMinor,
        netRevenueMinor,
        paidPaymentsCount,
        pendingVerificationPayments,
        failedPayments,
        pendingPayments,
        pendingRefundRequests,
      },
      recentBookings: recentBookings.map((booking) => ({
        ...booking,
        customer: customerMap.get(booking.userId.toString()) ?? null,
      })),
      pendingCancellations: pendingBookings.map((booking) => ({
        ...booking,
        customer: customerMap.get(booking.userId.toString()) ?? null,
      })),
    };

    if (req.authUser!.role === "super_admin") {
      const [
        totalUsers,
        totalAdmins,
        totalSuperAdmins,
        activeSessions,
        auditLogEntries,
      ] = await Promise.all([
        UserModel.countDocuments({}),
        UserModel.countDocuments({ role: "admin" }),
        UserModel.countDocuments({ role: "super_admin" }),
        SessionModel.countDocuments({
          revokedAt: { $exists: false },
          expiresAt: { $gt: now },
        }),
        AuditLogModel.countDocuments({}),
      ]);
      data.system = {
        totalUsers,
        totalAdmins,
        totalSuperAdmins,
        activeSessions,
        auditLogEntries,
      };
    }

    res.status(200).json({ data });
  }),
);
