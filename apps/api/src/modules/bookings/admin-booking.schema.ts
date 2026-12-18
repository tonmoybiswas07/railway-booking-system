import { z } from "zod";
import { BOOKING_STATUSES, objectIdSchema, paginationQuerySchema } from "@railway/shared";

const journeyDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "journeyDate must be YYYY-MM-DD");

export const adminBookingsQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(BOOKING_STATUSES).optional(),
    journeyDate: journeyDateSchema.optional(),
    trainId: objectIdSchema.optional(),
    occurrenceId: objectIdSchema.optional(),
    userId: objectIdSchema.optional(),
    q: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const adminCancelBookingSchema = z
  .object({
    reason: z.string().trim().min(2, "Reason must be at least 2 characters").max(300),
  })
  .strict();
