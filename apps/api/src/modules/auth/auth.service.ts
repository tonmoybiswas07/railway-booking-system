import { AppError } from "../../lib/errors";
import {
  clearSessionCookie,
  generateSessionToken,
  getSessionExpiry,
  hashPassword,
  hashSessionToken,
  setSessionCookie,
  verifyPassword,
} from "../../lib/auth";
import { SessionModel } from "../../models/session.model";
import { UserModel, toSafeUser } from "../../models/user.model";
import type { LoginInput, RegisterInput } from "./auth.schema";
import type { Response } from "express";

export async function registerPassenger(input: RegisterInput, res: Response) {
  const existing = await UserModel.findOne({ email: input.email });
  if (existing) {
    throw new AppError({
      statusCode: 409,
      code: "CONFLICT",
      message: "Email is already registered",
    });
  }

  const passwordHash = await hashPassword(input.password);
  const user = await UserModel.create({
    name: input.name,
    email: input.email,
    phone: input.phone,
    passwordHash,
    role: "passenger", // server-enforced
    status: "active",
  });

  const session = await createSession(user._id.toString());
  setSessionCookie(res, session.token, session.expiresAt);

  return { user: toSafeUser(user), sessionExpiresAt: session.expiresAt.toISOString() };
}

export async function login(input: LoginInput, res: Response) {
  const user = await UserModel.findOne({ email: input.email }).select("+passwordHash");
  if (!user) {
    throw new AppError({ statusCode: 401, code: "UNAUTHORIZED", message: "Invalid credentials" });
  }

  if (user.status !== "active") {
    throw new AppError({ statusCode: 403, code: "FORBIDDEN", message: "Account is not active" });
  }

  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) {
    throw new AppError({ statusCode: 401, code: "UNAUTHORIZED", message: "Invalid credentials" });
  }

  user.lastLoginAt = new Date();
  await user.save();

  const session = await createSession(user._id.toString());
  setSessionCookie(res, session.token, session.expiresAt);

  return { user: toSafeUser(user), sessionExpiresAt: session.expiresAt.toISOString() };
}

export async function logout(token: string | undefined, res: Response) {
  if (token) {
    const tokenHash = hashSessionToken(token);
    await SessionModel.updateOne({ tokenHash, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
  }
  clearSessionCookie(res);
  return { success: true };
}

export async function createSession(userId: string) {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = getSessionExpiry();
  await SessionModel.create({ userId, tokenHash, expiresAt });
  return { token, expiresAt };
}

export async function getSessionUser(token: string) {
  const tokenHash = hashSessionToken(token);
  const session = await SessionModel.findOne({
    tokenHash,
    revokedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  });

  if (!session) return null;

  const user = await UserModel.findById(session.userId);
  if (!user || user.status !== "active") return null;
  return { user, session };
}
