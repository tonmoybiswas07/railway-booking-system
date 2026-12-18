import { z } from "zod";
import { PAYMENT_STATUSES, paginationQuerySchema } from "@railway/shared";

export const myPaymentsQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(PAYMENT_STATUSES).optional(),
  })
  .strict();
