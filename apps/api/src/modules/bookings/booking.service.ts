import mongoose from "mongoose";
import { AppError } from "../../lib/errors";
import { canAccessOwnedResource, type Actor } from "../../lib/access";
import { BookingModel } from "../../models/booking.model";
import { PassengerModel } from "../../models/passenger.model";
import { PaymentModel } from "../../models/payment.model";
import { RefundModel } from "../../models/refund.model";
import { SeatAllocationModel } from "../../models/seat-allocation.model";
import { ServiceOccurrenceModel } from "../../models/service-occurrence.model";
import { TicketModel } from "../../models/ticket.model";
import { enrichBookings, type BookingLike, type EnrichedBooking } from "./booking.enrich";
import { issueTicketForBooking } from "../tickets/ticket.service";
import { serializeRefund, type RefundLike } from "../refunds/refund.service";
import {
  evaluateCancellation,
  evaluateOperationalCancellation,
  isTransientTxError,
  refundStatusAfterCancel,
  type CancellationEvaluation,
} from "./booking.rules";
import { writeAuditLog } from "../audit/audit.service";
import { getSettingValue } from "../settings/setting.service";

export type OccurrenceLean = {
  _id: mongoose.Types.ObjectId;
  scheduleId: mongoose.Types.ObjectId;
  trainId: mongoose.Types.ObjectId;
  routeId: mongoose.Types.ObjectId;
  journeyDate: string;
  status: string;
  departureAt: Date;
  arrivalAt: Date;
};

type BookingDoc = {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  occurrenceId: mongoose.Types.ObjectId;
  status: string;
  paymentStatus: "unpaid" | "pending" | "paid" | "failed" | "refunded";
  refundStatus?: string;
  holdExpiresAt: Date | string;
  toObject: () => Record<string, unknown>;
  save: (options?: unknown) => Promise<unknown>;
  [key: string]: unknown;
};

export async function expireBookingIfNeeded(booking: BookingLike): Promise<BookingLike> {
  if (booking.status !== "pending_payment") return booking;
  if (new Date(booking.holdExpiresAt).getTime() > Date.now()) return booking;
  const now = new Date();
  await SeatAllocationModel.updateMany(
    { bookingId: booking._id, status: "held", holdExpiresAt: { $lte: now } },
    { $set: { status: "expired", releasedAt: now } },
  );
  const updated = await BookingModel.findOneAndUpdate(
    { _id: booking._id, status: "pending_payment" },
    { $set: { status: "expired", paymentStatus: "unpaid" } },
    { new: true },
  ).lean();
  return (updated ?? { ...booking, status: "expired", paymentStatus: "unpaid" }) as BookingLike;
}

export async function expirePendingBookingsForUser(userId: string): Promise<void> {
  const now = new Date();
  const pending = await BookingModel.find({
    userId,
    status: "pending_payment",
    holdExpiresAt: { $lte: now },
  })
    .select("_id")
    .lean<Array<{ _id: mongoose.Types.ObjectId }>>();
  if (pending.length === 0) return;
  const ids = pending.map((b) => b._id);
  await SeatAllocationModel.updateMany(
    { bookingId: { $in: ids }, status: "held" },
    { $set: { status: "expired", releasedAt: now } },
  );
  await BookingModel.updateMany(
    { _id: { $in: ids }, status: "pending_payment" },
    { $set: { status: "expired", paymentStatus: "unpaid" } },
  );
}

type TicketSummary = {
  _id: mongoose.Types.ObjectId;
  ticketRef: string;
  bookingId: mongoose.Types.ObjectId;
  status: string;
  issuedAt: Date;
};

export type BookingDetail = {
  booking: EnrichedBooking;
  passengers: unknown[];
  allocations: unknown[];
  seats: Array<{ _id: string; coachCode: string; seatNumber: string; classCode: string }>;
  ticket: TicketSummary | null;
  refund: ReturnType<typeof serializeRefund>;
};

export async function getBookingDetailForActor(
  bookingId: string,
  actor: Actor,
  options: { allowAdmin: boolean },
): Promise<BookingDetail> {
  if (!mongoose.isValidObjectId(bookingId)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid booking id" });
  }
  const found = await BookingModel.findById(bookingId).lean<BookingLike>();
  if (!found) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Booking not found" });
  }
  if (!canAccessOwnedResource(actor, found, { allowAdmin: options.allowAdmin })) {
    throw new AppError({
      statusCode: 403,
      code: "FORBIDDEN",
      message: "You do not have access to this booking",
    });
  }

  const booking = await expireBookingIfNeeded(found);
  const [enrichedBooking] = await enrichBookings([booking]);

  let ticket: TicketSummary | null = await TicketModel.findOne({ bookingId: found._id })
    .select("ticketRef bookingId status issuedAt")
    .lean<TicketSummary>();
  if (!ticket && enrichedBooking.status === "confirmed") {
    const issued = await issueTicketForBooking(enrichedBooking);
    if (issued) {
      ticket = {
        _id: issued._id,
        ticketRef: issued.ticketRef,
        bookingId: issued.bookingId,
        status: issued.status,
        issuedAt: issued.issuedAt,
      };
    }
  }

  const [passengers, allocations, refund] = await Promise.all([
    PassengerModel.find({ bookingId: found._id }).lean(),
    SeatAllocationModel.find({ bookingId: found._id })
      .select("seatId status holdExpiresAt fromStopOrder toStopOrder")
      .lean(),
    RefundModel.findOne({ bookingId: found._id }).lean<RefundLike>(),
  ]);

  return {
    booking: enrichedBooking,
    passengers,
    allocations,
    seats: enrichedBooking.seats.map((s) => ({
      _id: s.seatId,
      coachCode: s.coachCode,
      seatNumber: s.seatNumber,
      classCode: s.classCode,
    })),
    ticket,
    refund: serializeRefund(refund),
  };
}

export type CancelBookingResult = {
  booking: BookingLike & {
    cancellation: CancellationEvaluation;
    refund: ReturnType<typeof serializeRefund>;
  };
  refund: ReturnType<typeof serializeRefund>;
};

export async function cancelBookingByActor(input: {
  bookingId: string;
  actor: Actor;
  mode: "owner" | "admin";
  reason?: string;
  requestId?: string;
}): Promise<CancelBookingResult> {
  if (!mongoose.isValidObjectId(input.bookingId)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid booking id" });
  }
  if (input.mode === "admin" && input.actor.role !== "admin" && input.actor.role !== "super_admin") {
    throw new AppError({
      statusCode: 403,
      code: "FORBIDDEN",
      message: "Only admins can perform operational cancellation",
    });
  }
  const windowHours = await getSettingValue<number>("cancellation.windowHours");

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const session = await mongoose.startSession();
    let expiredHoldReason: string | null = null;
    try {
      let result: CancelBookingResult | null = null;
      await session.withTransaction(async () => {
        const booking = await BookingModel.findById(input.bookingId).session(session);
        if (!booking) {
          throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Booking not found" });
        }
        if (input.mode === "owner") {
          if (!canAccessOwnedResource(input.actor, booking, { allowAdmin: false })) {
            throw new AppError({
              statusCode: 403,
              code: "FORBIDDEN",
              message: "You do not have access to this booking",
            });
          }
        }

        const occurrence = await ServiceOccurrenceModel.findById(booking.occurrenceId)
          .session(session)
          .lean<OccurrenceLean>();
        if (!occurrence) {
          throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Occurrence not found" });
        }

        const now = new Date();
        const evaluationInput = {
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          holdExpiresAt: booking.holdExpiresAt,
          departureAt: occurrence.departureAt,
          now,
          windowHours,
        };
        const evaluation =
          input.mode === "owner"
            ? evaluateCancellation(evaluationInput)
            : evaluateOperationalCancellation(evaluationInput);

        if (!evaluation.eligible) {
          if (evaluation.code === "HOLD_EXPIRED") {
            booking.status = "expired";
            booking.paymentStatus = "unpaid";
            await booking.save({ session });
            await SeatAllocationModel.updateMany(
              { bookingId: booking._id, status: "held" },
              { $set: { status: "expired", releasedAt: now } },
              { session },
            );
            expiredHoldReason = evaluation.reason;
            return;
          }
          throw new AppError({
            statusCode: 422,
            code: "BUSINESS_RULE_VIOLATION",
            message: evaluation.reason,
          });
        }

        const beforeSnapshot = {
          status: booking.status,
          paymentStatus: booking.paymentStatus,
          refundStatus: booking.refundStatus ?? "not_requested",
        };
        const nextRefundStatus = refundStatusAfterCancel({
          status: booking.status as "pending_payment" | "confirmed",
          paymentStatus: booking.paymentStatus,
        });

        await PaymentModel.updateMany(
          { bookingId: booking._id, status: "initiated" },
          { $set: { status: "cancelled", failureReason: "Booking cancelled" } },
          { session },
        );

        let refundRecord: RefundLike | null = null;
        if (nextRefundStatus === "requested") {
          const existingRefund = await RefundModel.findOne({ bookingId: booking._id })
            .session(session)
            .lean<RefundLike>();
          if (existingRefund) {
            throw new AppError({
              statusCode: 409,
              code: "CONFLICT",
              message: "A refund record already exists for this booking",
            });
          }
          const paidPayment = await PaymentModel.findOne({
            bookingId: booking._id,
            status: "paid",
          })
            .sort({ verifiedAt: -1 })
            .session(session)
            .lean<{ _id: mongoose.Types.ObjectId; amount: number; currency: string }>();
          const [created] = await RefundModel.create(
            [
              {
                bookingId: booking._id,
                paymentId: paidPayment?._id ?? null,
                userId: booking.userId,
                amount: paidPayment?.amount ?? booking.totalAmountMinor ?? 0,
                currency: paidPayment?.currency ?? booking.currency ?? "BDT",
                status: "requested",
                reason: input.reason ?? "Booking cancelled before departure",
              },
            ],
            { session },
          );
          refundRecord = created as unknown as RefundLike;
        }

        booking.status = "cancelled";
        booking.cancelledAt = now;
        booking.cancelledBy = new mongoose.Types.ObjectId(input.actor.id);
        booking.cancelReason = input.reason;
        booking.refundStatus = nextRefundStatus;
        await booking.save({ session });

        await SeatAllocationModel.updateMany(
          { bookingId: booking._id, status: { $in: ["held", "confirmed"] } },
          { $set: { status: "released", releasedAt: now } },
          { session },
        );
        await TicketModel.updateMany(
          { bookingId: booking._id, status: "active" },
          { $set: { status: "cancelled" } },
          { session },
        );

        const serializedRefund = serializeRefund(refundRecord);
        if (input.mode === "admin") {
          await writeAuditLog(
            {
              actor: { id: input.actor.id, role: input.actor.role },
              action: "BOOKING_CANCELLED_BY_ADMIN",
              entityType: "booking",
              entityId: booking._id,
              before: beforeSnapshot,
              after: {
                status: booking.status,
                paymentStatus: booking.paymentStatus,
                refundStatus: booking.refundStatus ?? "not_requested",
              },
              metadata: {
                reason: input.reason ?? null,
                refundId: refundRecord ? String((refundRecord as { _id: unknown })._id) : null,
              },
              requestId: input.requestId,
            },
            session,
          );
        }

        const bookingObject = booking.toObject() as unknown as BookingLike;
        result = {
          booking: {
            ...bookingObject,
            status: "cancelled",
            paymentStatus: booking.paymentStatus,
            refundStatus: nextRefundStatus,
            cancellation: evaluation,
            refund: serializedRefund,
          } as CancelBookingResult["booking"],
          refund: serializedRefund,
        };
      });

      if (expiredHoldReason) {
        throw new AppError({
          statusCode: 422,
          code: "BUSINESS_RULE_VIOLATION",
          message: expiredHoldReason,
        });
      }
      if (!result) throw new Error("Booking cancellation did not complete");
      return result;
    } catch (error) {
      lastError = error;
      if (isTransientTxError(error) && attempt < 2) continue;
      throw error;
    } finally {
      await session.endSession();
    }
  }
  throw lastError;
}
