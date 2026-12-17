import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/errors";
import { getSessionUser } from "../modules/auth/auth.service";
import type { SafeUser } from "../models/user.model";
import { toSafeUser } from "../models/user.model";
import { env } from "../config/env";

declare module "express-serve-static-core" {
  interface Request {
    authUser?: SafeUser;
    sessionToken?: string;
  }
}

function getTokenFromRequest(req: Request): string | undefined {
  const cookieToken = req.cookies?.[env.SESSION_COOKIE_NAME];
  if (typeof cookieToken === "string" && cookieToken.length > 0) return cookieToken;

  const authHeader = req.header("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (token) return token;
  }
  return undefined;
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = getTokenFromRequest(req);
    if (!token) {
      throw new AppError({ statusCode: 401, code: "UNAUTHORIZED", message: "Authentication required" });
    }

    const result = await getSessionUser(token);
    if (!result) {
      throw new AppError({ statusCode: 401, code: "UNAUTHORIZED", message: "Invalid or expired session" });
    }

    req.authUser = toSafeUser(result.user);
    req.sessionToken = token;
    next();
  } catch (error) {
    next(error);
  }
}
