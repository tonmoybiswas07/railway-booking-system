import mongoose from "mongoose";
import type { Role } from "@railway/shared";
import { AuditLogModel } from "../../models/audit-log.model";

export type AuditActor = {
  id?: string;
  role: Role | "system";
};

export type AuditInput = {
  actor: AuditActor;
  action: string;
  entityType: string;
  entityId: string | mongoose.Types.ObjectId;
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
  requestId?: string;
};

const SENSITIVE_KEY_PATTERN =
  /password|passwd|secret|token|authorization|cookie|qrTokenHash|providerEventId|idempotencyKey/i;

/**
 * Redacts sensitive keys recursively before snapshots/metadata are persisted
 * in audit logs. Audit entries must never contain credentials, tokens, or
 * raw provider payload secrets.
 */
export function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 6) return "[truncated]";
  if (value instanceof Date) return value.toISOString();
  if (value instanceof mongoose.Types.ObjectId) return value.toString();
  if (Array.isArray(value)) return value.map((item) => sanitizeAuditValue(item, depth + 1));
  if (typeof value !== "object") return value;

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) continue;
    if (typeof item === "function") continue;
    out[key] = sanitizeAuditValue(item, depth + 1);
  }
  return out;
}

function toObjectId(value: string | mongoose.Types.ObjectId): mongoose.Types.ObjectId {
  if (value instanceof mongoose.Types.ObjectId) return value;
  return new mongoose.Types.ObjectId(value);
}

export async function writeAuditLog(
  input: AuditInput,
  session?: mongoose.ClientSession,
): Promise<void> {
  const doc: Record<string, unknown> = {
    actorUserId: input.actor.id ? toObjectId(input.actor.id) : null,
    actorRole: input.actor.role,
    action: input.action,
    entityType: input.entityType,
    entityId: toObjectId(input.entityId),
    requestId: input.requestId,
  };
  if (input.before !== undefined) doc.before = sanitizeAuditValue(input.before);
  if (input.after !== undefined) doc.after = sanitizeAuditValue(input.after);
  if (input.metadata !== undefined) doc.metadata = sanitizeAuditValue(input.metadata);

  if (session) {
    await AuditLogModel.create([doc], { session });
  } else {
    await AuditLogModel.create(doc);
  }
}
