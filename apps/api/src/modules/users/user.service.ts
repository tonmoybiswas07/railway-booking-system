import mongoose from "mongoose";
import type { Role } from "@railway/shared";
import { AppError } from "../../lib/errors";
import { hashPassword } from "../../lib/auth";
import { SessionModel } from "../../models/session.model";
import { UserModel, toSafeUser } from "../../models/user.model";
import { writeAuditLog, type AuditActor } from "../audit/audit.service";

type UserSnapshotInput = {
  name: string;
  email: string;
  phone?: string | null;
  role: Role | string;
  status: string;
};

function safeUserSnapshot(user: UserSnapshotInput) {
  return {
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    role: user.role,
    status: user.status,
  };
}

async function countActiveSuperAdmins(session: mongoose.ClientSession): Promise<number> {
  const activeSuperAdmins = await UserModel.find({ role: "super_admin", status: "active" })
    .session(session)
    .select("_id")
    .lean<Array<{ _id: mongoose.Types.ObjectId }>>();
  return activeSuperAdmins.length;
}

async function revokeUserSessions(
  userId: mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
): Promise<void> {
  const filter = { userId, revokedAt: { $exists: false } };
  const update = { $set: { revokedAt: new Date() } };
  if (session) {
    await SessionModel.updateMany(filter, update, { session });
  } else {
    await SessionModel.updateMany(filter, update);
  }
}

export async function createAdminAccount(input: {
  name: string;
  email: string;
  phone?: string;
  password: string;
  actor: AuditActor;
  requestId?: string;
}) {
  const email = input.email.trim().toLowerCase();
  const existing = await UserModel.findOne({ email });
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
    email,
    phone: input.phone,
    passwordHash,
    role: "admin", // only admin accounts can be created through this endpoint
    status: "active",
  });

  await writeAuditLog({
    actor: input.actor,
    action: "ADMIN_ACCOUNT_CREATED",
    entityType: "user",
    entityId: user._id,
    after: safeUserSnapshot(user),
    metadata: { role: "admin" },
    requestId: input.requestId,
  });

  return toSafeUser(user);
}

export type ManagedUserUpdates = {
  name?: string;
  phone?: string;
  status?: "active" | "inactive" | "locked";
};

type BlockedAudit = {
  action: string;
  before?: ReturnType<typeof safeUserSnapshot>;
  metadata: Record<string, unknown>;
};

async function writeBlockedAudit(
  input: {
    actor: AuditActor;
    targetId: string;
    requestId?: string;
  },
  blocked: BlockedAudit,
): Promise<void> {
  await writeAuditLog({
    actor: input.actor,
    action: blocked.action,
    entityType: "user",
    entityId: input.targetId,
    before: blocked.before,
    metadata: blocked.metadata,
    requestId: input.requestId,
  });
}

export async function updateManagedUser(input: {
  targetId: string;
  updates: ManagedUserUpdates;
  actor: AuditActor & { id: string };
  requestId?: string;
  passengerOnly?: boolean;
}): Promise<ReturnType<typeof toSafeUser>> {
  if (!mongoose.isValidObjectId(input.targetId)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid user id" });
  }

  const session = await mongoose.startSession();
  let blocked: BlockedAudit | null = null;
  try {
    let updated: ReturnType<typeof toSafeUser> | undefined;
    await session.withTransaction(async () => {
      const target = await UserModel.findById(input.targetId).session(session);
      if (!target) {
        throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "User not found" });
      }

      const isAdminActor = input.actor.role === "admin";
      if ((isAdminActor || input.passengerOnly) && target.role !== "passenger") {
        throw new AppError({
          statusCode: 403,
          code: "FORBIDDEN",
          message: "Admins can only manage passenger accounts",
        });
      }

      if (
        input.updates.status !== undefined &&
        input.updates.status !== "active" &&
        target.role === "super_admin" &&
        target.status === "active"
      ) {
        const activeSuperAdmins = await countActiveSuperAdmins(session);
        if (activeSuperAdmins <= 1) {
          blocked = {
            action: "ADMIN_ACCOUNT_STATUS_CHANGE_BLOCKED",
            before: safeUserSnapshot(target),
            metadata: {
              attemptedStatus: input.updates.status,
              targetRole: target.role,
              reason: "LAST_ACTIVE_SUPER_ADMIN",
            },
          };
          throw new AppError({
            statusCode: 409,
            code: "CONFLICT",
            message: "Cannot deactivate or demote the last active super_admin",
          });
        }
      }

      const isSelf = target._id.toString() === input.actor.id;
      if (isSelf && input.updates.status !== undefined && input.updates.status !== target.status) {
        throw new AppError({
          statusCode: 422,
          code: "BUSINESS_RULE_VIOLATION",
          message: "You cannot change your own account status",
        });
      }

      const before = safeUserSnapshot(target);
      const statusChanged = input.updates.status !== undefined && input.updates.status !== target.status;

      if (input.updates.name !== undefined) target.name = input.updates.name;
      if (input.updates.phone !== undefined) target.phone = input.updates.phone;
      if (input.updates.status !== undefined) target.status = input.updates.status;
      await target.save({ session });

      if (target.status !== "active") {
        await revokeUserSessions(target._id, session);
      }

      const after = safeUserSnapshot(target);
      const isPassenger = target.role === "passenger";
      const action = isPassenger
        ? "PASSENGER_ACCOUNT_UPDATED"
        : statusChanged
          ? "ADMIN_ACCOUNT_STATUS_CHANGED"
          : "ADMIN_ACCOUNT_UPDATED";

      await writeAuditLog(
        {
          actor: input.actor,
          action,
          entityType: "user",
          entityId: target._id,
          before,
          after,
          metadata: { statusChanged, targetRole: target.role },
          requestId: input.requestId,
        },
        session,
      );

      updated = toSafeUser(target);
    });
    if (!updated) throw new Error("User update did not complete");
    return updated;
  } catch (error) {
    if (blocked) {
      await writeBlockedAudit(
        { actor: input.actor, targetId: input.targetId, requestId: input.requestId },
        blocked,
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

export async function changeUserRole(input: {
  targetId: string;
  role: "admin" | "passenger";
  actor: AuditActor & { id: string };
  requestId?: string;
}): Promise<ReturnType<typeof toSafeUser>> {
  if (!mongoose.isValidObjectId(input.targetId)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid user id" });
  }

  const session = await mongoose.startSession();
  let blocked: BlockedAudit | null = null;
  try {
    let updated: ReturnType<typeof toSafeUser> | undefined;
    await session.withTransaction(async () => {
      const target = await UserModel.findById(input.targetId).session(session);
      if (!target) {
        throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "User not found" });
      }
      const before = safeUserSnapshot(target);

      // Protect the last active super_admin from demotion.
      if (target.role === "super_admin" && target.status === "active") {
        const activeSuperAdmins = await countActiveSuperAdmins(session);
        if (activeSuperAdmins <= 1) {
          blocked = {
            action: "ADMIN_ROLE_CHANGE_BLOCKED",
            before,
            metadata: {
              previousRole: target.role,
              requestedRole: input.role,
              reason: "LAST_ACTIVE_SUPER_ADMIN",
            },
          };
          throw new AppError({
            statusCode: 409,
            code: "CONFLICT",
            message: "Cannot deactivate or demote the last active super_admin",
          });
        }
      }

      // Prevent self privilege escalation/demotion mistakes.
      if (target._id.toString() === input.actor.id) {
        blocked = {
          action: "ADMIN_ROLE_CHANGE_BLOCKED",
          before,
          metadata: {
            previousRole: target.role,
            requestedRole: input.role,
            reason: "SELF_ROLE_CHANGE_NOT_ALLOWED",
          },
        };
        throw new AppError({
          statusCode: 422,
          code: "BUSINESS_RULE_VIOLATION",
          message: "You cannot change your own role",
        });
      }

      const previousRole = target.role;
      if (previousRole === input.role) {
        updated = toSafeUser(target);
        return;
      }

      target.role = input.role;
      await target.save({ session });
      await revokeUserSessions(target._id, session);

      await writeAuditLog(
        {
          actor: input.actor,
          action: "ADMIN_ROLE_CHANGED",
          entityType: "user",
          entityId: target._id,
          before: { ...before, role: previousRole },
          after: safeUserSnapshot(target),
          metadata: { previousRole, newRole: input.role },
          requestId: input.requestId,
        },
        session,
      );

      updated = toSafeUser(target);
    });
    if (!updated) throw new Error("Role change did not complete");
    return updated;
  } catch (error) {
    if (blocked) {
      await writeBlockedAudit(
        { actor: input.actor, targetId: input.targetId, requestId: input.requestId },
        blocked,
      );
    }
    throw error;
  } finally {
    await session.endSession();
  }
}
