import { z } from "zod";
import { REFUND_RECORD_STATUSES, paginationQuerySchema } from "@railway/shared";

export const refundListQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(REFUND_RECORD_STATUSES).optional(),
  })
  .strict();

export const updateRefundSchema = z
  .object({
    status: z.enum(REFUND_RECORD_STATUSES),
    providerRefundId: z.string().trim().min(1).max(200).optional(),
    note: z.string().trim().min(2).max(500).optional(),
  })
  .strict();
