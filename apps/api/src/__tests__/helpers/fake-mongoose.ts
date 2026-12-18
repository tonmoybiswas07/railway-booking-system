import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import mongoose from "mongoose";
import { app } from "../../app";
import { hashSessionToken } from "../../lib/auth";
import { SessionModel } from "../../models/session.model";
import { UserModel } from "../../models/user.model";
import { BookingModel } from "../../models/booking.model";
import { PaymentModel } from "../../models/payment.model";
import { RefundModel } from "../../models/refund.model";
import { TicketModel } from "../../models/ticket.model";
import { WebhookEventModel } from "../../models/webhook-event.model";
import { SeatAllocationModel } from "../../models/seat-allocation.model";
import { PassengerModel } from "../../models/passenger.model";
import { ServiceOccurrenceModel } from "../../models/service-occurrence.model";
import { SeatModel } from "../../models/seat.model";
import { StationModel } from "../../models/station.model";
import { RouteModel } from "../../models/route.model";
import { TrainModel } from "../../models/train.model";
import { ScheduleModel } from "../../models/schedule.model";
import { CoachModel } from "../../models/coach.model";
import { AuditLogModel } from "../../models/audit-log.model";
import { SystemSettingModel } from "../../models/system-setting.model";

// ---------------------------------------------------------------------------
// Extended in-memory fake Mongoose store with transaction snapshot/rollback.
// Supports the route/service features exercised by the QA test suites without
// a local MongoDB replica set.
// ---------------------------------------------------------------------------

export type Rec = Record<string, unknown>;

export const STORE_KEYS = [
  "users",
  "sessions",
  "bookings",
  "payments",
  "refunds",
  "tickets",
  "webhookEvents",
  "allocations",
  "passengers",
  "occurrences",
  "coaches",
  "seats",
  "stations",
  "routes",
  "trains",
  "schedules",
  "auditLogs",
  "settings",
] as const;

export type StoreKey = (typeof STORE_KEYS)[number];

export const store: Record<StoreKey, Rec[]> = {
  users: [],
  sessions: [],
  bookings: [],
  payments: [],
  refunds: [],
  tickets: [],
  webhookEvents: [],
  allocations: [],
  passengers: [],
  occurrences: [],
  coaches: [],
  seats: [],
  stations: [],
  routes: [],
  trains: [],
  schedules: [],
  auditLogs: [],
  settings: [],
};

export function isOid(value: unknown): value is mongoose.Types.ObjectId {
  return (
    value instanceof mongoose.Types.ObjectId ||
    (typeof value === "object" &&
      value !== null &&
      (value as { _bsontype?: string })._bsontype === "ObjectId")
  );
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => cloneValue(item)) as unknown as T;
  if (value instanceof Date) return new Date(value.getTime()) as unknown as T;
  if (value === null || typeof value !== "object" || isOid(value)) return value;
  const out: Rec = {};
  for (const [key, item] of Object.entries(value as Rec)) out[key] = cloneValue(item);
  return out as T;
}

function eq(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined) return b === null || b === undefined;
  if (b === null || b === undefined) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (isOid(a) || isOid(b)) return String(a) === String(b);
  return a === b;
}

function toComparable(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.getTime();
  if (isOid(value)) return value.toString();
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  return String(value);
}

function cmp(a: unknown, b: unknown): number {
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === "number" && typeof b === "number") return a - b;
  const ca = toComparable(a);
  const cb = toComparable(b);
  if (ca === null && cb === null) return 0;
  if (ca === null) return -1;
  if (cb === null) return 1;
  if (typeof ca === "number" && typeof cb === "number") return ca - cb;
  return String(ca).localeCompare(String(cb));
}

function isOperatorObject(value: unknown): value is Rec {
  if (value === null || typeof value !== "object") return false;
  if (Array.isArray(value) || value instanceof Date || isOid(value)) return false;
  return Object.keys(value as Rec).some((key) => key.startsWith("$"));
}

/**
 * Resolves a (possibly dotted) field path into candidate values following
 * MongoDB multi-key semantics for arrays of primitives or embedded documents.
 */
function getPathValues(input: unknown, path: string): unknown[] {
  const parts = path.split(".");
  const walk = (value: unknown, index: number): unknown[] => {
    if (index === parts.length) {
      return Array.isArray(value) ? value : [value];
    }
    if (value === null || value === undefined) return [];
    if (Array.isArray(value)) {
      return value.flatMap((item) => walk(item, index));
    }
    if (typeof value !== "object") return [];
    const next = (value as Rec)[parts[index]];
    if (index === parts.length - 1 && Array.isArray(next)) return next;
    return walk(next, index + 1);
  };
  return walk(input, 0).filter((value) => value !== undefined);
}

function matches(record: Rec, filter: Rec): boolean {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === "$or") {
      const clauses = condition as Rec[];
      if (!clauses.some((clause) => matches(record, clause))) return false;
      continue;
    }
    if (key === "$and") {
      const clauses = condition as Rec[];
      if (!clauses.every((clause) => matches(record, clause))) return false;
      continue;
    }

    const values = getPathValues(record, key);

    if (isOperatorObject(condition)) {
      const options = condition.$options as string | undefined;
      for (const [op, operand] of Object.entries(condition)) {
        switch (op) {
          case "$in":
            if (!values.some((value) => (operand as unknown[]).some((item) => eq(value, item)))) {
              return false;
            }
            break;
          case "$nin":
            if (values.some((value) => (operand as unknown[]).some((item) => eq(value, item)))) {
              return false;
            }
            break;
          case "$ne":
            if (values.some((value) => eq(value, operand))) return false;
            break;
          case "$lt":
            if (!values.some((value) => cmp(value, operand) < 0)) return false;
            break;
          case "$lte":
            if (!values.some((value) => cmp(value, operand) <= 0)) return false;
            break;
          case "$gt":
            if (!values.some((value) => cmp(value, operand) > 0)) return false;
            break;
          case "$gte":
            if (!values.some((value) => cmp(value, operand) >= 0)) return false;
            break;
          case "$exists":
            if ((values.length > 0) !== Boolean(operand)) return false;
            break;
          case "$all": {
            const required = operand as unknown[];
            if (!required.every((item) => values.some((value) => eq(value, item)))) {
              return false;
            }
            break;
          }
          case "$regex": {
            const pattern = new RegExp(String(operand), options === "i" ? "i" : "");
            if (!values.some((value) => typeof value === "string" && pattern.test(value))) {
              return false;
            }
            break;
          }
          case "$options":
            break;
          default:
            throw new Error(`Unsupported query operator: ${op}`);
        }
      }
      continue;
    }

    if (condition instanceof RegExp) {
      if (!values.some((value) => typeof value === "string" && condition.test(value))) {
        return false;
      }
      continue;
    }
    if (!values.some((value) => eq(value, condition))) return false;
  }
  return true;
}

function setPath(record: Rec, path: string, value: unknown): void {
  const parts = path.split(".");
  let current: Rec = record;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    const next = current[part];
    if (next === null || typeof next !== "object") {
      current[part] = {};
    }
    current = current[part] as Rec;
  }
  current[parts[parts.length - 1]] = cloneValue(value);
}

function unsetPath(record: Rec, path: string): void {
  const parts = path.split(".");
  let current: Rec = record;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = current[parts[i]];
    if (next === null || typeof next !== "object") return;
    current = next as Rec;
  }
  delete current[parts[parts.length - 1]];
}

function applyUpdate(record: Rec, update: Rec): void {
  const hasOperator = Object.keys(update).some((key) => key.startsWith("$"));
  if (hasOperator) {
    for (const [key, value] of Object.entries(update)) {
      if (key === "$set" && value && typeof value === "object") {
        for (const [field, fieldValue] of Object.entries(value as Rec)) {
          if (field.startsWith("$")) continue;
          setPath(record, field, fieldValue);
        }
      } else if (key === "$inc" && value && typeof value === "object") {
        for (const [field, amount] of Object.entries(value as Rec)) {
          const current = record[field];
          record[field] = (typeof current === "number" ? current : 0) + Number(amount);
        }
      } else if (key === "$unset" && value && typeof value === "object") {
        for (const field of Object.keys(value as Rec)) unsetPath(record, field);
      }
    }
  } else {
    for (const [field, fieldValue] of Object.entries(update)) {
      if (field.startsWith("$")) continue;
      setPath(record, field, fieldValue);
    }
  }
  record.updatedAt = new Date();
}

type Doc = Rec & {
  save: (options?: unknown) => Promise<Doc>;
  toObject: () => Rec;
};

function makePlain(doc: Rec): Rec {
  const out: Rec = {};
  for (const [key, value] of Object.entries(doc)) {
    if (key === "save" || key === "toObject") continue;
    out[key] = value;
  }
  return out;
}

function makeDoc(record: Rec, backing: Rec = record): Doc {
  const doc: Rec = {
    ...cloneValue(record),
    save: async (): Promise<Doc> => {
      const plain = makePlain(doc);
      Object.assign(backing, cloneValue(plain));
      backing.updatedAt = new Date();
      doc.updatedAt = backing.updatedAt;
      return doc as Doc;
    },
    toObject: (): Rec => makePlain(doc),
  };
  return doc as Doc;
}

type FakeModel = { storeKey: StoreKey; unique?: string[][]; defaults?: Rec };

type QueryState = {
  filter: Rec;
  sort?: Rec;
  skipN?: number;
  limitN?: number;
  select?: string | Rec;
  lean: boolean;
  op: "find" | "findOne" | "findById" | "findOneAndUpdate" | "findByIdAndUpdate";
  id?: unknown;
  update?: Rec;
};

function projectRow(row: Rec, selection: string | Rec | undefined): Rec {
  if (!selection) return row;
  const include: string[] = [];
  const additive: string[] = [];
  const exclude: string[] = [];
  if (typeof selection === "string") {
    for (const token of selection.split(/\s+/).filter(Boolean)) {
      if (token.startsWith("-")) exclude.push(token.slice(1));
      else if (token.startsWith("+")) additive.push(token.slice(1));
      else include.push(token);
    }
  } else {
    for (const [field, flag] of Object.entries(selection)) {
      if (field.startsWith("+")) {
        if (flag) additive.push(field.slice(1));
      } else if (flag) {
        include.push(field);
      } else {
        exclude.push(field);
      }
    }
  }
  if (include.length > 0) {
    const out: Rec = {};
    const fields = include.includes("_id") ? [...include, ...additive] : ["_id", ...include, ...additive];
    for (const field of fields) {
      if (field in row) out[field] = row[field];
    }
    return out;
  }
  const out: Rec = { ...row };
  for (const field of exclude) delete out[field];
  return out;
}

function applyUpdateWithUniqueCheck(model: FakeModel, record: Rec, update: Rec): void {
  const before = cloneValue(record);
  applyUpdate(record, update);
  try {
    assertUnique(model, record);
  } catch (error) {
    for (const key of Object.keys(record)) delete record[key];
    Object.assign(record, before);
    throw error;
  }
}

function selectRecords(model: FakeModel, state: QueryState): Rec[] {
  const rows = store[model.storeKey];
  if (state.op === "findById") {
    const found = rows.find((row) => eq(row._id, state.id));
    return found ? [found] : [];
  }
  if (state.op === "findOneAndUpdate" || state.op === "findByIdAndUpdate") {
    const found =
      state.op === "findByIdAndUpdate"
        ? rows.find((row) => eq(row._id, state.id))
        : rows.find((row) => matches(row, state.filter));
    if (!found) return [];
    applyUpdateWithUniqueCheck(model, found, state.update ?? {});
    return [found];
  }
  return rows.filter((row) => matches(row, state.filter));
}

function sortRecords(rows: Rec[], sort?: Rec): Rec[] {
  if (!sort) return rows;
  const entries = Object.entries(sort);
  return [...rows].sort((a, b) => {
    for (const [field, dir] of entries) {
      const av = getPathValues(a, field)[0];
      const bv = getPathValues(b, field)[0];
      const result = cmp(av, bv);
      if (result !== 0) return (dir as number) < 0 ? -result : result;
    }
    return 0;
  });
}

function executeQuery(model: FakeModel, state: QueryState): unknown {
  let rows = selectRecords(model, state);
  if (state.op === "find") {
    rows = sortRecords(rows, state.sort);
    if (state.skipN) rows = rows.slice(state.skipN);
    if (state.limitN !== undefined) rows = rows.slice(0, state.limitN);
  } else {
    rows = rows.slice(0, 1);
  }
  const map = (row: Rec) => {
    const projected = projectRow(row, state.select);
    return state.lean ? cloneValue(projected) : makeDoc(projected, row);
  };
  if (state.op === "find") return rows.map(map);
  return rows.length > 0 ? map(rows[0]) : null;
}

class FakeQuery implements PromiseLike<unknown> {
  private readonly model: FakeModel;
  private readonly state: QueryState;

  constructor(model: FakeModel, state: QueryState) {
    this.model = model;
    this.state = state;
  }

  select(spec: string | Rec): this {
    this.state.select = spec;
    return this;
  }
  sort(spec: Rec): this {
    this.state.sort = spec;
    return this;
  }
  skip(n: number): this {
    this.state.skipN = n;
    return this;
  }
  limit(n: number): this {
    this.state.limitN = n;
    return this;
  }
  session(): this {
    return this;
  }
  populate(): this {
    return this;
  }
  lean(): this {
    this.state.lean = true;
    return this;
  }
  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve()
      .then(() => executeQuery(this.model, this.state))
      .then(onfulfilled, onrejected);
  }
}

function assertUnique(model: FakeModel, record: Rec): void {
  for (const fields of model.unique ?? []) {
    const active = fields.every((field) => record[field] !== undefined && record[field] !== null);
    if (!active) continue;
    const duplicate = store[model.storeKey].some(
      (existing) =>
        existing !== record &&
        fields.every((field) => existing[field] !== undefined && existing[field] !== null) &&
        fields.every((field) => eq(existing[field], record[field])),
    );
    if (duplicate) {
      throw Object.assign(new Error(`E11000 duplicate key error: ${model.storeKey}`), {
        code: 11000,
      });
    }
  }
}

function insertRecord(model: FakeModel, input: Rec): Rec {
  const now = new Date();
  const copy = cloneValue(input);
  for (const [field, value] of Object.entries(model.defaults ?? {})) {
    if (copy[field] === undefined) copy[field] = cloneValue(value);
  }
  const record: Rec = {
    ...copy,
    _id: copy._id ?? new mongoose.Types.ObjectId(),
    createdAt: copy.createdAt ?? now,
    updatedAt: copy.updatedAt ?? now,
  };
  assertUnique(model, record);
  store[model.storeKey].push(record);
  return record;
}

function aggregateRecords(rows: Rec[], pipeline: Rec[]): Rec[] {
  let current = rows;
  for (const stage of pipeline) {
    if (stage.$match && typeof stage.$match === "object") {
      current = current.filter((row) => matches(row, stage.$match as Rec));
    } else if (stage.$sort && typeof stage.$sort === "object") {
      current = sortRecords(current, stage.$sort as Rec);
    } else if (typeof stage.$skip === "number") {
      current = current.slice(stage.$skip);
    } else if (typeof stage.$limit === "number") {
      current = current.slice(0, stage.$limit);
    } else if (stage.$group && typeof stage.$group === "object") {
      const groupSpec = stage.$group as Rec;
      const idExpr = groupSpec._id;
      const groups = new Map<string, Rec>();
      for (const row of current) {
        let key: string;
        let idValue: unknown;
        if (typeof idExpr === "string" && idExpr.startsWith("$")) {
          idValue = getPathValues(row, idExpr.slice(1))[0];
          key = String(idValue ?? "null");
        } else {
          idValue = idExpr;
          key = JSON.stringify(idValue ?? null);
        }
        let group = groups.get(key);
        if (!group) {
          group = { _id: idValue };
          groups.set(key, group);
        }
        for (const [field, accumulator] of Object.entries(groupSpec)) {
          if (field === "_id") continue;
          if (accumulator && typeof accumulator === "object") {
            const acc = accumulator as Rec;
            if (acc.$sum !== undefined) {
              const add =
                typeof acc.$sum === "string" && acc.$sum.startsWith("$")
                  ? Number(getPathValues(row, acc.$sum.slice(1))[0] ?? 0)
                  : Number(acc.$sum);
              group[field] = Number(group[field] ?? 0) + (Number.isFinite(add) ? add : 0);
            }
          }
        }
      }
      current = [...groups.values()];
    }
  }
  return current;
}

function makeModelOps(model: FakeModel) {
  return {
    find: (filter: Rec = {}) => new FakeQuery(model, { filter, lean: false, op: "find" }),
    findOne: (filter: Rec = {}) => new FakeQuery(model, { filter, lean: false, op: "findOne" }),
    findById: (id: unknown) =>
      new FakeQuery(model, { filter: {}, id, lean: false, op: "findById" }),
    findOneAndUpdate: (filter: Rec, update: Rec) =>
      new FakeQuery(model, { filter, update, lean: false, op: "findOneAndUpdate" }),
    findByIdAndUpdate: (id: unknown, update: Rec) =>
      new FakeQuery(model, { filter: {}, id, update, lean: false, op: "findByIdAndUpdate" }),
    findByIdAndDelete: async (id: unknown) => {
      const rows = store[model.storeKey];
      const index = rows.findIndex((row) => eq(row._id, id));
      if (index < 0) return null;
      const [removed] = rows.splice(index, 1);
      return makeDoc(removed);
    },
    countDocuments: async (filter: Rec = {}) =>
      store[model.storeKey].filter((row) => matches(row, filter)).length,
    exists: async (filter: Rec = {}) => {
      const found = store[model.storeKey].find((row) => matches(row, filter));
      return found ? { _id: found._id } : null;
    },
    create: async (input: Rec | Rec[]) => {
      if (Array.isArray(input)) return input.map((doc) => makeDoc(insertRecord(model, doc)));
      return makeDoc(insertRecord(model, input));
    },
    insertMany: async (docs: Rec[]) => docs.map((doc) => makeDoc(insertRecord(model, doc))),
    updateOne: async (filter: Rec, update: Rec) => {
      const record = store[model.storeKey].find((row) => matches(row, filter));
      if (!record) return { matchedCount: 0, modifiedCount: 0 };
      applyUpdateWithUniqueCheck(model, record, update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    updateMany: async (filter: Rec, update: Rec) => {
      const records = store[model.storeKey].filter((row) => matches(row, filter));
      for (const record of records) applyUpdateWithUniqueCheck(model, record, update);
      return { matchedCount: records.length, modifiedCount: records.length };
    },
    deleteOne: async (filter: Rec) => {
      const rows = store[model.storeKey];
      const index = rows.findIndex((row) => matches(row, filter));
      if (index < 0) return { deletedCount: 0 };
      rows.splice(index, 1);
      return { deletedCount: 1 };
    },
    deleteMany: async (filter: Rec) => {
      const rows = store[model.storeKey];
      const keep = rows.filter((row) => !matches(row, filter));
      const deletedCount = rows.length - keep.length;
      store[model.storeKey] = keep;
      return { deletedCount };
    },
    aggregate: async (pipeline: Rec[]) => aggregateRecords(store[model.storeKey], pipeline),
  };
}

function restoreStoreSnapshot(snapshot: Record<StoreKey, Rec[]>): void {
  for (const key of STORE_KEYS) {
    const previousRows = snapshot[key];
    const currentById = new Map<string, Rec>();
    for (const row of store[key]) currentById.set(String(row._id), row);
    store[key] = previousRows.map((previous) => {
      const existing = currentById.get(String(previous._id));
      if (!existing) return cloneValue(previous);
      const restored = cloneValue(previous);
      for (const field of Object.keys(existing)) {
        if (!(field in restored)) delete existing[field];
      }
      Object.assign(existing, restored);
      return existing;
    });
  }
}

export function makeFakeSession() {
  const session = {
    inTransaction: false,
    withTransaction: async <T>(fn: () => Promise<T>): Promise<T> => {
      const snapshot = {} as Record<StoreKey, Rec[]>;
      for (const key of STORE_KEYS) snapshot[key] = store[key].map((row) => cloneValue(row));
      session.inTransaction = true;
      try {
        const result = await fn();
        session.inTransaction = false;
        return result;
      } catch (error) {
        restoreStoreSnapshot(snapshot);
        session.inTransaction = false;
        throw error;
      }
    },
    endSession: async () => undefined,
  };
  return session;
}

const patches: Array<{ target: Rec; key: string; original: unknown }> = [];

export function patch(target: object, key: string, value: unknown): void {
  const record = target as Rec;
  patches.push({ target: record, key, original: record[key] });
  record[key] = value;
}

function schemaDefaults(target: object): Rec {
  const schema = (target as { schema?: { paths?: Record<string, { options?: { default?: unknown } }> } }).schema;
  const defaults: Rec = {};
  if (!schema?.paths) return defaults;
  for (const [field, path] of Object.entries(schema.paths)) {
    if (field === "_id" || field === "__v" || field === "createdAt" || field === "updatedAt") continue;
    const def = path?.options?.default;
    if (def === undefined) continue;
    defaults[field] = typeof def === "function" ? (def as () => unknown)() : def;
  }
  return defaults;
}

function installModel(target: object, storeKey: StoreKey, unique?: string[][]): void {
  const defaults = schemaDefaults(target);
  const ops = makeModelOps({ storeKey, unique, defaults });
  for (const [key, value] of Object.entries(ops)) patch(target, key, value);
}

export function restorePatches(): void {
  for (const { target, key, original } of patches.reverse()) {
    target[key] = original;
  }
  patches.length = 0;
}

export function resetStore(): void {
  for (const key of STORE_KEYS) store[key] = [];
}

let installed = false;

export function installAllModels(): void {
  if (installed) return;
  installed = true;
  installModel(SessionModel, "sessions", [["tokenHash"]]);
  installModel(UserModel, "users", [["email"]]);
  installModel(BookingModel, "bookings", [["bookingRef"], ["userId", "idempotencyKey"]]);
  installModel(PaymentModel, "payments", [
    ["userId", "idempotencyKey"],
    ["provider", "providerOrderId"],
    ["provider", "providerPaymentId"],
    ["provider", "providerEventId"],
  ]);
  installModel(RefundModel, "refunds", [["bookingId"]]);
  installModel(TicketModel, "tickets", [["bookingId"], ["ticketRef"]]);
  installModel(WebhookEventModel, "webhookEvents", [["provider", "eventId"]]);
  installModel(SeatAllocationModel, "allocations");
  installModel(PassengerModel, "passengers");
  installModel(ServiceOccurrenceModel, "occurrences", [["scheduleId", "journeyDate"]]);
  installModel(SeatModel, "seats", [["seatKey"], ["occurrenceId", "coachCode", "seatNumber"]]);
  installModel(StationModel, "stations", [["code"]]);
  installModel(RouteModel, "routes", [["code"]]);
  installModel(TrainModel, "trains", [["trainNumber"]]);
  installModel(ScheduleModel, "schedules", [["scheduleCode"]]);
  installModel(CoachModel, "coaches", [["scheduleId", "coachCode", "occurrenceId"]]);
  installModel(AuditLogModel, "auditLogs");
  installModel(SystemSettingModel, "settings", [["key"]]);

  // Booking creation uses `new BookingModel(...).save({ session })`.
  const bookingModel = { storeKey: "bookings", unique: [["bookingRef"], ["userId", "idempotencyKey"]] } as FakeModel;
  patch(
    BookingModel.prototype,
    "save",
    async function save(this: Rec): Promise<Rec> {
      const raw = (this.toObject as () => Rec).call(this);
      const plain: Rec = {};
      for (const [key, value] of Object.entries(raw)) {
        if (key === "save" || key === "toObject" || key === "id") continue;
        plain[key] = value;
      }
      const existing = store.bookings.find((row) => eq(row._id, plain._id));
      if (existing) {
        Object.assign(existing, cloneValue(plain));
        existing.updatedAt = new Date();
        this.updatedAt = existing.updatedAt;
        return this;
      }
      const record = insertRecord(bookingModel, plain);
      this._id = record._id;
      this.createdAt = record.createdAt;
      this.updatedAt = record.updatedAt;
      return this;
    },
  );

  patch(mongoose, "startSession", async () => makeFakeSession());
}

export async function startTestServer(): Promise<{
  server: Server;
  baseUrl: string;
  stop: () => Promise<void>;
}> {
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  return {
    server,
    baseUrl,
    stop: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export type ApiResult = { status: number; json: Rec; headers: Headers };

export type ApiOptions = {
  method?: string;
  token?: string;
  cookie?: string;
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
};

export function createApi(baseUrl: string) {
  return async function api(path: string, options: ApiOptions = {}): Promise<ApiResult> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    if (options.cookie) headers.cookie = options.cookie;
    let body: string | undefined;
    if (options.rawBody !== undefined) {
      body = options.rawBody;
    } else if (options.body !== undefined) {
      headers["content-type"] = headers["content-type"] ?? "application/json";
      body = JSON.stringify(options.body);
    }
    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body,
    });
    const json = (await res.json().catch(() => ({}))) as Rec;
    return { status: res.status, json, headers: res.headers };
  };
}

export function dataOf<T = Rec>(json: Rec): T {
  return json.data as T;
}

export function errorCode(json: Rec): string | undefined {
  return (json.error as { code?: string } | undefined)?.code;
}

export function seedDefaultUsers(): {
  ownerId: string;
  otherId: string;
  adminId: string;
  superAdminId: string;
  tokens: { owner: string; other: string; admin: string; superAdmin: string };
} {
  const ownerId = new mongoose.Types.ObjectId().toString();
  const otherId = new mongoose.Types.ObjectId().toString();
  const adminId = new mongoose.Types.ObjectId().toString();
  const superAdminId = new mongoose.Types.ObjectId().toString();
  const now = new Date();
  const seedUser = (
    id: string,
    role: "passenger" | "admin" | "super_admin",
    name: string,
    email: string,
  ) => {
    store.users.push({
      _id: new mongoose.Types.ObjectId(id),
      name,
      email,
      phone: "01700000000",
      passwordHash: "$2b$12$fakehashfakehashfakehashfakehashfakehashfakehashfakeha",
      role,
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  };
  seedUser(ownerId, "passenger", "Amina Rahman", "amina@example.com");
  seedUser(otherId, "passenger", "Karim Ahmed", "karim@example.com");
  seedUser(adminId, "admin", "Station Admin", "admin@example.com");
  seedUser(superAdminId, "super_admin", "Super Admin", "super@example.com");

  const tokens = {
    owner: "owner-token",
    other: "other-token",
    admin: "admin-token",
    superAdmin: "super-token",
  };
  for (const [token, userId] of [
    [tokens.owner, ownerId],
    [tokens.other, otherId],
    [tokens.admin, adminId],
    [tokens.superAdmin, superAdminId],
  ] as const) {
    store.sessions.push({
      _id: new mongoose.Types.ObjectId(),
      userId: new mongoose.Types.ObjectId(userId),
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      createdAt: now,
      updatedAt: now,
    });
  }
  return { ownerId, otherId, adminId, superAdminId, tokens };
}
