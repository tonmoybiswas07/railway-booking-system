import { z } from "zod";
import { objectIdSchema, paginationQuerySchema } from "@railway/shared";

export const trainSearchQuerySchema = paginationQuerySchema.extend({
  fromStationId: objectIdSchema,
  toStationId: objectIdSchema,
  journeyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "journeyDate must be YYYY-MM-DD"),
  sort: z.enum(["departure", "arrival", "duration"]).default("departure"),
  order: z.enum(["asc", "desc"]).default("asc"),
}).strict().refine((v) => v.fromStationId !== v.toStationId, {
  message: "Origin and destination must be different",
  path: ["toStationId"],
});

export const availabilityQuerySchema = z.object({
  fromStationId: objectIdSchema,
  toStationId: objectIdSchema,
}).strict().refine((v) => v.fromStationId !== v.toStationId, {
  message: "Origin and destination must be different",
  path: ["toStationId"],
});
