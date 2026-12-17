import type { NextFunction, Request, Response } from "express";
import { notFound } from "../lib/errors";

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(notFound("Route not found"));
}
