import crypto from "crypto";
import mongoose from "mongoose";
import { env } from "../../config/env";
import { hashSessionToken } from "../../lib/auth";
import { BookingModel } from "../../models/booking.model";
import { TicketModel } from "../../models/ticket.model";

export type IssuableBooking = {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  occurrenceId: mongoose.Types.ObjectId;
  status: string;
  confirmedAt?: Date | string;
  createdAt?: Date | string;
};

export function makeTicketRef(now: Date = new Date()): string {
  const d = now.toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `TKT-${d}-${rand}`;
}

/**
 * Deterministic signed QR payload for a ticket. Only the owning passenger
 * receives this payload; the database stores only its hash.
 */
export function qrPayloadForTicket(ticketRef: string, bookingId: string): string {
  const sig = crypto
    .createHmac("sha256", env.AUTH_SECRET)
    .update(`ticket:${ticketRef}:${bookingId}`)
    .digest("hex")
    .slice(0, 32);
  return `RLT1:${ticketRef}:${sig}`;
}

export function hashQrPayload(payload: string): string {
  return hashSessionToken(payload);
}

 /**
 * Idempotently issue exactly one ticket per confirmed booking.
 * Called from payment confirmation flows and lazily on passenger ticket reads
 * for confirmed bookings created before ticket issuance existed.
 */
export async function issueTicketForBooking(booking: IssuableBooking) {
  if (booking.status !== "confirmed") return null;

  const existing = await TicketModel.findOne({ bookingId: booking._id }).lean();
  if (existing) return existing;

  const issuedAt = new Date(booking.confirmedAt ?? booking.createdAt ?? Date.now());
  for (let attempt = 0; attempt < 3; attempt++) {
    const ticketRef = makeTicketRef(issuedAt);
    const qrPayload = qrPayloadForTicket(ticketRef, booking._id.toString());
    try {
      const ticket = await TicketModel.create({
        ticketRef,
        bookingId: booking._id,
        userId: booking.userId,
        occurrenceId: booking.occurrenceId,
        qrTokenHash: hashQrPayload(qrPayload),
        status: "active",
        issuedAt,
      });
      return ticket.toObject();
    } catch (error) {
      const err = error as { code?: number };
      if (err.code === 11000) {
        const raced = await TicketModel.findOne({ bookingId: booking._id }).lean();
        if (raced) return raced;
        continue; // ticketRef collision; retry with a new reference
      }
      throw error;
    }
  }
  throw new Error("Unable to generate a unique ticket reference");
}

/**
 * Ensures confirmed bookings for a user have active tickets and cancels
 * tickets whose bookings are no longer confirmed.
 */
export async function syncUserTickets(userId: string) {
  const confirmedBookings = await BookingModel.find({ userId, status: "confirmed" })
    .select("_id userId occurrenceId status confirmedAt createdAt")
    .lean<IssuableBooking[]>();

  const confirmedIds = confirmedBookings.map((b) => b._id);
  if (confirmedBookings.length > 0) {
    const existing = await TicketModel.find({ bookingId: { $in: confirmedIds } })
      .select("bookingId")
      .lean();
    const have = new Set(existing.map((t) => t.bookingId.toString()));
    for (const booking of confirmedBookings) {
      if (!have.has(booking._id.toString())) {
        await issueTicketForBooking(booking);
      }
    }
  }

  // Tickets whose booking was cancelled/expired are no longer displayable.
  await TicketModel.updateMany(
    { userId, status: "active", bookingId: { $nin: confirmedIds } },
    { $set: { status: "cancelled" } },
  );

  return TicketModel.find({ userId, status: "active", bookingId: { $in: confirmedIds } })
    .sort({ issuedAt: -1 })
    .lean();
}
