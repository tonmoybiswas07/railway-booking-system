import { z } from "zod";
import { paginationQuerySchema, objectIdSchema } from "@railway/shared";

const stopSchema = z.object({
  stationId: objectIdSchema,
  stopOrder: z.number().int().min(1),
  arrivalOffsetMinutes: z.number().int().min(0).nullable().optional(),
  departureOffsetMinutes: z.number().int().min(0).nullable().optional(),
  dayOffset: z.number().int().min(0).default(0),
}).strict();

const stopsArraySchema = z.array(stopSchema).min(2);

function validateStops(stops: Array<z.infer<typeof stopSchema>>, ctx: z.RefinementCtx) {
  const orders = new Set<number>();
  for (const stop of stops) {
    if (orders.has(stop.stopOrder)) {
      ctx.addIssue({ code: "custom", message: "Duplicate stopOrder in route stops" });
      return;
    }
    orders.add(stop.stopOrder);
  }
  const sorted = [...stops].sort((a, b) => a.stopOrder - b.stopOrder);
  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    const isFirst = i === 0;
    const isLast = i === sorted.length - 1;
    if (isFirst && s.arrivalOffsetMinutes != null) ctx.addIssue({ code: "custom", message: "First stop must not have arrivalOffsetMinutes" });
    if (isLast && s.departureOffsetMinutes != null) ctx.addIssue({ code: "custom", message: "Last stop must not have departureOffsetMinutes" });
    if (!isFirst && s.arrivalOffsetMinutes == null) ctx.addIssue({ code: "custom", message: "Non-origin stops must have arrivalOffsetMinutes" });
    if (!isLast && s.departureOffsetMinutes == null) ctx.addIssue({ code: "custom", message: "Non-destination stops must have departureOffsetMinutes" });
    if (s.arrivalOffsetMinutes != null && s.departureOffsetMinutes != null && s.departureOffsetMinutes < s.arrivalOffsetMinutes) {
      ctx.addIssue({ code: "custom", message: "departureOffsetMinutes must be >= arrivalOffsetMinutes" });
    }
    if (i > 0) {
      const prev = sorted[i - 1];
      const prevDep = prev.departureOffsetMinutes ?? prev.arrivalOffsetMinutes ?? 0;
      const currArr = s.arrivalOffsetMinutes ?? 0;
      const prevAbs = prev.dayOffset * 1440 + prevDep;
      const currAbs = s.dayOffset * 1440 + currArr;
      if (currAbs < prevAbs) ctx.addIssue({ code: "custom", message: "Stop times must be monotonic along the route" });
    }
  }
}

export const routeBodySchema = z.object({
  code: z.string().trim().min(2).max(20).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(100),
  stops: stopsArraySchema,
  isActive: z.boolean().optional(),
}).strict().superRefine((val, ctx) => validateStops(val.stops, ctx));

export const routeUpdateSchema = z.object({
  code: z.string().trim().min(2).max(20).transform((v) => v.toUpperCase()).optional(),
  name: z.string().trim().min(2).max(100).optional(),
  stops: stopsArraySchema.optional(),
  isActive: z.boolean().optional(),
}).strict().superRefine((val, ctx) => {
  if (Object.keys(val).length === 0) {
    ctx.addIssue({ code: "custom", message: "At least one field must be provided" });
  }
  if (val.stops) validateStops(val.stops, ctx);
});

export const routeQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().min(1).max(100).optional(),
  isActive: z.enum(["true", "false"]).optional(),
});
