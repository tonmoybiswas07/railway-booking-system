import { z } from "zod";
import { paginationQuerySchema, objectIdSchema } from "@railway/shared";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Time must be HH:mm");
const coachTemplateSchema = z.object({
  coachCode: z.string().trim().min(1).max(20),
  classCode: z.string().trim().min(1).max(30),
  seatCount: z.number().int().min(1).max(200),
}).strict();

const coachTemplateArraySchema = z.array(coachTemplateSchema).refine((arr) => {
  const codes = arr.map((c) => c.coachCode.toUpperCase());
  return new Set(codes).size === codes.length;
}, "Coach codes must be unique within a schedule");

export const scheduleBodySchema = z.object({
  trainId: objectIdSchema,
  routeId: objectIdSchema,
  scheduleCode: z.string().trim().min(2).max(30).transform((v) => v.toUpperCase()),
  departureTime: hhmm,
  arrivalTime: hhmm,
  operatingDays: z.array(z.number().int().min(0).max(6)).min(1).refine((arr) => new Set(arr).size === arr.length, "operatingDays must be unique"),
  status: z.enum(["active", "inactive"]).optional(),
  coachTemplate: coachTemplateArraySchema.default([]),
}).strict();

export const scheduleUpdateSchema = z.object({
  trainId: objectIdSchema.optional(),
  routeId: objectIdSchema.optional(),
  scheduleCode: z.string().trim().min(2).max(30).transform((v) => v.toUpperCase()).optional(),
  departureTime: hhmm.optional(),
  arrivalTime: hhmm.optional(),
  operatingDays: z.array(z.number().int().min(0).max(6)).min(1).refine((arr) => new Set(arr).size === arr.length, "operatingDays must be unique").optional(),
  status: z.enum(["active", "inactive"]).optional(),
  coachTemplate: coachTemplateArraySchema.optional(),
}).strict().refine((v) => Object.keys(v).length > 0, { message: "At least one field must be provided" });

export const scheduleQuerySchema = paginationQuerySchema.extend({
  trainId: objectIdSchema.optional(),
  routeId: objectIdSchema.optional(),
  status: z.enum(["active", "inactive"]).optional(),
});

export const occurrenceBodySchema = z.object({
  journeyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "journeyDate must be YYYY-MM-DD"),
}).strict();
