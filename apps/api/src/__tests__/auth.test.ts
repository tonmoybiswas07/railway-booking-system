import test from "node:test";
import assert from "node:assert/strict";
import { registerSchema, loginSchema } from "../modules/auth/auth.schema";
import { updateProfileSchema, updateRoleSchema, createAdminSchema } from "../modules/users/user.schema";
import { hashPassword, verifyPassword, generateSessionToken, hashSessionToken } from "../lib/auth";
import {
  assertProductionSecrets,
  DEV_AUTH_SECRET_DEFAULT,
  DEV_PAYMENT_WEBHOOK_SECRET_DEFAULT,
  env,
} from "../config/env";

test("registerSchema accepts valid passenger registration payload", () => {
  const result = registerSchema.parse({
    name: "Amina Rahman",
    email: "AMINA@example.com",
    phone: "01700000000",
    password: "password123",
  });
  assert.equal(result.email, "amina@example.com");
  assert.equal(result.name, "Amina Rahman");
});

test("registerSchema rejects role escalation attempts", () => {
  assert.throws(() =>
    registerSchema.parse({
      name: "Hacker",
      email: "hacker@example.com",
      password: "password123",
      role: "super_admin",
    }),
  );
});

test("loginSchema accepts valid credentials payload", () => {
  const result = loginSchema.parse({ email: "USER@example.com", password: "secret123" });
  assert.equal(result.email, "user@example.com");
});

test("updateProfileSchema rejects empty patch", () => {
  assert.throws(() => updateProfileSchema.parse({}));
});

test("updateProfileSchema rejects role/status fields", () => {
  assert.throws(() => updateProfileSchema.parse({ role: "admin" } as never));
});

test("createAdminSchema requires valid email and password", () => {
  assert.throws(() => createAdminSchema.parse({ name: "Admin", email: "bad", password: "short" }));
});

test("updateRoleSchema allows only known roles", () => {
  assert.deepEqual(updateRoleSchema.parse({ role: "admin" }), { role: "admin" });
  assert.throws(() => updateRoleSchema.parse({ role: "owner" }));
});

test("password hashing and verification works", async () => {
  process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-1234567890";
  const hash = await hashPassword("password123");
  assert.notEqual(hash, "password123");
  assert.equal(await verifyPassword("password123", hash), true);
  assert.equal(await verifyPassword("wrong-password", hash), false);
});

test("session token hashing is deterministic and non-plain", () => {
  process.env.AUTH_SECRET = process.env.AUTH_SECRET || "test-secret-1234567890";
  const token = generateSessionToken();
  const hash1 = hashSessionToken(token);
  const hash2 = hashSessionToken(token);
  assert.equal(hash1, hash2);
  assert.notEqual(hash1, token);
  assert.equal(token.length >= 32, true);
});

test("assertProductionSecrets rejects dev defaults in production and accepts custom secrets", () => {
  assert.throws(() =>
    assertProductionSecrets({
      ...env,
      NODE_ENV: "production",
      AUTH_SECRET: DEV_AUTH_SECRET_DEFAULT,
      PAYMENT_WEBHOOK_SECRET: "custom-webhook-secret-123456",
    }),
  );
  assert.throws(() =>
    assertProductionSecrets({
      ...env,
      NODE_ENV: "production",
      AUTH_SECRET: "custom-auth-secret-123456",
      PAYMENT_WEBHOOK_SECRET: DEV_PAYMENT_WEBHOOK_SECRET_DEFAULT,
    }),
  );
  assert.doesNotThrow(() =>
    assertProductionSecrets({
      ...env,
      NODE_ENV: "production",
      AUTH_SECRET: "custom-auth-secret-123456",
      PAYMENT_WEBHOOK_SECRET: "custom-webhook-secret-123456",
    }),
  );
});
