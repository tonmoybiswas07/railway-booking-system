import type { Request } from "express";
import { AppError } from "./errors";

/**
 * Enforces the `Idempotency-Key` header contract on state-changing endpoints.
 * The key is scoped to the authenticated user by the calling service.
 */
export function requireIdempotencyKey(req: Request): string {
  const key = req.header("Idempotency-Key")?.trim();
  if (!key) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Idempotency-Key header is required",
    });
  }
  if (key.length > 200) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Idempotency-Key header is too long",
    });
  }
  return key;
}
