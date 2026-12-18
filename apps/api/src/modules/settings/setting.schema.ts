import { z } from "zod";

export const updateSettingsSchema = z
  .object({
    settings: z
      .object({
        "booking.holdMinutes": z.number().int().min(1).max(60).optional(),
        "cancellation.windowHours": z.number().int().min(1).max(72).optional(),
      })
      .strict()
      .refine((value) => Object.keys(value).length > 0, {
        message: "At least one setting must be provided",
      }),
  })
  .strict();
