import type { IncomingMessage, ServerResponse } from "http";
import { app } from "../src/app";
import { connectDb } from "../src/config/db";
import { logger } from "../src/lib/logger";

let dbReady: Promise<void> | null = null;

async function ensureDb(): Promise<void> {
  if (!dbReady) {
    dbReady = connectDb()
      .then(() => undefined)
      .catch((error) => {
        dbReady = null;
        logger.error("Database connection failed in serverless handler", {
          error: error instanceof Error ? error.message : "Unknown error",
        });
        throw error;
      });
  }
  return dbReady;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    await ensureDb();
  } catch {
    // Let the request continue; health and non-db routes can still respond.
  }

  app(req as never, res as never);
}
