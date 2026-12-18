import { z } from "zod";
import { paginationQuerySchema } from "@railway/shared";

export const adminPassengersQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(["active", "inactive", "locked"]).optional(),
    q: z.string().trim().min(1).max(100).optional(),
  })
  .strict();

export const adminUpdatePassengerSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().min(5).max(30).optional(),
    status: z.enum(["active", "inactive", "locked"]).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });
