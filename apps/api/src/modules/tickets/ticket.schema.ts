import { z } from "zod";
import { paginationQuerySchema } from "@railway/shared";

export const myTicketsQuerySchema = paginationQuerySchema.strict();

export const ticketIdParamSchema = z
  .object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ticket id"),
  })
  .strict();

export const verifyTicketSchema = z
  .object({
    qrPayload: z.string().trim().min(10).max(500).optional(),
    ticketRef: z
      .string()
      .trim()
      .regex(/^TKT-\d{8}-[A-F0-9]{8}$/, "Invalid ticket reference")
      .optional(),
  })
  .strict()
  .refine((value) => Boolean(value.qrPayload || value.ticketRef), {
    message: "qrPayload or ticketRef is required",
    path: ["qrPayload"],
  });
