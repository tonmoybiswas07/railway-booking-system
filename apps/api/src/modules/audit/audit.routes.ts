import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateQuery } from "../../middlewares/validate";
import { AuditLogModel } from "../../models/audit-log.model";
import { auditLogsQuerySchema } from "./audit.schema";

export const adminAuditLogsRouter = Router();
adminAuditLogsRouter.use(requireAuth, requireRole("super_admin"));

type AuditLogLean = {
  _id: mongoose.Types.ObjectId | string;
  actorUserId?: mongoose.Types.ObjectId | string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: mongoose.Types.ObjectId | string;
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
  requestId?: string | null;
  createdAt?: Date | string;
};

export function serializeAuditLog(log: AuditLogLean) {
  return {
    id: String(log._id),
    actorUserId: log.actorUserId ? String(log.actorUserId) : null,
    actorRole: log.actorRole,
    action: log.action,
    entityType: log.entityType,
    entityId: String(log.entityId),
    before: log.before ?? null,
    after: log.after ?? null,
    metadata: log.metadata ?? null,
    requestId: log.requestId ?? null,
    createdAt: log.createdAt instanceof Date ? log.createdAt.toISOString() : log.createdAt ?? null,
  };
}

adminAuditLogsRouter.get(
  "/",
  validateQuery(auditLogsQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, entityType, action, actorRole, actorUserId } = req.query as unknown as {
      page: number;
      limit: number;
      entityType?: string;
      action?: string;
      actorRole?: string;
      actorUserId?: string;
    };
    const filter: Record<string, unknown> = {};
    if (entityType) filter.entityType = entityType;
    if (action) filter.action = action;
    if (actorRole) filter.actorRole = actorRole;
    if (actorUserId) filter.actorUserId = new mongoose.Types.ObjectId(actorUserId);

    const [total, logs] = await Promise.all([
      AuditLogModel.countDocuments(filter),
      AuditLogModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(paginationSkip(page, limit))
        .limit(limit)
        .lean<AuditLogLean[]>(),
    ]);

    res.status(200).json({
      data: logs.map(serializeAuditLog),
      meta: paginationMeta(total, page, limit),
    });
  }),
);
