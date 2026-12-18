import path from "path";
import dotenv from "dotenv";
import { z } from "zod";

if (process.env.NODE_ENV !== "test") {
  dotenv.config();
  dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
}

export const DEV_AUTH_SECRET_DEFAULT = "dev-only-change-this-secret";
export const DEV_PAYMENT_WEBHOOK_SECRET_DEFAULT = "dev-payment-webhook-secret";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ENV: z.enum(["local", "preview", "production", "test"]).default("local"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  API_BASE_URL: z.string().url().default("http://localhost:4000/api/v1"),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  MONGODB_DB_NAME: z.string().min(1).default("railway_ticket_local"),
  CORS_ALLOWED_ORIGINS: z.string().default("http://localhost:3000"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  AUTH_SECRET: z.string().min(16).default(DEV_AUTH_SECRET_DEFAULT),
  SESSION_COOKIE_NAME: z.string().min(1).default("rt_session"),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  PAYMENT_PROVIDER: z.enum(["sslcommerz", "test"]).default("test"),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16).default(DEV_PAYMENT_WEBHOOK_SECRET_DEFAULT),
  SSLCOMMERZ_STORE_ID: z.string().optional(),
  SSLCOMMERZ_STORE_PASSWORD: z.string().optional(),
  SSLCOMMERZ_SANDBOX: z
    .preprocess((value) => {
      if (typeof value !== "string") return value;
      const normalized = value.trim().toLowerCase();
      if (["false", "0", "no", "off", ""].includes(normalized)) return false;
      if (["true", "1", "yes", "on"].includes(normalized)) return true;
      return value;
    }, z.boolean())
    .default(true),
});

export type Env = z.infer<typeof envSchema>;

export const env: Env = envSchema.parse({
  NODE_ENV: process.env.NODE_ENV,
  APP_ENV: process.env.APP_ENV,
  APP_URL: process.env.APP_URL,
  API_BASE_URL: process.env.API_BASE_URL,
  PORT: process.env.PORT,
  MONGODB_URI: process.env.MONGODB_URI,
  MONGODB_DB_NAME: process.env.MONGODB_DB_NAME,
  CORS_ALLOWED_ORIGINS: process.env.CORS_ALLOWED_ORIGINS,
  LOG_LEVEL: process.env.LOG_LEVEL,
  AUTH_SECRET: process.env.AUTH_SECRET,
  SESSION_COOKIE_NAME: process.env.SESSION_COOKIE_NAME,
  SESSION_TTL_DAYS: process.env.SESSION_TTL_DAYS,
  PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
  PAYMENT_WEBHOOK_SECRET: process.env.PAYMENT_WEBHOOK_SECRET,
  SSLCOMMERZ_STORE_ID: process.env.SSLCOMMERZ_STORE_ID,
  SSLCOMMERZ_STORE_PASSWORD: process.env.SSLCOMMERZ_STORE_PASSWORD,
  SSLCOMMERZ_SANDBOX: process.env.SSLCOMMERZ_SANDBOX,
});

export function assertProductionSecrets(target: Env = env): void {
  if (target.NODE_ENV !== "production") return;
  if (target.AUTH_SECRET === DEV_AUTH_SECRET_DEFAULT) {
    throw new Error("AUTH_SECRET must be set to a non-default secret in production");
  }
  if (target.PAYMENT_WEBHOOK_SECRET === DEV_PAYMENT_WEBHOOK_SECRET_DEFAULT) {
    throw new Error("PAYMENT_WEBHOOK_SECRET must be set to a non-default secret in production");
  }
}

assertProductionSecrets(env);

export const corsOrigins = env.CORS_ALLOWED_ORIGINS.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
