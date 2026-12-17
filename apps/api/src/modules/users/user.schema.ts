import { z } from "zod";
import { ROLES } from "@railway/shared";
import { paginationQuerySchema } from "@railway/shared";

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().min(5).max(30).optional(),
  })
  .strict()
  .refine((val) => val.name !== undefined || val.phone !== undefined, {
    message: "At least one field must be provided",
  });

export const adminUsersQuerySchema = paginationQuerySchema.extend({
  role: z.enum(ROLES).optional(),
  status: z.enum(["active", "inactive", "locked"]).optional(),
  q: z.string().trim().min(1).max(100).optional(),
});

export const createAdminSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().transform((v) => v.toLowerCase()),
    phone: z.string().trim().min(5).max(30).optional(),
    password: z.string().min(8).max(128),
  })
  .strict();

export const updateUserByAdminSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().min(5).max(30).optional(),
    status: z.enum(["active", "inactive", "locked"]).optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: "At least one field must be provided",
  });

export const updateRoleSchema = z
  .object({
    role: z.enum(ROLES),
  })
  .strict();
