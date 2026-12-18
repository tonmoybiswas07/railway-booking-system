import { z } from "zod";
import { paginationQuerySchema } from "@railway/shared";

export const myTicketsQuerySchema = paginationQuerySchema.strict();

export const ticketIdParamSchema = z
  .object({
    id: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ticket id"),
  })
  .strict();
