import { z } from "zod";
import { objectIdSchema, paginationQuerySchema } from "@railway/shared";

export const createBookingSchema = z.object({
  occurrenceId: objectIdSchema,
  fromStationId: objectIdSchema,
  toStationId: objectIdSchema,
  seats: z.array(z.object({ seatId: objectIdSchema }).strict()).min(1).max(6),
  passenger: z.object({
    fullName: z.string().trim().min(2).max(100),
    phone: z.string().trim().min(5).max(30).optional(),
    age: z.number().int().min(0).max(120).optional(),
    gender: z.enum(["male", "female", "other", "unspecified"]).optional(),
  }).strict(),
}).strict().refine((v) => v.fromStationId !== v.toStationId, {
  message: "Origin and destination must be different",
  path: ["toStationId"],
});

export const bookingIdParamSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid booking id"),
}).strict();

const journeyDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "journeyDate must be YYYY-MM-DD");

export const myBookingsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(["pending_payment", "confirmed", "cancelled", "expired"]).optional(),
  journeyDate: journeyDateSchema.optional(),
}).strict();

export const cancelBookingSchema = z.object({
  reason: z.string().trim().min(2).max(300).optional(),
}).strict();
