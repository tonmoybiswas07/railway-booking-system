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

const TICKET_REF_PATTERN = /^TKT-\d{8}-[A-F0-9]{8}$/;
const QR_PAYLOAD_PATTERN = /^RLT1:([A-Z0-9-]+):([a-f0-9]{32})$/;

export function makeTicketRef(now: Date = new Date()): string {
  const d = now.toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `TKT-${d}-${rand}`;
}

export function expectedTicketSignature(ticketRef: string, bookingId: string): string {
  return crypto
    .createHmac("sha256", env.AUTH_SECRET)
    .update(`ticket:${ticketRef}:${bookingId}`)
    .digest("hex")
    .slice(0, 32);
}

/**
 * Deterministic signed QR payload for a ticket. Only the owning passenger
 * receives this payload; the database stores only its hash.
 */
export function qrPayloadForTicket(ticketRef: string, bookingId: string): string {
  return `RLT1:${ticketRef}:${expectedTicketSignature(ticketRef, bookingId)}`;
}

export function parseQrPayload(
  payload: string,
): { ticketRef: string; signature: string } | null {
  const match = QR_PAYLOAD_PATTERN.exec(payload.trim());
  if (!match) return null;
  const ticketRef = match[1];
  if (!TICKET_REF_PATTERN.test(ticketRef)) return null;
  return { ticketRef, signature: match[2] };
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Verifies that the QR signature belongs to this ticket reference + booking. */
export function verifyQrPayloadForTicket(
  payload: string,
  ticketRef: string,
  bookingId: string,
): boolean {
  const parsed = parseQrPayload(payload);
  if (!parsed || parsed.ticketRef !== ticketRef) return false;
  return timingSafeStringEqual(parsed.signature, expectedTicketSignature(ticketRef, bookingId));
}

export function verifyTicketQrHash(payload: string, storedHash: string): boolean {
  return timingSafeStringEqual(hashQrPayload(payload), storedHash);
}

export function hashQrPayload(payload: string): string {
  return hashSessionToken(payload);
}

/**
 * Idempotently issue exactly one ticket per confirmed booking.
 * Called from payment confirmation flows (inside the transaction) and lazily
 * on passenger ticket reads for confirmed bookings created before issuance.
 */
export async function issueTicketForBooking(
  booking: IssuableBooking,
  options: { session?: mongoose.ClientSession } = {},
) {
  if (booking.status !== "confirmed") return null;
  const session = options.session;

  let existingQuery = TicketModel.findOne({ bookingId: booking._id });
  if (session) existingQuery = existingQuery.session(session);
  const existing = await existingQuery.lean();
  if (existing) return existing;

  const issuedAt = new Date(booking.confirmedAt ?? booking.createdAt ?? Date.now());
  for (let attempt = 0; attempt < 3; attempt++) {
    const ticketRef = makeTicketRef(issuedAt);
    const qrPayload = qrPayloadForTicket(ticketRef, booking._id.toString());
    try {
      const doc = {
        ticketRef,
        bookingId: booking._id,
        userId: booking.userId,
        occurrenceId: booking.occurrenceId,
        qrTokenHash: hashQrPayload(qrPayload),
        status: "active",
        issuedAt,
      };
      const ticket = session
        ? await TicketModel.create(doc, { session })
        : await TicketModel.create(doc);
      return ticket.toObject();
    } catch (error) {
      const err = error as { code?: number };
      if (err.code === 11000) {
        let racedQuery = TicketModel.findOne({ bookingId: booking._id });
        if (session) racedQuery = racedQuery.session(session);
        const raced = await racedQuery.lean();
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
