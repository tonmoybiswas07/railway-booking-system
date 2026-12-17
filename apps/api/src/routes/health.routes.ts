import { Router } from "express";
import type { HealthResponse } from "@railway/shared";
import { env } from "../config/env";
import { getDbStatus } from "../config/db";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  const body: HealthResponse = {
    status: "ok",
    service: "railway-api",
    env: env.APP_ENV,
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  };

  res.status(200).json({
    data: body,
    meta: {
      db: getDbStatus(),
    },
  });
});
