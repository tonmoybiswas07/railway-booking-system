import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";

declare module "express-serve-static-core" {
  interface Request {
    requestId?: string;
  }
}

export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header("x-request-id");
  const id = incoming && incoming.trim().length > 0 ? incoming : `req_${randomUUID()}`;
  req.requestId = id;
  res.setHeader("x-request-id", id);
  next();
}
