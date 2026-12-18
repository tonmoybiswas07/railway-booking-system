import mongoose from "mongoose";
import { SystemSettingModel } from "../../models/system-setting.model";
import { writeAuditLog, type AuditActor } from "../audit/audit.service";

export const APPROVED_SETTINGS = [
  {
    key: "booking.holdMinutes",
    label: "Seat hold duration (minutes)",
    description: "How long a pending booking keeps its seats held before expiring.",
    defaultValue: 10,
    min: 1,
    max: 60,
  },
  {
    key: "cancellation.windowHours",
    label: "Passenger cancellation window (hours)",
    description: "Minimum hours before departure when passengers can cancel confirmed bookings.",
    defaultValue: 2,
    min: 1,
    max: 72,
  },
] as const;

export type ApprovedSettingKey = (typeof APPROVED_SETTINGS)[number]["key"];

const settingByKey = new Map(APPROVED_SETTINGS.map((s) => [s.key, s]));

type StoredSetting = {
  _id: mongoose.Types.ObjectId | string;
  key: string;
  value: unknown;
  updatedBy?: mongoose.Types.ObjectId | string | null;
  updatedAt?: Date | string;
};

type StoredSettingDoc = StoredSetting & {
  value: unknown;
  updatedBy?: mongoose.Types.ObjectId | string | null;
  save: () => Promise<unknown>;
};

function valueFor(key: ApprovedSettingKey, stored: unknown): number {
  const def = settingByKey.get(key);
  if (typeof stored === "number" && Number.isFinite(stored)) return stored;
  return def?.defaultValue ?? 0;
}

export async function getSettingValue<T extends number = number>(key: ApprovedSettingKey): Promise<T> {
  const stored = await SystemSettingModel.findOne({ key }).lean<StoredSetting | null>();
  return valueFor(key, stored?.value) as T;
}

export async function getApprovedSettings() {
  const keys = APPROVED_SETTINGS.map((s) => s.key);
  const stored = await SystemSettingModel.find({ key: { $in: keys } }).lean<StoredSetting[]>();
  const byKey = new Map(stored.map((s) => [s.key, s]));

  return APPROVED_SETTINGS.map((def) => {
    const current = byKey.get(def.key);
    return {
      key: def.key,
      label: def.label,
      description: def.description,
      defaultValue: def.defaultValue,
      min: def.min,
      max: def.max,
      value: valueFor(def.key, current?.value),
      updatedAt: current?.updatedAt
        ? current.updatedAt instanceof Date
          ? current.updatedAt.toISOString()
          : current.updatedAt
        : null,
      updatedBy: current?.updatedBy ? String(current.updatedBy) : null,
    };
  });
}

export async function updateApprovedSettings(input: {
  settings: Partial<Record<ApprovedSettingKey, number>>;
  actor: AuditActor;
  requestId?: string;
}) {
  const updatedKeys: ApprovedSettingKey[] = [];

  for (const def of APPROVED_SETTINGS) {
    const nextValue = input.settings[def.key];
    if (nextValue === undefined) continue;

    const existing = await SystemSettingModel.findOne({ key: def.key });
    const doc = existing as unknown as StoredSettingDoc | null;
    const previousValue = valueFor(def.key, doc?.value);
    if (previousValue === nextValue && doc) continue;

    let settingId: string | mongoose.Types.ObjectId;
    if (doc) {
      doc.value = nextValue;
      doc.updatedBy = input.actor.id ? new mongoose.Types.ObjectId(input.actor.id) : null;
      await doc.save();
      settingId = doc._id;
    } else {
      const created = await SystemSettingModel.create({
        key: def.key,
        value: nextValue,
        updatedBy: input.actor.id ? new mongoose.Types.ObjectId(input.actor.id) : undefined,
      });
      settingId = created._id;
    }

    await writeAuditLog({
      actor: input.actor,
      action: "SYSTEM_SETTING_UPDATED",
      entityType: "system_setting",
      entityId: settingId,
      before: { key: def.key, value: previousValue },
      after: { key: def.key, value: nextValue },
      metadata: { key: def.key },
      requestId: input.requestId,
    });
    updatedKeys.push(def.key);
  }

  return {
    settings: await getApprovedSettings(),
    updatedKeys,
  };
}
