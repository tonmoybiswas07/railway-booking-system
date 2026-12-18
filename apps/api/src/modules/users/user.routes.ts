import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { escapeRegex } from "../../lib/regex";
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
import { changeUserRole, createAdminAccount, updateManagedUser } from "./user.service";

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

// ---------------------------------------------------------------------------
// Admin account / user administration. `admin` may only view/support
// passenger accounts; super_admin manages admin lifecycle, roles and
// broader user visibility. Every privileged mutation is audited.
// ---------------------------------------------------------------------------
adminUsersRouter.use(requireAuth, requireRole("admin", "super_admin"));

adminUsersRouter.get(
  "/",
  validateQuery(adminUsersQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, role, status, q } = req.query as unknown as {
      page: number; limit: number; role?: string; status?: string; q?: string;
    };
    const actor = req.authUser!;
    if (actor.role !== "super_admin") {
      if (role && role !== "passenger") {
        throw new AppError({
          statusCode: 403,
          code: "FORBIDDEN",
          message: "Admins can only view passenger accounts",
        });
      }
    }

    const filter: Record<string, unknown> = {};
    const effectiveRole = actor.role === "super_admin" ? role : "passenger";
    if (effectiveRole) filter.role = effectiveRole;
    if (status) filter.status = status;
    if (q) {
      const pattern = escapeRegex(q);
      filter.$or = [
        { name: { $regex: pattern, $options: "i" } },
        { email: { $regex: pattern, $options: "i" } },
        { phone: { $regex: pattern, $options: "i" } },
      ];
    }
    const total = await UserModel.countDocuments(filter);
    const users = await UserModel.find(filter)
      .sort({ createdAt: -1 })
      .skip(paginationSkip(page, limit))
      .limit(limit);
    res.status(200).json({
      data: users.map(toSafeUser),
      meta: paginationMeta(total, page, limit),
    });
  }),
);

adminUsersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid user id" });
    }
    const user = await UserModel.findById(req.params.id);
    if (!user) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "User not found" });
    }
    const actor = req.authUser!;
    if (actor.role !== "super_admin" && user.role !== "passenger") {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "Admins can only view passenger accounts",
      });
    }
    res.status(200).json({ data: { user: toSafeUser(user) } });
  }),
);

adminUsersRouter.patch(
  "/:id",
  validateBody(updateUserByAdminSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as { name?: string; phone?: string; status?: "active" | "inactive" | "locked" };
    const user = await updateManagedUser({
      targetId: req.params.id,
      updates: body,
      actor: { id: req.authUser!.id, role: req.authUser!.role },
      requestId: req.requestId,
    });
    res.status(200).json({ data: { user } });
  }),
);

adminUsersRouter.post(
  "/admins",
  requireRole("super_admin"),
  validateBody(createAdminSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      name: string;
      email: string;
      phone?: string;
      password: string;
    };
    const user = await createAdminAccount({
      ...body,
      actor: { id: req.authUser!.id, role: req.authUser!.role },
      requestId: req.requestId,
    });
    res.status(201).json({ data: { user } });
  }),
);

adminUsersRouter.patch(
  "/:id/role",
  requireRole("super_admin"),
  validateBody(updateRoleSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as { role: "admin" | "passenger" };
    const user = await changeUserRole({
      targetId: req.params.id,
      role: body.role,
      actor: { id: req.authUser!.id, role: req.authUser!.role },
      requestId: req.requestId,
    });
    res.status(200).json({ data: { user } });
  }),
);
