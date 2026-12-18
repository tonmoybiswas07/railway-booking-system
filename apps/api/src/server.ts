import path from "path";
import dotenv from "dotenv";

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });

import { app } from "./app";
import { env } from "./config/env";
import { connectDb } from "./config/db";
import { logger } from "./lib/logger";

async function start(): Promise<void> {
  try {
    await connectDb();
    logger.info("MongoDB connected", { dbName: env.MONGODB_DB_NAME });
  } catch (error) {
    logger.warn("Starting API without an active MongoDB connection", {
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }

  app.listen(env.PORT, () => {
    logger.info("API server started", {
      port: env.PORT,
      env: env.APP_ENV,
      url: `http://localhost:${env.PORT}`,
    });
  });
}

void start();
