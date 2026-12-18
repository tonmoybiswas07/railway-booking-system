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

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(128),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters")
      .max(128, "New password is too long"),
  })
  .strict()
  .refine((val) => val.currentPassword !== val.newPassword, {
    message: "New password must be different from current password",
    path: ["newPassword"],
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
    // Only admin/passenger roles can be assigned through the role endpoint;
    // super_admin accounts are never granted via admin-role management.
    role: z.enum(["admin", "passenger"]),
  })
  .strict();
