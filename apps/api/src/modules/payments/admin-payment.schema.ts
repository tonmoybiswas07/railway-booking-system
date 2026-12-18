import { z } from "zod";
import { PAYMENT_STATUSES, objectIdSchema, paginationQuerySchema } from "@railway/shared";

export const adminPaymentsQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(PAYMENT_STATUSES).optional(),
    bookingId: objectIdSchema.optional(),
    userId: objectIdSchema.optional(),
    q: z.string().trim().min(1).max(100).optional(),
  })
  .strict();
