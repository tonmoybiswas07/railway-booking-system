import type { NextFunction, Request, Response } from "express";
import type { Role } from "@railway/shared";
import { AppError } from "../lib/errors";

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = req.authUser;
    if (!user) {
      return next(new AppError({ statusCode: 401, code: "UNAUTHORIZED", message: "Authentication required" }));
    }
    if (!roles.includes(user.role)) {
      return next(new AppError({ statusCode: 403, code: "FORBIDDEN", message: "You do not have permission to access this resource" }));
    }
    next();
  };
}
