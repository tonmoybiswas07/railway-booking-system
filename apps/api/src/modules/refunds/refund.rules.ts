import { REFUND_RECORD_STATUSES, type RefundRecordStatus } from "@railway/shared";

const ALLOWED_TRANSITIONS: Record<RefundRecordStatus, RefundRecordStatus[]> = {
  requested: ["processing", "refunded", "failed"],
  processing: ["refunded", "failed"],
  refunded: [],
  failed: [],
};

export function isRefundRecordStatus(value: string): value is RefundRecordStatus {
  return (REFUND_RECORD_STATUSES as readonly string[]).includes(value);
}

/**
 * Refund status transitions. Re-applying the same status is treated as an
 * idempotent no-op; moving backwards or out of a terminal state is rejected.
 */
export function canTransitionRefundStatus(from: string, to: string): boolean {
  if (!isRefundRecordStatus(from) || !isRefundRecordStatus(to)) return false;
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function isTerminalRefundStatus(status: string): boolean {
  return status === "refunded" || status === "failed";
}
