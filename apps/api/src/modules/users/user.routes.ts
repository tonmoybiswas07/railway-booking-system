import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { UserModel, toSafeUser } from "../../models/user.model";
import { SessionModel } from "../../models/session.model";
import {
  adminUsersQuerySchema,
  changePasswordSchema,
  createAdminSchema,
  updateProfileSchema,
  updateRoleSchema,
  updateUserByAdminSchema,
} from "./user.schema";
import { hashPassword, hashSessionToken, verifyPassword } from "../../lib/auth";

export const usersRouter = Router();
export const adminUsersRouter = Router();

usersRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.status(200).json({ data: { user: req.authUser } });
  }),
);

usersRouter.patch(
  "/me",
  requireAuth,
  validateBody(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const updated = await UserModel.findByIdAndUpdate(
      req.authUser!.id,
      { $set: req.body },
      { new: true, runValidators: true },
    );
    if (!updated) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "User not found" });
    res.status(200).json({ data: { user: toSafeUser(updated) } });
  }),
);

usersRouter.post(
  "/me/password",
  requireAuth,
  validateBody(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body as {
      currentPassword: string;
      newPassword: string;
    };
    const user = await UserModel.findById(req.authUser!.id).select("+passwordHash");
    if (!user) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "User not found" });

    const valid = await verifyPassword(currentPassword, user.passwordHash);
    if (!valid) {
      throw new AppError({
        statusCode: 422,
        code: "BUSINESS_RULE_VIOLATION",
        message: "Current password is incorrect",
      });
    }

    user.passwordHash = await hashPassword(newPassword);
    await user.save();

    // Revoke every other session; keep the current authenticated session active.
    const currentTokenHash = req.sessionToken ? hashSessionToken(req.sessionToken) : null;
    const revokeFilter: Record<string, unknown> = {
      userId: user._id,
      revokedAt: { $exists: false },
    };
    if (currentTokenHash) revokeFilter.tokenHash = { $ne: currentTokenHash };
    const revoked = await SessionModel.updateMany(revokeFilter, {
      $set: { revokedAt: new Date() },
    });

    res.status(200).json({
      data: { success: true, revokedOtherSessions: revoked.modifiedCount ?? 0 },
    });
  }),
);

adminUsersRouter.use(requireAuth);

adminUsersRouter.get(
  "/",
  requireRole("admin", "super_admin"),
  validateQuery(adminUsersQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, role, status, q } = req.query as unknown as {
      page: number; limit: number; role?: string; status?: string; q?: string;
    };
    const filter: Record<string, unknown> = {};
    if (role) filter.role = role;
    if (status) filter.status = status;
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: "i" } },
        { email: { $regex: q, $options: "i" } },
      ];
    }
    const total = await UserModel.countDocuments(filter);
    const users = await UserModel.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);
    res.status(200).json({
      data: users.map(toSafeUser),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    });
  }),
);

adminUsersRouter.get(
  "/:id",
  requireRole("admin", "super_admin"),
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid user id" });
    }
    const user = await UserModel.findById(req.params.id);
    if (!user) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "User not found" });
    res.status(200).json({ data: { user: toSafeUser(user) } });
  }),
);

adminUsersRouter.patch(
  "/:id",
  requireRole("admin", "super_admin"),
  validateBody(updateUserByAdminSchema),
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid user id" });
    }
    const target = await UserModel.findById(req.params.id);
    if (!target) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "User not found" });

    const actor = req.authUser!;
    // Admins can only manage passenger accounts (restricted) per approved rules.
    if (actor.role === "admin" && target.role !== "passenger") {
      throw new AppError({ statusCode: 403, code: "FORBIDDEN", message: "Admins can only manage passenger accounts" });
    }
    // No role changes via this endpoint.
    if (actor.role !== "super_admin" && target.role !== "passenger") {
      throw new AppError({ statusCode: 403, code: "FORBIDDEN", message: "Forbidden" });
    }

    // Prevent deactivating last active super_admin through this route.
    if (target.role === "super_admin" && req.body.status && req.body.status !== "active") {
      await assertNotLastActiveSuperAdmin(target._id.toString());
    }

    Object.assign(target, req.body);
    await target.save();

    // If deactivated/locked, revoke sessions.
    if (target.status !== "active") {
      await SessionModel.updateMany({ userId: target._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });
    }

    res.status(200).json({ data: { user: toSafeUser(target) } });
  }),
);

adminUsersRouter.post(
  "/admins",
  requireRole("super_admin"),
  validateBody(createAdminSchema),
  asyncHandler(async (req, res) => {
    const existing = await UserModel.findOne({ email: req.body.email });
    if (existing) {
      throw new AppError({ statusCode: 409, code: "CONFLICT", message: "Email is already registered" });
    }
    const passwordHash = await hashPassword(req.body.password);
    const user = await UserModel.create({
      name: req.body.name,
      email: req.body.email,
      phone: req.body.phone,
      passwordHash,
      role: "admin", // only admin creation by super_admin
      status: "active",
    });
    res.status(201).json({ data: { user: toSafeUser(user) } });
  }),
);

adminUsersRouter.patch(
  "/:id/role",
  requireRole("super_admin"),
  validateBody(updateRoleSchema),
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid user id" });
    }
    const target = await UserModel.findById(req.params.id);
    if (!target) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "User not found" });

    // Prevent self privilege escalation/demotion mistakes.
    if (target._id.toString() === req.authUser!.id && req.body.role !== "super_admin") {
      throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "You cannot change your own role" });
    }

    // Protect last active super_admin.
    if (target.role === "super_admin" && req.body.role !== "super_admin" && target.status === "active") {
      await assertNotLastActiveSuperAdmin(target._id.toString());
    }

    target.role = req.body.role;
    await target.save();

    // Revoke sessions on role change for safety.
    await SessionModel.updateMany({ userId: target._id, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } });

    res.status(200).json({ data: { user: toSafeUser(target) } });
  }),
);

async function assertNotLastActiveSuperAdmin(targetId: string) {
  const activeSuperAdmins = await UserModel.countDocuments({ role: "super_admin", status: "active" });
  const target = await UserModel.findById(targetId).select("role status");
  if (target && target.role === "super_admin" && target.status === "active" && activeSuperAdmins <= 1) {
    throw new AppError({
      statusCode: 409,
      code: "CONFLICT",
      message: "Cannot deactivate or demote the last active super_admin",
    });
  }
}
