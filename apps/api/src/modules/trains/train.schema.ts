import { z } from "zod";
import { paginationQuerySchema } from "@railway/shared";

export const trainBodySchema = z.object({
  trainNumber: z.string().trim().min(1).max(20),
  name: z.string().trim().min(2).max(100),
  isActive: z.boolean().optional(),
}).strict();

export const trainUpdateSchema = trainBodySchema.partial().refine((v) => Object.keys(v).length > 0, {
  message: "At least one field must be provided",
});

export const trainQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1).max(100).optional(),
  isActive: z.enum(["true", "false"]).optional(),
});
