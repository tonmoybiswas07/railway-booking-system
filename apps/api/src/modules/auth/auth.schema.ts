import { z } from "zod";

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password is too long");

export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().transform((v) => v.toLowerCase()),
    phone: z.string().trim().min(5).max(30).optional(),
    password: passwordSchema,
    // role is intentionally not accepted; server forces passenger
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().email().transform((v) => v.toLowerCase()),
    password: z.string().min(1).max(128),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
