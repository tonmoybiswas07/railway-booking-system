import { z } from "zod";
import { objectIdSchema, paginationQuerySchema } from "@railway/shared";

export const auditLogsQuerySchema = paginationQuerySchema
  .extend({
    entityType: z.string().trim().min(1).max(100).optional(),
    action: z.string().trim().min(1).max(100).optional(),
    actorRole: z.enum(["passenger", "admin", "super_admin", "system"]).optional(),
    actorUserId: objectIdSchema.optional(),
  })
  .strict();
