import { z } from "zod";
import { PAYMENT_STATUSES, objectIdSchema, paginationQuerySchema } from "@railway/shared";

export const myPaymentsQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(PAYMENT_STATUSES).optional(),
  })
  .strict();

export const initiatePaymentSchema = z
  .object({
    bookingId: objectIdSchema,
  })
  .strict();

export const verifyPaymentSchema = z
  .object({
    valId: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const simulatePaymentSchema = z
  .object({
    outcome: z.enum(["success", "failed", "cancelled", "amount_mismatch"]),
  })
  .strict();

export const webhookEventPayloadSchema = z
  .object({
    eventId: z.string().trim().min(1).max(200),
    type: z.enum(["payment.succeeded", "payment.failed", "payment.cancelled"]),
    paymentId: objectIdSchema.optional(),
    providerOrderId: z.string().trim().min(1).max(200).optional(),
    providerPaymentId: z.string().trim().min(1).max(200).optional(),
    amount: z.number().finite().nonnegative(),
    currency: z.string().trim().min(3).max(10),
  })
  .strict()
  .refine((value) => Boolean(value.paymentId || value.providerOrderId), {
    message: "paymentId or providerOrderId is required",
    path: ["paymentId"],
  });
