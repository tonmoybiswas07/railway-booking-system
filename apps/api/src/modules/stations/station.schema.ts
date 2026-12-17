import { z } from "zod";
import { paginationQuerySchema } from "@railway/shared";

export const stationBodySchema = z.object({
  code: z.string().trim().min(2).max(10).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(100),
  city: z.string().trim().min(1).max(100).optional(),
  isActive: z.boolean().optional(),
}).strict();

export const stationUpdateSchema = stationBodySchema.partial().refine((v) => Object.keys(v).length > 0, {
  message: "At least one field must be provided",
});

export const stationQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1).max(100).optional(),
  isActive: z.enum(["true", "false"]).optional(),
});
