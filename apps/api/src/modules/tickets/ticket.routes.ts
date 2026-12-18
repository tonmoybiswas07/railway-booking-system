import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { canAccessOwnedResource } from "../../lib/access";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { BookingModel } from "../../models/booking.model";
import { PassengerModel } from "../../models/passenger.model";
import { TicketModel } from "../../models/ticket.model";
import { enrichBookings, type BookingLike } from "../bookings/booking.enrich";
import { myTicketsQuerySchema, verifyTicketSchema } from "./ticket.schema";
import {
  parseQrPayload,
  qrPayloadForTicket,
  syncUserTickets,
  verifyQrPayloadForTicket,
  verifyTicketQrHash,
} from "./ticket.service";

export const ticketsRouter = Router();
ticketsRouter.use(requireAuth);

type LeanTicket = {
  _id: mongoose.Types.ObjectId;
  ticketRef: string;
  bookingId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  occurrenceId: mongoose.Types.ObjectId;
  qrTokenHash: string;
  status: "active" | "cancelled" | "used";
  issuedAt: Date;
  createdAt?: Date;
  updatedAt?: Date;
};

function stripTicket(ticket: LeanTicket) {
  return {
    _id: ticket._id,
    ticketRef: ticket.ticketRef,
    bookingId: ticket.bookingId,
    userId: ticket.userId,
    occurrenceId: ticket.occurrenceId,
    status: ticket.status,
    issuedAt: ticket.issuedAt,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
  };
}

async function serializeTickets(tickets: LeanTicket[], includePayload: boolean) {
  if (tickets.length === 0) return [];

  const bookingIds = tickets.map((t) => t.bookingId);
  const [bookings, passengers] = await Promise.all([
    BookingModel.find({ _id: { $in: bookingIds } }).lean<BookingLike[]>(),
    PassengerModel.find({ bookingId: { $in: bookingIds } }).lean<
      Array<{ bookingId: mongoose.Types.ObjectId | string; [key: string]: unknown }>
    >(),
  ]);

  const enriched = await enrichBookings(bookings);
  const bookingMap = new Map(enriched.map((b) => [b._id.toString(), b]));
  const passengersByBooking = new Map<string, unknown[]>();
  for (const passenger of passengers) {
    const key = passenger.bookingId.toString();
    const list = passengersByBooking.get(key) ?? [];
    list.push(passenger);
    passengersByBooking.set(key, list);
  }

  return tickets.map((ticket) => {
    const booking = bookingMap.get(ticket.bookingId.toString());
    const ticketStatus =
      ticket.status === "active" && booking && booking.status !== "confirmed"
        ? "cancelled"
        : ticket.status;
    const qrPayload =
      includePayload && ticketStatus === "active" && booking?.status === "confirmed"
        ? qrPayloadForTicket(ticket.ticketRef, ticket.bookingId.toString())
        : null;
    return {
      ...stripTicket(ticket),
      status: ticketStatus,
      qrPayload,
      booking: booking ?? null,
      journey: booking?.journey ?? null,
      seats: booking?.seats ?? [],
      passengers: passengersByBooking.get(ticket.bookingId.toString()) ?? [],
    };
  });
}

ticketsRouter.get(
  "/me",
  validateQuery(myTicketsQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit } = req.query as unknown as { page: number; limit: number };
    const userId = req.authUser!.id;

    await syncUserTickets(userId);

    const filter = { userId: new mongoose.Types.ObjectId(userId), status: "active" as const };
    const [total, tickets] = await Promise.all([
      TicketModel.countDocuments(filter),
      TicketModel.find(filter)
        .sort({ issuedAt: -1 })
        .skip(paginationSkip(page, limit))
        .limit(limit)
        .lean<LeanTicket[]>(),
    ]);

    const bookingIds = tickets.map((t) => t.bookingId);
    const confirmedBookings = await BookingModel.find({
      _id: { $in: bookingIds },
      status: "confirmed",
    })
      .select("_id")
      .lean<Array<{ _id: mongoose.Types.ObjectId }>>();
    const confirmedIds = new Set(confirmedBookings.map((b) => b._id.toString()));
    const activeTickets = tickets.filter((t) => confirmedIds.has(t.bookingId.toString()));

    const data = await serializeTickets(activeTickets, true);
    res.status(200).json({ data, meta: paginationMeta(total, page, limit) });
  }),
);

ticketsRouter.post(
  "/verify",
  requireRole("admin", "super_admin"),
  validateBody(verifyTicketSchema),
  asyncHandler(async (req, res) => {
    const { qrPayload, ticketRef } = req.body as { qrPayload?: string; ticketRef?: string };

    let ref = ticketRef;
    if (qrPayload) {
      const parsed = parseQrPayload(qrPayload);
      if (!parsed) {
        res.status(200).json({
          data: {
            valid: false,
            code: "INVALID_QR_FORMAT",
            message: "QR code is not a valid RailLedger ticket",
          },
        });
        return;
      }
      ref = parsed.ticketRef;
    }
    if (!ref) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "qrPayload or ticketRef is required",
      });
    }

    const ticket = await TicketModel.findOne({ ticketRef: ref }).lean<LeanTicket>();
    if (!ticket) {
      res.status(200).json({
        data: { valid: false, code: "TICKET_NOT_FOUND", message: "Ticket not found" },
      });
      return;
    }

    if (qrPayload) {
      const signatureValid = verifyQrPayloadForTicket(
        qrPayload,
        ticket.ticketRef,
        ticket.bookingId.toString(),
      );
      const hashValid = verifyTicketQrHash(qrPayload, ticket.qrTokenHash);
      if (!signatureValid || !hashValid) {
        res.status(200).json({
          data: {
            valid: false,
            code: "INVALID_SIGNATURE",
            message: "Ticket QR code failed verification",
          },
        });
        return;
      }
    }

    const booking = await BookingModel.findById(ticket.bookingId).lean<BookingLike>();
    if (!booking) {
      res.status(200).json({
        data: {
          valid: false,
          code: "BOOKING_NOT_FOUND",
          message: "Booking for this ticket was not found",
        },
      });
      return;
    }

    let effectiveStatus = ticket.status;
    if (ticket.status === "active" && booking.status !== "confirmed") {
      effectiveStatus = "cancelled";
      await TicketModel.updateOne(
        { _id: ticket._id, status: "active" },
        { $set: { status: "cancelled" } },
      );
    }

    if (effectiveStatus !== "active" || booking.status !== "confirmed") {
      res.status(200).json({
        data: {
          valid: false,
          code: "TICKET_NOT_ACTIVE",
          message: `Ticket is ${effectiveStatus} and booking is ${booking.status}`,
          ticket: {
            ticketRef: ticket.ticketRef,
            status: effectiveStatus,
            bookingStatus: booking.status,
          },
        },
      });
      return;
    }

    const [serialized] = await serializeTickets(
      [{ ...ticket, status: effectiveStatus }],
      false,
    );
    res.status(200).json({
      data: {
        valid: true,
        code: "VALID",
        verificationMethod: qrPayload ? "qr" : "reference",
        verifiedAt: new Date().toISOString(),
        ticket: {
          ticketRef: ticket.ticketRef,
          status: effectiveStatus,
          issuedAt: ticket.issuedAt,
          booking: {
            id: booking._id.toString(),
            bookingRef: booking.bookingRef,
            status: booking.status,
            journeyDate: booking.journeyDate,
          },
          journey: serialized?.journey ?? null,
          seats: serialized?.seats ?? [],
          passengers: serialized?.passengers ?? [],
        },
      },
    });
  }),
);

ticketsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid ticket id" });
    }

    const ticket = await TicketModel.findById(req.params.id).lean<LeanTicket>();
    if (!ticket) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Ticket not found" });
    }

    // Ticket endpoints are owner-only; admins use privileged verification flows.
    if (!canAccessOwnedResource(req.authUser!, ticket, { allowAdmin: false })) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have access to this ticket",
      });
    }

    const booking = await BookingModel.findById(ticket.bookingId).lean<BookingLike>();
    if (!booking) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Booking not found" });
    }

    let effectiveStatus = ticket.status;
    if (ticket.status === "active" && booking.status !== "confirmed") {
      effectiveStatus = "cancelled";
      await TicketModel.updateOne(
        { _id: ticket._id, status: "active" },
        { $set: { status: "cancelled" } },
      );
    }

    const [serialized] = await serializeTickets([{ ...ticket, status: effectiveStatus }], true);
    res.status(200).json({ data: serialized });
  }),
);
