import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import mongoose from "mongoose";
import { app } from "../app";
import { hashSessionToken } from "../lib/auth";
import { SessionModel } from "../models/session.model";
import { UserModel } from "../models/user.model";
import { BookingModel } from "../models/booking.model";
import { PaymentModel } from "../models/payment.model";
import { RefundModel } from "../models/refund.model";
import { TicketModel } from "../models/ticket.model";
import { WebhookEventModel } from "../models/webhook-event.model";
import { SeatAllocationModel } from "../models/seat-allocation.model";
import { PassengerModel } from "../models/passenger.model";
import { ServiceOccurrenceModel } from "../models/service-occurrence.model";
import { SeatModel } from "../models/seat.model";
import { StationModel } from "../models/station.model";
import { RouteModel } from "../models/route.model";
import { TrainModel } from "../models/train.model";
import { ScheduleModel } from "../models/schedule.model";
import { AuditLogModel } from "../models/audit-log.model";
import { SystemSettingModel } from "../models/system-setting.model";
import { evaluateCancellation, evaluateOperationalCancellation } from "../modules/bookings/booking.rules";
import { getSettingValue } from "../modules/settings/setting.service";

// ---------------------------------------------------------------------------
// In-memory fake Mongoose store with transaction snapshot/rollback and
// regex filtering. Mirrors the payment-flow harness so the real Express
// routes, RBAC middleware, services, audit logging and settings logic are
// exercised end to end without a local MongoDB replica set.
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;

const STORE_KEYS = [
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
  "seats",
  "stations",
  "routes",
  "trains",
  "schedules",
  "auditLogs",
  "settings",
] as const;

type StoreKey = (typeof STORE_KEYS)[number];

const store: Record<StoreKey, Rec[]> = {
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
  seats: [],
  stations: [],
  routes: [],
  trains: [],
  schedules: [],
  auditLogs: [],
  settings: [],
};

function isOid(value: unknown): value is mongoose.Types.ObjectId {
  return (
    value instanceof mongoose.Types.ObjectId ||
    (typeof value === "object" &&
      value !== null &&
      (value as { _bsontype?: string })._bsontype === "ObjectId")
  );
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => cloneValue(item)) as unknown as T;
  if (value === null || typeof value !== "object" || value instanceof Date || isOid(value)) {
    return value;
  }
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

function matches(record: Rec, filter: Rec): boolean {
  for (const [key, condition] of Object.entries(filter)) {
    if (key === "$or") {
      const clauses = condition as Rec[];
      if (!clauses.some((clause) => matches(record, clause))) return false;
      continue;
    }
    const value = record[key];
    if (isOperatorObject(condition)) {
      const options = condition.$options as string | undefined;
      for (const [op, operand] of Object.entries(condition)) {
        switch (op) {
          case "$in":
            if (!(operand as unknown[]).some((item) => eq(value, item))) return false;
            break;
          case "$nin":
            if ((operand as unknown[]).some((item) => eq(value, item))) return false;
            break;
          case "$ne":
            if (eq(value, operand)) return false;
            break;
          case "$lt":
            if (!(value !== undefined && cmp(value, operand) < 0)) return false;
            break;
          case "$lte":
            if (!(value !== undefined && cmp(value, operand) <= 0)) return false;
            break;
          case "$gt":
            if (!(value !== undefined && cmp(value, operand) > 0)) return false;
            break;
          case "$gte":
            if (!(value !== undefined && cmp(value, operand) >= 0)) return false;
            break;
          case "$exists":
            if ((value !== undefined) !== Boolean(operand)) return false;
            break;
          case "$regex": {
            const pattern = new RegExp(String(operand), options === "i" ? "i" : "");
            if (typeof value !== "string" || !pattern.test(value)) return false;
            break;
          }
          case "$options":
            break;
          default:
            throw new Error(`Unsupported query operator: ${op}`);
        }
      }
    } else if (!eq(value, condition)) {
      return false;
    }
  }
  return true;
}

function applyUpdate(record: Rec, update: Rec): void {
  const set = (update.$set as Rec | undefined) ?? update;
  for (const [key, value] of Object.entries(set)) {
    if (key.startsWith("$")) continue;
    record[key] = cloneValue(value);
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

function makeDoc(record: Rec): Doc {
  const doc: Rec = {
    ...cloneValue(record),
    save: async (): Promise<Doc> => {
      const plain = makePlain(doc);
      for (const key of Object.keys(record)) {
        if (!(key in plain)) delete record[key];
      }
      Object.assign(record, cloneValue(plain));
      record.updatedAt = new Date();
      doc.updatedAt = record.updatedAt;
      return doc as Doc;
    },
    toObject: (): Rec => makePlain(doc),
  };
  return doc as Doc;
}

type FakeModel = { storeKey: StoreKey; unique?: string[][] };

type QueryState = {
  filter: Rec;
  sort?: Rec;
  skipN?: number;
  limitN?: number;
  select?: string | Rec;
  lean: boolean;
  op: "find" | "findOne" | "findById" | "findOneAndUpdate";
  id?: unknown;
  update?: Rec;
};

function projectRow(row: Rec, selection: string | Rec | undefined): Rec {
  if (!selection) return row;
  const include: string[] = [];
  const exclude: string[] = [];
  if (typeof selection === "string") {
    for (const token of selection.split(/\s+/).filter(Boolean)) {
      if (token.startsWith("-")) exclude.push(token.slice(1));
      else if (token.startsWith("+")) include.push(token.slice(1));
      else include.push(token);
    }
  } else {
    for (const [field, flag] of Object.entries(selection)) {
      if (flag) include.push(field);
      else exclude.push(field);
    }
  }
  if (include.length > 0) {
    const out: Rec = {};
    const fields = include.includes("_id") ? include : ["_id", ...include];
    for (const field of fields) {
      if (field in row) out[field] = row[field];
    }
    return out;
  }
  const out: Rec = { ...row };
  for (const field of exclude) delete out[field];
  return out;
}

function selectRecords(model: FakeModel, state: QueryState): Rec[] {
  const rows = store[model.storeKey];
  if (state.op === "findById") {
    const found = rows.find((row) => eq(row._id, state.id));
    return found ? [found] : [];
  }
  if (state.op === "findOneAndUpdate") {
    const found = rows.find((row) => matches(row, state.filter));
    if (!found) return [];
    applyUpdate(found, state.update ?? {});
    return [found];
  }
  return rows.filter((row) => matches(row, state.filter));
}

function sortRecords(rows: Rec[], sort?: Rec): Rec[] {
  if (!sort) return rows;
  const entries = Object.entries(sort);
  return [...rows].sort((a, b) => {
    for (const [field, dir] of entries) {
      const result = cmp(a[field], b[field]);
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
    return state.lean ? cloneValue(projected) : makeDoc(projected);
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
    const active = fields.every(
      (field) => record[field] !== undefined && record[field] !== null,
    );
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

function makeModelOps(model: FakeModel) {
  return {
    find: (filter: Rec = {}) =>
      new FakeQuery(model, { filter, lean: false, op: "find" }),
    findOne: (filter: Rec = {}) =>
      new FakeQuery(model, { filter, lean: false, op: "findOne" }),
    findById: (id: unknown) =>
      new FakeQuery(model, { filter: {}, id, lean: false, op: "findById" }),
    findOneAndUpdate: (filter: Rec, update: Rec) =>
      new FakeQuery(model, { filter, update, lean: false, op: "findOneAndUpdate" }),
    countDocuments: async (filter: Rec = {}) =>
      store[model.storeKey].filter((row) => matches(row, filter)).length,
    create: async (input: Rec | Rec[]) => {
      if (Array.isArray(input)) return input.map((doc) => makeDoc(insertRecord(model, doc)));
      return makeDoc(insertRecord(model, input));
    },
    insertMany: async (docs: Rec[]) => docs.map((doc) => makeDoc(insertRecord(model, doc))),
    updateOne: async (filter: Rec, update: Rec) => {
      const record = store[model.storeKey].find((row) => matches(row, filter));
      if (!record) return { matchedCount: 0, modifiedCount: 0 };
      applyUpdate(record, update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    updateMany: async (filter: Rec, update: Rec) => {
      const records = store[model.storeKey].filter((row) => matches(row, filter));
      for (const record of records) applyUpdate(record, update);
      return { matchedCount: records.length, modifiedCount: records.length };
    },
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

function makeFakeSession() {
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

function patch(target: object, key: string, value: unknown): void {
  const record = target as Rec;
  patches.push({ target: record, key, original: record[key] });
  record[key] = value;
}

function installModel(target: object, storeKey: StoreKey, unique?: string[][]): void {
  const ops = makeModelOps({ storeKey, unique });
  for (const [key, value] of Object.entries(ops)) patch(target, key, value);
}

let server: Server;
let baseUrl = "";

const OWNER_ID = "507f1f77bcf86cd799439011";
const OTHER_ID = "507f1f77bcf86cd799439012";
const ADMIN_ID = "507f1f77bcf86cd799439013";
const SUPER_ADMIN_ID = "507f1f77bcf86cd799439014";

const oid = (suffix: string) => new mongoose.Types.ObjectId(`507f1f77bcf86cd79943${suffix}`);

const IDS = {
  occurrence: oid("2001"),
  route: oid("2002"),
  train: oid("2003"),
  schedule: oid("2004"),
  fromStation: oid("2005"),
  toStation: oid("2006"),
  seat1: oid("2007"),
  seat2: oid("2008"),
};

let world: { journeyDate: string; departureAt: Date; arrivalAt: Date };

function seedBaseWorld(): void {
  for (const key of STORE_KEYS) store[key] = [];
  const now = Date.now();
  world = {
    departureAt: new Date(now + 3 * 24 * 60 * 60 * 1000),
    arrivalAt: new Date(now + 3 * 24 * 60 * 60 * 1000 + 5 * 60 * 60 * 1000),
    journeyDate: "",
  };
  world.journeyDate = world.departureAt.toISOString().slice(0, 10);

  const createdAt = new Date(now);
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
      createdAt,
      updatedAt: createdAt,
      lastLoginAt: createdAt,
    });
  };
  seedUser(OWNER_ID, "passenger", "Amina Rahman", "amina@example.com");
  seedUser(OTHER_ID, "passenger", "Karim Ahmed", "karim@example.com");
  seedUser(ADMIN_ID, "admin", "Station Admin", "admin@example.com");
  seedUser(SUPER_ADMIN_ID, "super_admin", "Super Admin", "super@example.com");

  const sessions: Array<[string, string]> = [
    ["owner-token", OWNER_ID],
    ["other-token", OTHER_ID],
    ["admin-token", ADMIN_ID],
    ["super-token", SUPER_ADMIN_ID],
  ];
  for (const [token, userId] of sessions) {
    store.sessions.push({
      _id: new mongoose.Types.ObjectId(),
      userId: new mongoose.Types.ObjectId(userId),
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(now + 7 * 24 * 60 * 60 * 1000),
      createdAt,
      updatedAt: createdAt,
    });
  }

  store.occurrences.push({
    _id: IDS.occurrence,
    scheduleId: IDS.schedule,
    trainId: IDS.train,
    routeId: IDS.route,
    journeyDate: world.journeyDate,
    status: "scheduled",
    departureAt: world.departureAt,
    arrivalAt: world.arrivalAt,
    createdAt,
    updatedAt: createdAt,
  });
  store.routes.push({
    _id: IDS.route,
    code: "R-DHK-CTG",
    name: "Dhaka - Chattogram",
    isActive: true,
    stops: [
      {
        stationId: IDS.fromStation,
        stopOrder: 1,
        arrivalOffsetMinutes: null,
        departureOffsetMinutes: 0,
        dayOffset: 0,
      },
      {
        stationId: IDS.toStation,
        stopOrder: 2,
        arrivalOffsetMinutes: 120,
        departureOffsetMinutes: null,
        dayOffset: 0,
      },
    ],
    createdAt,
    updatedAt: createdAt,
  });
  store.trains.push({
    _id: IDS.train,
    trainNumber: "701",
    name: "Suborno Express",
    isActive: true,
    createdAt,
    updatedAt: createdAt,
  });
  store.schedules.push({
    _id: IDS.schedule,
    trainId: IDS.train,
    routeId: IDS.route,
    scheduleCode: "SCH-701",
    departureTime: "08:00",
    arrivalTime: "13:00",
    operatingDays: [1, 2, 3, 4, 5, 6, 7],
    status: "active",
    coachTemplate: [],
    createdAt,
    updatedAt: createdAt,
  });
  store.stations.push(
    { _id: IDS.fromStation, code: "DHA", name: "Dhaka", isActive: true, createdAt, updatedAt: createdAt },
    { _id: IDS.toStation, code: "CTG", name: "Chattogram", isActive: true, createdAt, updatedAt: createdAt },
  );
  store.seats.push(
    {
      _id: IDS.seat1,
      occurrenceId: IDS.occurrence,
      coachCode: "A1",
      seatNumber: "12",
      classCode: "AC_B",
      isActive: true,
    },
    {
      _id: IDS.seat2,
      occurrenceId: IDS.occurrence,
      coachCode: "A1",
      seatNumber: "13",
      classCode: "AC_B",
      isActive: true,
    },
  );
}

function seedBooking(overrides: Rec = {}): Rec {
  const now = new Date();
  const record: Rec = {
    _id: new mongoose.Types.ObjectId(),
    bookingRef: `RL-20261218-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    userId: new mongoose.Types.ObjectId(OWNER_ID),
    occurrenceId: IDS.occurrence,
    scheduleId: IDS.schedule,
    fromStationId: IDS.fromStation,
    toStationId: IDS.toStation,
    fromStopOrder: 1,
    toStopOrder: 2,
    journeyDate: world.journeyDate,
    seatIds: [IDS.seat1],
    totalAmountMinor: 400,
    currency: "BDT",
    status: "pending_payment",
    paymentStatus: "unpaid",
    refundStatus: "not_requested",
    holdExpiresAt: new Date(now.getTime() + 10 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  store.bookings.push(record);
  return record;
}

function seedAllocation(booking: Rec, overrides: Rec = {}): Rec {
  const record: Rec = {
    _id: new mongoose.Types.ObjectId(),
    occurrenceId: booking.occurrenceId,
    seatId: (booking.seatIds as mongoose.Types.ObjectId[])[0] ?? IDS.seat1,
    bookingId: booking._id,
    userId: booking.userId,
    fromStationId: booking.fromStationId,
    toStationId: booking.toStationId,
    fromStopOrder: booking.fromStopOrder,
    toStopOrder: booking.toStopOrder,
    status: booking.status === "confirmed" ? "confirmed" : "held",
    holdExpiresAt: booking.holdExpiresAt,
    idempotencyKey: `alloc-${crypto.randomBytes(4).toString("hex")}`,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  store.allocations.push(record);
  return record;
}

function seedPayment(booking: Rec, overrides: Rec = {}): Rec {
  const record: Rec = {
    _id: new mongoose.Types.ObjectId(),
    bookingId: booking._id,
    userId: booking.userId,
    provider: "test",
    providerOrderId: `PAY-20261218-${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
    amount: booking.totalAmountMinor,
    currency: booking.currency,
    status: "initiated",
    idempotencyKey: `pay-${crypto.randomBytes(6).toString("hex")}`,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  store.payments.push(record);
  return record;
}

function seedPassenger(booking: Rec, overrides: Rec = {}): Rec {
  const record: Rec = {
    _id: new mongoose.Types.ObjectId(),
    bookingId: booking._id,
    userId: booking.userId,
    fullName: "Amina Rahman",
    phone: "01700000000",
    age: 30,
    gender: "female",
    seatId: (booking.seatIds as mongoose.Types.ObjectId[])[0],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  store.passengers.push(record);
  return record;
}

function seedTicket(booking: Rec, overrides: Rec = {}): Rec {
  const record: Rec = {
    _id: new mongoose.Types.ObjectId(),
    ticketRef: `TKT-20261218-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
    bookingId: booking._id,
    userId: booking.userId,
    occurrenceId: booking.occurrenceId,
    qrTokenHash: crypto.createHash("sha256").update("qr-placeholder").digest("hex"),
    status: "active",
    issuedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  store.tickets.push(record);
  return record;
}

function seedRefund(booking: Rec, payment: Rec | null, overrides: Rec = {}): Rec {
  const record: Rec = {
    _id: new mongoose.Types.ObjectId(),
    bookingId: booking._id,
    paymentId: payment ? payment._id : null,
    userId: booking.userId,
    amount: payment?.amount ?? booking.totalAmountMinor,
    currency: payment?.currency ?? booking.currency,
    status: "requested",
    reason: "Booking cancelled before departure",
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  store.refunds.push(record);
  return record;
}

function seedConfirmedBooking(overrides: Rec = {}): {
  booking: Rec;
  allocation: Rec;
  payment: Rec;
} {
  const booking = seedBooking({
    status: "confirmed",
    paymentStatus: "paid",
    confirmedAt: new Date(),
    ...overrides,
  });
  const allocation = seedAllocation(booking, { status: "confirmed" });
  const payment = seedPayment(booking, {
    status: "paid",
    verifiedAt: new Date(),
    providerPaymentId: `PROVPAY-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    providerEventId: `evt_${crypto.randomBytes(4).toString("hex")}`,
  });
  return { booking, allocation, payment };
}

function seedAuditLog(overrides: Rec = {}): Rec {
  const record: Rec = {
    _id: new mongoose.Types.ObjectId(),
    actorUserId: new mongoose.Types.ObjectId(ADMIN_ID),
    actorRole: "admin",
    action: "SEEDED_ACTION",
    entityType: "user",
    entityId: new mongoose.Types.ObjectId(OWNER_ID),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  store.auditLogs.push(record);
  return record;
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

type ApiResult = { status: number; json: Rec };

async function api(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = {
    ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
    ...(options.headers ?? {}),
  };
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as Rec;
  return { status: res.status, json };
}

function dataOf<T = Rec>(json: Rec): T {
  return json.data as T;
}

function errorCode(json: Rec): string | undefined {
  return (json.error as { code?: string } | undefined)?.code;
}

before(async () => {
  installModel(SessionModel, "sessions");
  installModel(UserModel, "users", [["email"]]);
  installModel(BookingModel, "bookings", [["bookingRef"]]);
  installModel(PaymentModel, "payments", [["userId", "idempotencyKey"]]);
  installModel(RefundModel, "refunds", [["bookingId"]]);
  installModel(TicketModel, "tickets", [["bookingId"]]);
  installModel(WebhookEventModel, "webhookEvents", [["provider", "eventId"]]);
  installModel(SeatAllocationModel, "allocations");
  installModel(PassengerModel, "passengers");
  installModel(ServiceOccurrenceModel, "occurrences");
  installModel(SeatModel, "seats");
  installModel(StationModel, "stations");
  installModel(RouteModel, "routes");
  installModel(TrainModel, "trains");
  installModel(ScheduleModel, "schedules");
  installModel(AuditLogModel, "auditLogs");
  installModel(SystemSettingModel, "settings", [["key"]]);
  patch(mongoose, "startSession", async () => makeFakeSession());

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
  for (const { target, key, original } of patches.reverse()) {
    target[key] = original;
  }
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

beforeEach(() => {
  seedBaseWorld();
});

// ---------------------------------------------------------------------------
// Access control / role boundaries
// ---------------------------------------------------------------------------

test("admin and super-admin endpoints enforce authentication and RBAC boundaries", async () => {
  const adminRoutes = [
    "/admin/dashboard/summary",
    "/admin/bookings",
    "/admin/payments",
    "/admin/passengers",
  ];
  for (const path of adminRoutes) {
    const unauth = await api(path);
    assert.equal(unauth.status, 401, `${path} should require auth`);
    const asPassenger = await api(path, { token: "owner-token" });
    assert.equal(asPassenger.status, 403, `${path} should reject passengers`);
    const asAdmin = await api(path, { token: "admin-token" });
    assert.equal(asAdmin.status, 200, `${path} should allow admin`);
    const asSuper = await api(path, { token: "super-token" });
    assert.equal(asSuper.status, 200, `${path} should allow super_admin`);
  }

  const superOnlyRoutes = ["/admin/audit-logs", "/admin/settings"];
  for (const path of superOnlyRoutes) {
    const unauth = await api(path);
    assert.equal(unauth.status, 401);
    const asPassenger = await api(path, { token: "owner-token" });
    assert.equal(asPassenger.status, 403);
    const asAdmin = await api(path, { token: "admin-token" });
    assert.equal(asAdmin.status, 403, `${path} must be super_admin only`);
    const asSuper = await api(path, { token: "super-token" });
    assert.equal(asSuper.status, 200);
  }

  // Admin user management endpoints also enforce auth/roles.
  const adminUsersUnauth = await api("/admin/users");
  assert.equal(adminUsersUnauth.status, 401);
  const adminUsersPassenger = await api("/admin/users", { token: "owner-token" });
  assert.equal(adminUsersPassenger.status, 403);

  // Super-admin mutations reject regular admins and passengers.
  for (const [method, path, body] of [
    ["POST", "/admin/users/admins", { name: "New Admin", email: "new-admin@example.com", password: "Password123" }],
    ["PATCH", `/admin/users/${OWNER_ID}/role`, { role: "admin" }],
  ] as const) {
    const asPassenger = await api(path, { method, token: "owner-token", body });
    assert.equal(asPassenger.status, 403);
    const asAdmin = await api(path, { method, token: "admin-token", body });
    assert.equal(asAdmin.status, 403, `${method} ${path} must be super_admin only`);
  }
});

// ---------------------------------------------------------------------------
// Super-admin account, role and privilege-escalation protections
// ---------------------------------------------------------------------------

test("super_admin can create admin accounts with safe response and audit trail", async () => {
  const create = await api("/admin/users/admins", {
    method: "POST",
    token: "super-token",
    headers: { "x-request-id": "req-create-admin" },
    body: {
      name: "Operations Admin",
      email: "ops-admin@example.com",
      phone: "01722222222",
      password: "StrongPass123",
    },
  });
  assert.equal(create.status, 201);
  const created = dataOf<{ user: Rec }>(create.json).user;
  assert.equal(created.role, "admin");
  assert.equal(created.status, "active");
  assert.equal(created.email, "ops-admin@example.com");
  assert.equal("passwordHash" in created, false);
  assert.equal("password" in created, false);
  assert.equal(JSON.stringify(create.json).includes("StrongPass123"), false);

  const stored = store.users.find((u) => u._id?.toString() === created.id);
  assert.ok(stored);
  assert.equal(stored!.role, "admin");
  assert.notEqual(stored!.passwordHash, "StrongPass123");

  const audit = store.auditLogs.find((entry) => entry.action === "ADMIN_ACCOUNT_CREATED");
  assert.ok(audit);
  assert.equal(audit!.actorRole, "super_admin");
  assert.equal(audit!.actorUserId?.toString(), SUPER_ADMIN_ID);
  assert.equal(audit!.entityId?.toString(), created.id);
  assert.equal(audit!.requestId, "req-create-admin");
  assert.equal((audit!.after as Rec).role, "admin");
  assert.equal(JSON.stringify(audit).includes("passwordHash"), false);

  const duplicate = await api("/admin/users/admins", {
    method: "POST",
    token: "super-token",
    body: {
      name: "Another Admin",
      email: "ops-admin@example.com",
      password: "StrongPass123",
    },
  });
  assert.equal(duplicate.status, 409);

  const invalid = await api("/admin/users/admins", {
    method: "POST",
    token: "super-token",
    body: { name: "X", email: "not-an-email", password: "short" },
  });
  assert.equal(invalid.status, 400);
  assert.equal(errorCode(invalid.json), "VALIDATION_ERROR");

  // Extra privilege fields are rejected by strict validation.
  const escalation = await api("/admin/users/admins", {
    method: "POST",
    token: "super-token",
    body: {
      name: "Escalation Attempt",
      email: "escalate@example.com",
      password: "StrongPass123",
      role: "super_admin",
    },
  });
  assert.equal(escalation.status, 400);
  assert.equal(store.users.some((u) => u.email === "escalate@example.com"), false);
});

test("admin user APIs are scoped to passengers for admin actors", async () => {
  const adminList = await api("/admin/users", { token: "admin-token" });
  assert.equal(adminList.status, 200);
  const adminVisible = dataOf<Rec[]>(adminList.json);
  assert.equal(adminVisible.length, 2);
  assert.ok(adminVisible.every((u) => u.role === "passenger"));
  assert.equal(adminVisible.some((u) => u.email === "admin@example.com"), false);
  assert.equal(adminVisible.some((u) => u.email === "super@example.com"), false);
  assert.equal(JSON.stringify(adminList.json).includes("passwordHash"), false);

  const adminRoleFilter = await api("/admin/users?role=admin", { token: "admin-token" });
  assert.equal(adminRoleFilter.status, 403);
  const adminSuperFilter = await api("/admin/users?role=super_admin", { token: "admin-token" });
  assert.equal(adminSuperFilter.status, 403);

  const superList = await api("/admin/users", { token: "super-token" });
  assert.equal(superList.status, 200);
  assert.equal(dataOf<Rec[]>(superList.json).length, 4);
  const superAdminsOnly = await api("/admin/users?role=admin", { token: "super-token" });
  assert.equal(superAdminsOnly.status, 200);
  const admins = dataOf<Rec[]>(superAdminsOnly.json);
  assert.equal(admins.length, 1);
  assert.equal(admins[0].email, "admin@example.com");

  // Admin can view/update passengers but not admin/super_admin accounts.
  const adminViewAdmin = await api(`/admin/users/${ADMIN_ID}`, { token: "admin-token" });
  assert.equal(adminViewAdmin.status, 403);
  const adminViewSuper = await api(`/admin/users/${SUPER_ADMIN_ID}`, { token: "admin-token" });
  assert.equal(adminViewSuper.status, 403);
  const adminViewPassenger = await api(`/admin/users/${OWNER_ID}`, { token: "admin-token" });
  assert.equal(adminViewPassenger.status, 200);
  assert.equal(dataOf<{ user: Rec }>(adminViewPassenger.json).user.role, "passenger");

  const adminPatchAdmin = await api(`/admin/users/${ADMIN_ID}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "inactive" },
  });
  assert.equal(adminPatchAdmin.status, 403);
  const adminPatchSuper = await api(`/admin/users/${SUPER_ADMIN_ID}`, {
    method: "PATCH",
    token: "admin-token",
    body: { name: "Hacked" },
  });
  assert.equal(adminPatchSuper.status, 403);
  assert.equal(store.users.find((u) => u._id?.toString() === SUPER_ADMIN_ID)!.name, "Super Admin");

  const adminPatchPassenger = await api(`/admin/users/${OWNER_ID}`, {
    method: "PATCH",
    token: "admin-token",
    body: { name: "Amina Support" },
  });
  assert.equal(adminPatchPassenger.status, 200);
  assert.equal(dataOf<{ user: Rec }>(adminPatchPassenger.json).user.name, "Amina Support");
});

test("role changes and status updates are protected, audited and avoid privilege escalation", async () => {
  // Role schema cannot assign super_admin; self-role changes are rejected.
  const promoteSuper = await api(`/admin/users/${OWNER_ID}/role`, {
    method: "PATCH",
    token: "super-token",
    body: { role: "super_admin" },
  });
  assert.equal(promoteSuper.status, 400);
  assert.equal(store.users.find((u) => u._id?.toString() === OWNER_ID)!.role, "passenger");

  // Last active super_admin cannot be demoted or deactivated.
  const demoteLastSuper = await api(`/admin/users/${SUPER_ADMIN_ID}/role`, {
    method: "PATCH",
    token: "super-token",
    body: { role: "admin" },
  });
  assert.equal(demoteLastSuper.status, 409);
  assert.equal(errorCode(demoteLastSuper.json), "CONFLICT");
  assert.equal(store.users.find((u) => u._id?.toString() === SUPER_ADMIN_ID)!.role, "super_admin");

  const deactivateLastSuper = await api(`/admin/users/${SUPER_ADMIN_ID}`, {
    method: "PATCH",
    token: "super-token",
    body: { status: "inactive" },
  });
  assert.equal(deactivateLastSuper.status, 409);
  assert.equal(store.users.find((u) => u._id?.toString() === SUPER_ADMIN_ID)!.status, "active");

  // Assign admin role to a passenger; sessions are revoked and action audited.
  const assignAdmin = await api(`/admin/users/${OWNER_ID}/role`, {
    method: "PATCH",
    token: "super-token",
    headers: { "x-request-id": "req-role-change" },
    body: { role: "admin" },
  });
  assert.equal(assignAdmin.status, 200);
  assert.equal(dataOf<{ user: Rec }>(assignAdmin.json).user.role, "admin");
  const ownerSession = store.sessions.find((s) => s.userId?.toString() === OWNER_ID);
  assert.ok(ownerSession!.revokedAt instanceof Date);
  const roleAudit = store.auditLogs.find((a) => a.action === "ADMIN_ROLE_CHANGED");
  assert.ok(roleAudit);
  assert.equal(roleAudit!.actorRole, "super_admin");
  assert.equal((roleAudit!.before as Rec).role, "passenger");
  assert.equal((roleAudit!.after as Rec).role, "admin");
  assert.equal(roleAudit!.requestId, "req-role-change");

  // Revoked passenger session no longer authenticates.
  const withRevokedToken = await api("/users/me", { token: "owner-token" });
  assert.equal(withRevokedToken.status, 401);

  // Revoke admin role back to passenger.
  const revokeAdmin = await api(`/admin/users/${OWNER_ID}/role`, {
    method: "PATCH",
    token: "super-token",
    body: { role: "passenger" },
  });
  assert.equal(revokeAdmin.status, 200);
  assert.equal(store.users.find((u) => u._id?.toString() === OWNER_ID)!.role, "passenger");

  // Super-admin can deactivate an admin account and revoke its sessions.
  const updateAdmin = await api(`/admin/users/${ADMIN_ID}`, {
    method: "PATCH",
    token: "super-token",
    body: { status: "inactive", phone: "01799999999" },
  });
  assert.equal(updateAdmin.status, 200);
  assert.equal(dataOf<{ user: Rec }>(updateAdmin.json).user.status, "inactive");
  const adminSession = store.sessions.find((s) => s.userId?.toString() === ADMIN_ID);
  assert.ok(adminSession!.revokedAt instanceof Date);
  const statusAudit = store.auditLogs.find((a) => a.action === "ADMIN_ACCOUNT_STATUS_CHANGED");
  assert.ok(statusAudit);
  assert.equal((statusAudit!.before as Rec).status, "active");
  assert.equal((statusAudit!.after as Rec).status, "inactive");
  assert.equal((statusAudit!.metadata as Rec).statusChanged, true);

  // Role/status/role fields are rejected via profile patch payload.
  const forbiddenFields = await api(`/admin/users/${OWNER_ID}`, {
    method: "PATCH",
    token: "super-token",
    body: { role: "super_admin" },
  });
  assert.equal(forbiddenFields.status, 400);

  // Invalid/missing ids behave consistently.
  const badId = await api("/admin/users/not-an-id", { token: "super-token" });
  assert.equal(badId.status, 400);
  const missing = await api(`/admin/users/${new mongoose.Types.ObjectId().toString()}`, {
    token: "super-token",
  });
  assert.equal(missing.status, 404);
});

// ---------------------------------------------------------------------------
// Admin booking management
// ---------------------------------------------------------------------------

test("admin booking list supports filters/search/detail and customer context", async () => {
  const confirmed = seedConfirmedBooking();
  seedTicket(confirmed.booking);
  seedPassenger(confirmed.booking);
  const otherBooking = seedBooking({
    userId: new mongoose.Types.ObjectId(OTHER_ID),
    bookingRef: "RL-OTHER-0001",
    status: "pending_payment",
    journeyDate: "2027-01-01",
  });

  const asPassenger = await api("/admin/bookings", { token: "owner-token" });
  assert.equal(asPassenger.status, 403);

  const list = await api("/admin/bookings?page=1&limit=10", { token: "admin-token" });
  assert.equal(list.status, 200);
  const rows = dataOf<Rec[]>(list.json);
  assert.equal(rows.length, 2);
  assert.deepEqual(list.json.meta, { page: 1, limit: 10, total: 2, totalPages: 1 });
  const confirmedRow = rows.find((row) => row.bookingRef === confirmed.booking.bookingRef)!;
  assert.ok(confirmedRow);
  assert.equal((confirmedRow.customer as Rec).name, "Amina Rahman");
  assert.equal((confirmedRow.customer as Rec).email, "amina@example.com");
  assert.equal((confirmedRow.customer as Rec).id, OWNER_ID);
  assert.equal(confirmedRow.bookingRef, confirmed.booking.bookingRef);
  assert.equal((confirmedRow.seats as Rec[]).length, 1);

  // Status, journeyDate, userId filters.
  const byStatus = await api("/admin/bookings?status=confirmed", { token: "admin-token" });
  assert.equal(byStatus.status, 200);
  assert.equal(dataOf<Rec[]>(byStatus.json).length, 1);
  assert.equal(dataOf<Rec[]>(byStatus.json)[0].bookingRef, confirmed.booking.bookingRef);

  const byDate = await api(`/admin/bookings?journeyDate=${world.journeyDate}`, {
    token: "admin-token",
  });
  assert.equal(byDate.status, 200);
  assert.equal(dataOf<Rec[]>(byDate.json).length, 1);

  const byDateEmpty = await api("/admin/bookings?journeyDate=2030-01-01", {
    token: "admin-token",
  });
  assert.equal(byDateEmpty.status, 200);
  assert.equal(dataOf<Rec[]>(byDateEmpty.json).length, 0);

  const byUser = await api(`/admin/bookings?userId=${OTHER_ID}`, { token: "admin-token" });
  assert.equal(byUser.status, 200);
  const otherRows = dataOf<Rec[]>(byUser.json);
  assert.equal(otherRows.length, 1);
  assert.equal(otherRows[0]._id, String(otherBooking._id));
  assert.equal(otherRows[0].bookingRef, otherBooking.bookingRef);

  // trainId / occurrenceId filters.
  const byTrain = await api(`/admin/bookings?trainId=${IDS.train.toString()}`, {
    token: "admin-token",
  });
  assert.equal(byTrain.status, 200);
  assert.equal(dataOf<Rec[]>(byTrain.json).length, 2);

  const byOccurrence = await api(
    `/admin/bookings?occurrenceId=${IDS.occurrence.toString()}`,
    { token: "admin-token" },
  );
  assert.equal(byOccurrence.status, 200);
  assert.equal(dataOf<Rec[]>(byOccurrence.json).length, 2);

  const trainMismatch = await api(
    `/admin/bookings?trainId=${IDS.train.toString()}&occurrenceId=${new mongoose.Types.ObjectId().toString()}`,
    { token: "admin-token" },
  );
  assert.equal(trainMismatch.status, 200);
  assert.equal(dataOf<Rec[]>(trainMismatch.json).length, 0);

  // Free-text search matches booking reference and customer fields.
  const byRef = await api(
    `/admin/bookings?q=${encodeURIComponent(String(confirmed.booking.bookingRef).slice(0, 8))}`,
    { token: "admin-token" },
  );
  assert.equal(byRef.status, 200);
  assert.equal(dataOf<Rec[]>(byRef.json).length, 1);

  const byCustomer = await api("/admin/bookings?q=Karim", { token: "admin-token" });
  assert.equal(byCustomer.status, 200);
  assert.equal(dataOf<Rec[]>(byCustomer.json).length, 1);
  assert.equal(dataOf<Rec[]>(byCustomer.json)[0].bookingRef, otherBooking.bookingRef);

  // Validation errors.
  for (const query of [
    "status=bogus",
    "journeyDate=18-12-2026",
    "trainId=bad",
    "userId=bad",
    "occurrenceId=bad",
    "page=0",
  ]) {
    const invalid = await api(`/admin/bookings?${query}`, { token: "admin-token" });
    assert.equal(invalid.status, 400, `query ${query} should be rejected`);
  }

  // Detail includes booking, customer, passengers, allocations, seats, ticket, refund.
  const detail = await api(`/admin/bookings/${String(confirmed.booking._id)}`, {
    token: "admin-token",
  });
  assert.equal(detail.status, 200);
  const detailData = dataOf<Rec>(detail.json);
  assert.equal((detailData.booking as Rec).bookingRef, confirmed.booking.bookingRef);
  assert.equal((detailData.customer as Rec).email, "amina@example.com");
  assert.equal((detailData.passengers as Rec[]).length, 1);
  assert.equal((detailData.allocations as Rec[]).length, 1);
  assert.equal((detailData.seats as Rec[]).length, 1);
  assert.equal((detailData.ticket as Rec).ticketRef, store.tickets[0].ticketRef);
  assert.equal(detailData.refund, null);
  assert.equal(JSON.stringify(detail.json).includes("qrTokenHash"), false);

  const detailMissing = await api(
    `/admin/bookings/${new mongoose.Types.ObjectId().toString()}`,
    { token: "admin-token" },
  );
  assert.equal(detailMissing.status, 404);
  const detailBadId = await api("/admin/bookings/not-an-id", { token: "admin-token" });
  assert.equal(detailBadId.status, 400);
});

test("admin operational cancellation overrides passenger cutoff, creates refunds and audits", async () => {
  // Move departure inside the default 2-hour passenger cancellation cutoff.
  const occurrence = store.occurrences.find((o) => o._id?.toString() === IDS.occurrence.toString())!;
  const departureAt = new Date(Date.now() + 30 * 60 * 1000);
  occurrence.departureAt = departureAt;

  const { booking, allocation, payment } = seedConfirmedBooking();
  seedTicket(booking);
  seedPassenger(booking);

  // Passenger cancellation is rejected inside cutoff.
  const passengerCancel = await api(`/bookings/${String(booking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: { reason: "Try cancel" },
  });
  assert.equal(passengerCancel.status, 422);
  assert.equal(errorCode(passengerCancel.json), "BUSINESS_RULE_VIOLATION");

  // Admin endpoint requires admin/super_admin.
  const passengerAdminCancel = await api(`/admin/bookings/${String(booking._id)}/cancel`, {
    method: "PATCH",
    token: "owner-token",
    body: { reason: "Operational" },
  });
  assert.equal(passengerAdminCancel.status, 403);

  // Reason is required and validated.
  const missingReason = await api(`/admin/bookings/${String(booking._id)}/cancel`, {
    method: "PATCH",
    token: "admin-token",
    body: {},
  });
  assert.equal(missingReason.status, 400);
  const badBody = await api(`/admin/bookings/${String(booking._id)}/cancel`, {
    method: "PATCH",
    token: "admin-token",
    body: { reason: "x", extra: true },
  });
  assert.equal(badBody.status, 400);

  const cancel = await api(`/admin/bookings/${String(booking._id)}/cancel`, {
    method: "PATCH",
    token: "admin-token",
    headers: { "x-request-id": "req-admin-cancel" },
    body: { reason: "Operational disruption" },
  });
  assert.equal(cancel.status, 200);
  const cancelData = dataOf<{ booking: Rec; refund: Rec }>(cancel.json);
  assert.equal(cancelData.booking.status, "cancelled");
  assert.equal(cancelData.booking.paymentStatus, "paid");
  assert.equal(cancelData.booking.refundStatus, "requested");
  assert.equal(cancelData.booking.cancelReason, "Operational disruption");
  assert.equal(cancelData.booking.cancelledBy, ADMIN_ID);
  assert.equal(cancelData.refund.status, "requested");
  assert.equal(cancelData.refund.amount, 400);
  assert.equal(cancelData.refund.bookingId, String(booking._id));
  assert.equal(store.refunds.length, 1);
  assert.equal(allocation.status, "released");
  assert.equal(store.tickets[0].status, "cancelled");
  assert.equal(payment.status, "paid");

  const audit = store.auditLogs.find((a) => a.action === "BOOKING_CANCELLED_BY_ADMIN");
  assert.ok(audit);
  assert.equal(audit!.actorRole, "admin");
  assert.equal(audit!.actorUserId?.toString(), ADMIN_ID);
  assert.equal(audit!.entityType, "booking");
  assert.equal(audit!.entityId?.toString(), String(booking._id));
  assert.equal(audit!.requestId, "req-admin-cancel");
  assert.equal((audit!.before as Rec).status, "confirmed");
  assert.equal((audit!.after as Rec).status, "cancelled");
  assert.equal((audit!.metadata as Rec).reason, "Operational disruption");
  assert.equal((audit!.metadata as Rec).refundId, cancelData.refund._id);

  // Cancelling an already cancelled booking is rejected without duplicate refunds/audit logs.
  const again = await api(`/admin/bookings/${String(booking._id)}/cancel`, {
    method: "PATCH",
    token: "admin-token",
    body: { reason: "Duplicate" },
  });
  assert.equal(again.status, 422);
  assert.equal(store.refunds.length, 1);
  assert.equal(store.auditLogs.filter((a) => a.action === "BOOKING_CANCELLED_BY_ADMIN").length, 1);

  // Missing booking 404, invalid id 400.
  const missing = await api(
    `/admin/bookings/${new mongoose.Types.ObjectId().toString()}/cancel`,
    { method: "PATCH", token: "super-token", body: { reason: "Missing booking" } },
  );
  assert.equal(missing.status, 404);
  const badId = await api("/admin/bookings/not-an-id/cancel", {
    method: "PATCH",
    token: "admin-token",
    body: { reason: "Bad id" },
  });
  assert.equal(badId.status, 400);
});

// ---------------------------------------------------------------------------
// Payments & refunds
// ---------------------------------------------------------------------------

test("admin payment listing filters and sanitizes sensitive provider fields", async () => {
  const confirmed = seedConfirmedBooking();
  const second = seedConfirmedBooking();
  const pending = seedPayment(second.booking, {
    status: "pending_verification",
    amount: 650,
  });

  const asPassenger = await api("/admin/payments", { token: "owner-token" });
  assert.equal(asPassenger.status, 403);

  const list = await api("/admin/payments?page=1&limit=10", { token: "admin-token" });
  assert.equal(list.status, 200);
  const rows = dataOf<Rec[]>(list.json);
  assert.equal(rows.length, 3);
  assert.deepEqual(list.json.meta, { page: 1, limit: 10, total: 3, totalPages: 1 });
  const serialized = JSON.stringify(list.json);
  assert.equal(serialized.includes("providerEventId"), false);
  assert.equal(serialized.includes("idempotencyKey"), false);
  assert.equal(serialized.includes(String(pending.providerEventId ?? "__none__")), false);
  assert.equal(serialized.includes("passwordHash"), false);

  const paidRow = rows.find((row) => row._id === String(confirmed.payment._id))!;
  assert.ok(paidRow);
  assert.equal(paidRow.status, "paid");
  assert.equal(paidRow.amount, 400);
  assert.equal(paidRow.transactionRef, confirmed.payment.providerPaymentId);
  assert.equal((paidRow.booking as Rec).bookingRef, confirmed.booking.bookingRef);
  assert.equal((paidRow.booking as Rec).status, "confirmed");
  assert.equal((paidRow.customer as Rec).id, OWNER_ID);
  assert.equal((paidRow.customer as Rec).email, "amina@example.com");
  assert.equal(paidRow.refund, null);

  const byStatus = await api("/admin/payments?status=pending_verification", {
    token: "admin-token",
  });
  assert.equal(byStatus.status, 200);
  const pendingRows = dataOf<Rec[]>(byStatus.json);
  assert.equal(pendingRows.length, 1);
  assert.equal(pendingRows[0]._id, String(pending._id));

  const byBooking = await api(`/admin/payments?bookingId=${String(second.booking._id)}`, {
    token: "admin-token",
  });
  assert.equal(byBooking.status, 200);
  assert.equal(dataOf<Rec[]>(byBooking.json).length, 2);

  const byUser = await api(`/admin/payments?userId=${OWNER_ID}`, { token: "admin-token" });
  assert.equal(byUser.status, 200);
  assert.equal(dataOf<Rec[]>(byUser.json).length, 3);

  const byQuery = await api(
    `/admin/payments?q=${encodeURIComponent(String(confirmed.payment.providerOrderId))}`,
    { token: "admin-token" },
  );
  assert.equal(byQuery.status, 200);
  assert.equal(dataOf<Rec[]>(byQuery.json).length, 1);

  for (const query of ["status=bogus", "bookingId=bad", "userId=bad", "limit=101", "page=0"]) {
    const invalid = await api(`/admin/payments?${query}`, { token: "admin-token" });
    assert.equal(invalid.status, 400, `query ${query} should be rejected`);
  }
});

test("refund status transitions enforce permissions, idempotency and audit logging", async () => {
  const { booking, payment } = seedConfirmedBooking();
  const cancel = await api(`/bookings/${String(booking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: { reason: "Need refund" },
  });
  assert.equal(cancel.status, 200);
  const refundId = String(
    (dataOf<{ booking: Rec }>(cancel.json).booking.refund as Rec)._id,
  );

  // Passenger cannot access admin refund routes.
  const passengerList = await api("/admin/refunds", { token: "owner-token" });
  assert.equal(passengerList.status, 403);
  const passengerUpdate = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: "owner-token",
    body: { status: "processing" },
    headers: { "Idempotency-Key": "refund-passenger-key" },
  });
  assert.equal(passengerUpdate.status, 403);
  assert.equal(store.auditLogs.filter((a) => a.action === "REFUND_STATUS_UPDATED").length, 0);

  // Processing transition writes an audit entry with actor/request context.
  const processing = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: "admin-token",
    headers: {
      "Idempotency-Key": "refund-processing-1",
      "x-request-id": "req-refund-processing",
    },
    body: { status: "processing", note: "Sent to bank" },
  });
  assert.equal(processing.status, 200);
  assert.equal(dataOf<{ idempotent: boolean }>(processing.json).idempotent, false);
  const audits = store.auditLogs.filter((a) => a.action === "REFUND_STATUS_UPDATED");
  assert.equal(audits.length, 1);
  const audit = audits[0];
  assert.equal(audit.actorRole, "admin");
  assert.equal(audit.actorUserId?.toString(), ADMIN_ID);
  assert.equal(audit.entityType, "refund");
  assert.equal(audit.entityId?.toString(), refundId);
  assert.equal(audit.requestId, "req-refund-processing");
  assert.equal((audit.before as Rec).status, "requested");
  assert.equal((audit.after as Rec).status, "processing");
  assert.equal((audit.metadata as Rec).bookingId, String(booking._id));
  assert.equal((audit.metadata as Rec).paymentId, String(payment._id));

  // Idempotent no-op does not create another audit entry.
  const noop = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: "admin-token",
    headers: { "Idempotency-Key": "refund-processing-2" },
    body: { status: "processing" },
  });
  assert.equal(noop.status, 200);
  assert.equal(dataOf<{ idempotent: boolean }>(noop.json).idempotent, true);
  assert.equal(store.auditLogs.filter((a) => a.action === "REFUND_STATUS_UPDATED").length, 1);

  // Missing idempotency key is rejected before mutation/audit.
  const missingKey = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "refunded" },
  });
  assert.equal(missingKey.status, 400);

  // Super admin completes the refund; audit records super_admin actor.
  const refunded = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: "super-token",
    headers: { "Idempotency-Key": "refund-complete-1" },
    body: { status: "refunded", providerRefundId: "RF-100" },
  });
  assert.equal(refunded.status, 200);
  const completedData = dataOf<{
    refund: Rec;
    bookingRefundStatus: string;
    paymentStatus: string;
  }>(refunded.json);
  assert.equal(completedData.refund.status, "refunded");
  assert.equal(completedData.bookingRefundStatus, "refunded");
  assert.equal(completedData.paymentStatus, "refunded");

  const allAudits = store.auditLogs.filter((a) => a.action === "REFUND_STATUS_UPDATED");
  assert.equal(allAudits.length, 2);
  const latest = allAudits[allAudits.length - 1];
  assert.equal(latest.actorRole, "super_admin");
  assert.equal(latest.actorUserId?.toString(), SUPER_ADMIN_ID);
  assert.equal((latest.before as Rec).status, "processing");
  assert.equal((latest.after as Rec).status, "refunded");
  assert.equal((latest.metadata as Rec).paymentStatus, "refunded");

  // Invalid transition is rejected and does not create an audit log.
  const invalid = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: "admin-token",
    headers: { "Idempotency-Key": "refund-invalid-1" },
    body: { status: "processing" },
  });
  assert.equal(invalid.status, 422);
  assert.equal(store.auditLogs.filter((a) => a.action === "REFUND_STATUS_UPDATED").length, 2);
});

// ---------------------------------------------------------------------------
// Passenger support management
// ---------------------------------------------------------------------------

test("admin passenger management lists, searches, views history and enforces passenger-only access", async () => {
  const booking = seedBooking({
    status: "confirmed",
    paymentStatus: "paid",
    refundStatus: "not_requested",
  });
  seedAllocation(booking, { status: "confirmed" });

  const asPassenger = await api("/admin/passengers", { token: "owner-token" });
  assert.equal(asPassenger.status, 403);

  const list = await api("/admin/passengers?page=1&limit=10", { token: "admin-token" });
  assert.equal(list.status, 200);
  const rows = dataOf<Rec[]>(list.json);
  assert.equal(rows.length, 2);
  assert.ok(rows.every((u) => u.role === "passenger"));
  assert.equal(rows.some((u) => u.email === "admin@example.com"), false);
  assert.equal(rows.some((u) => u.email === "super@example.com"), false);
  assert.equal(JSON.stringify(list.json).includes("passwordHash"), false);

  const search = await api("/admin/passengers?q=amina", { token: "admin-token" });
  assert.equal(search.status, 200);
  const searchRows = dataOf<Rec[]>(search.json);
  assert.equal(searchRows.length, 1);
  assert.equal(searchRows[0].id, OWNER_ID);

  const byStatus = await api("/admin/passengers?status=active", { token: "admin-token" });
  assert.equal(byStatus.status, 200);
  assert.equal(dataOf<Rec[]>(byStatus.json).length, 2);
  const invalidQuery = await api("/admin/passengers?status=bogus", { token: "admin-token" });
  assert.equal(invalidQuery.status, 400);

  // Detail includes recent booking history only for that passenger.
  seedBooking({
    userId: new mongoose.Types.ObjectId(OTHER_ID),
    bookingRef: "RL-OTHER-9999",
  });
  const detail = await api(`/admin/passengers/${OWNER_ID}`, { token: "admin-token" });
  assert.equal(detail.status, 200);
  const detailData = dataOf<{ passenger: Rec; bookings: Rec[] }>(detail.json);
  assert.equal(detailData.passenger.id, OWNER_ID);
  assert.equal(detailData.passenger.email, "amina@example.com");
  assert.equal(detailData.bookings.length, 1);
  assert.equal(detailData.bookings[0].id, String(booking._id));
  assert.equal(detailData.bookings[0].bookingRef, booking.bookingRef);
  assert.equal(detailData.bookings[0].status, "confirmed");
  assert.equal(detailData.bookings.some((b) => b.bookingRef === "RL-OTHER-9999"), false);

  // Passenger endpoints never expose/manage admin or super_admin accounts.
  for (const id of [ADMIN_ID, SUPER_ADMIN_ID]) {
    const detailForbidden = await api(`/admin/passengers/${id}`, { token: "admin-token" });
    assert.equal(detailForbidden.status, 403);
    const patchForbidden = await api(`/admin/passengers/${id}`, {
      method: "PATCH",
      token: "super-token",
      body: { name: "Should Not Change" },
    });
    assert.equal(patchForbidden.status, 403);
  }
  assert.equal(store.users.find((u) => u._id?.toString() === ADMIN_ID)!.name, "Station Admin");

  const missing = await api(`/admin/passengers/${new mongoose.Types.ObjectId().toString()}`, {
    token: "admin-token",
  });
  assert.equal(missing.status, 404);
  const badId = await api("/admin/passengers/not-an-id", { token: "admin-token" });
  assert.equal(badId.status, 400);
});

test("passenger support updates only approved fields, revokes sessions and audits", async () => {
  const patch = await api(`/admin/passengers/${OWNER_ID}`, {
    method: "PATCH",
    token: "admin-token",
    headers: { "x-request-id": "req-passenger-update" },
    body: { name: "Amina Rahman Support", phone: "01755555555" },
  });
  assert.equal(patch.status, 200);
  const updated = dataOf<{ passenger: Rec }>(patch.json).passenger;
  assert.equal(updated.name, "Amina Rahman Support");
  assert.equal(updated.phone, "01755555555");
  assert.equal(updated.role, "passenger");
  assert.equal(updated.email, "amina@example.com");

  const audit = store.auditLogs.find((a) => a.action === "PASSENGER_ACCOUNT_UPDATED");
  assert.ok(audit);
  assert.equal(audit!.actorRole, "admin");
  assert.equal(audit!.actorUserId?.toString(), ADMIN_ID);
  assert.equal(audit!.entityId?.toString(), OWNER_ID);
  assert.equal(audit!.requestId, "req-passenger-update");
  assert.equal((audit!.before as Rec).name, "Amina Rahman");
  assert.equal((audit!.after as Rec).name, "Amina Rahman Support");
  assert.equal("passwordHash" in (audit!.after as Rec), false);

  // Deactivation activates session revocation + status audit.
  const deactivate = await api(`/admin/passengers/${OWNER_ID}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "inactive" },
  });
  assert.equal(deactivate.status, 200);
  assert.equal(dataOf<{ passenger: Rec }>(deactivate.json).passenger.status, "inactive");
  const session = store.sessions.find((s) => s.userId?.toString() === OWNER_ID);
  assert.ok(session!.revokedAt instanceof Date);
  const audits = store.auditLogs.filter((a) => a.action === "PASSENGER_ACCOUNT_UPDATED");
  assert.equal(audits.length, 2);
  const latest = audits[audits.length - 1];
  assert.equal((latest.before as Rec).status, "active");
  assert.equal((latest.after as Rec).status, "inactive");
  assert.equal((latest.metadata as Rec).statusChanged, true);

  // Disallowed field updates (role/email) and empty body are rejected.
  for (const body of [{ role: "admin" }, { email: "other@example.com" }, {}, { status: "unknown" }]) {
    const invalid = await api(`/admin/passengers/${OWNER_ID}`, {
      method: "PATCH",
      token: "admin-token",
      body,
    });
    assert.equal(invalid.status, 400, `body ${JSON.stringify(body)} should be rejected`);
  }
  const stored = store.users.find((u) => u._id?.toString() === OWNER_ID)!;
  assert.equal(stored.role, "passenger");
  assert.equal(stored.email, "amina@example.com");
});

// ---------------------------------------------------------------------------
// Dashboard summary
// ---------------------------------------------------------------------------

test("dashboard summary reports operational/revenue stats and hides system block from admin", async () => {
  // Confirmed paid booking A (400) then operationally cancelled -> pending refund.
  const a = seedConfirmedBooking();
  const adminCancel = await api(`/admin/bookings/${String(a.booking._id)}/cancel`, {
    method: "PATCH",
    token: "admin-token",
    body: { reason: "Dashboard test cancellation" },
  });
  assert.equal(adminCancel.status, 200);

  // Pending booking B with pending_verification/failed/initiated payments.
  const b = seedBooking({ status: "pending_payment", paymentStatus: "pending" });
  seedAllocation(b);
  seedPayment(b, { status: "pending_verification", amount: 250 });
  seedPayment(b, { status: "failed", amount: 150 });
  seedPayment(b, { status: "initiated", amount: 100 });

  // Refunded booking D: payment moved to refunded, refund completed (600).
  const d = seedConfirmedBooking({
    status: "confirmed",
    refundStatus: "refunded",
  });
  d.payment.status = "refunded";
  d.payment.amount = 600;
  seedRefund(d.booking, d.payment, { status: "refunded", amount: 600 });

  // Add an inactive schedule/train to ensure counts only active entities.
  store.schedules.push({
    _id: new mongoose.Types.ObjectId(),
    trainId: IDS.train,
    routeId: IDS.route,
    scheduleCode: "SCH-OLD",
    departureTime: "09:00",
    arrivalTime: "14:00",
    operatingDays: [1],
    status: "inactive",
    coachTemplate: [],
  });
  store.trains.push({
    _id: new mongoose.Types.ObjectId(),
    trainNumber: "999",
    name: "Retired Train",
    isActive: false,
  });

  const adminSummary = await api("/admin/dashboard/summary", { token: "admin-token" });
  assert.equal(adminSummary.status, 200);
  const data = dataOf<Rec>(adminSummary.json);
  assert.deepEqual(data.totals, {
    bookings: 3,
    passengers: 2,
    activeTrains: 1,
    activeSchedules: 1,
    activeStations: 2,
    activeRoutes: 1,
  });
  assert.deepEqual(data.revenue, {
    currency: "BDT",
    grossCollectedMinor: 1000,
    refundedAmountMinor: 600,
    netRevenueMinor: 400,
    paidPaymentsCount: 1,
    pendingVerificationPayments: 1,
    failedPayments: 1,
    pendingPayments: 1,
    pendingRefundRequests: 1,
  });
  assert.equal("system" in data, false);

  const recent = data.recentBookings as Rec[];
  assert.ok(recent.length >= 1);
  assert.ok(recent.some((booking) => (booking.customer as Rec | null)?.email === "amina@example.com"));
  const pendingCancellations = data.pendingCancellations as Rec[];
  assert.equal(pendingCancellations.length, 1);
  assert.equal(pendingCancellations[0]._id, String(a.booking._id));
  assert.equal(pendingCancellations[0].refundStatus, "requested");
  assert.equal((pendingCancellations[0].customer as Rec).id, OWNER_ID);

  // Provided audit log counts for super_admin system block.
  seedAuditLog();
  const superSummary = await api("/admin/dashboard/summary", { token: "super-token" });
  assert.equal(superSummary.status, 200);
  const superData = dataOf<Rec>(superSummary.json);
  assert.equal("system" in superData, true);
  assert.deepEqual(superData.system, {
    totalUsers: 4,
    totalAdmins: 1,
    totalSuperAdmins: 1,
    activeSessions: 4,
    auditLogEntries: 2,
  });
});

// ---------------------------------------------------------------------------
// System settings & dynamic cancellation window
// ---------------------------------------------------------------------------

test("super_admin manages approved settings with validation, persistence and audit", async () => {
  const adminGet = await api("/admin/settings", { token: "admin-token" });
  assert.equal(adminGet.status, 403);
  const adminPatch = await api("/admin/settings", {
    method: "PATCH",
    token: "admin-token",
    body: { settings: { "booking.holdMinutes": 15 } },
  });
  assert.equal(adminPatch.status, 403);

  const initial = await api("/admin/settings", { token: "super-token" });
  assert.equal(initial.status, 200);
  const initialSettings = dataOf<{ settings: Rec[] }>(initial.json).settings;
  assert.equal(initialSettings.length, 2);
  assert.equal(initialSettings.find((s) => s.key === "booking.holdMinutes")!.value, 10);
  assert.equal(initialSettings.find((s) => s.key === "cancellation.windowHours")!.value, 2);

  const update = await api("/admin/settings", {
    method: "PATCH",
    token: "super-token",
    headers: { "x-request-id": "req-settings-update" },
    body: {
      settings: {
        "booking.holdMinutes": 15,
        "cancellation.windowHours": 4,
      },
    },
  });
  assert.equal(update.status, 200);
  const updateData = dataOf<{ settings: Rec[]; updatedKeys: string[] }>(update.json);
  assert.deepEqual(updateData.updatedKeys, ["booking.holdMinutes", "cancellation.windowHours"]);
  assert.equal(updateData.settings.find((s) => s.key === "booking.holdMinutes")!.value, 15);
  assert.equal(updateData.settings.find((s) => s.key === "cancellation.windowHours")!.value, 4);
  assert.equal(store.settings.length, 2);
  assert.equal(await getSettingValue("booking.holdMinutes"), 15);
  assert.equal(await getSettingValue("cancellation.windowHours"), 4);

  const audits = store.auditLogs.filter((a) => a.action === "SYSTEM_SETTING_UPDATED");
  assert.equal(audits.length, 2);
  const holdAudit = audits.find(
    (a) => (a.after as Rec).key === "booking.holdMinutes",
  )!;
  assert.ok(holdAudit);
  assert.equal(holdAudit.actorRole, "super_admin");
  assert.equal(holdAudit.actorUserId?.toString(), SUPER_ADMIN_ID);
  assert.equal(holdAudit.requestId, "req-settings-update");
  assert.equal((holdAudit.before as Rec).value, 10);
  assert.equal((holdAudit.after as Rec).value, 15);

  // Re-applying unchanged values is an idempotent no-op (no duplicate audit).
  const unchanged = await api("/admin/settings", {
    method: "PATCH",
    token: "super-token",
    body: { settings: { "booking.holdMinutes": 15 } },
  });
  assert.equal(unchanged.status, 200);
  assert.deepEqual(dataOf<{ updatedKeys: string[] }>(unchanged.json).updatedKeys, []);
  assert.equal(store.auditLogs.filter((a) => a.action === "SYSTEM_SETTING_UPDATED").length, 2);

  // Unknown keys, out-of-range values, empty objects and extra root keys rejected.
  for (const body of [
    { settings: { "booking.unknown": 5 } },
    { settings: { "booking.holdMinutes": 0 } },
    { settings: { "booking.holdMinutes": 61 } },
    { settings: { "booking.holdMinutes": 1.5 } },
    { settings: { "cancellation.windowHours": 73 } },
    { settings: {} },
    { settings: { "booking.holdMinutes": 5 }, extra: true },
    { "booking.holdMinutes": 5 },
  ]) {
    const invalid = await api("/admin/settings", {
      method: "PATCH",
      token: "super-token",
      body,
    });
    assert.equal(invalid.status, 400, `body ${JSON.stringify(body)} should be rejected`);
  }
  assert.equal(store.auditLogs.filter((a) => a.action === "SYSTEM_SETTING_UPDATED").length, 2);
  assert.equal(await getSettingValue("booking.holdMinutes"), 15);
});

test("cancellation evaluation respects configured window and operational override", () => {
  const now = new Date("2026-12-18T08:00:00.000Z");
  const departureAt = new Date("2026-12-18T18:00:00.000Z"); // 10 hours away
  const base = {
    status: "confirmed" as const,
    paymentStatus: "paid" as const,
    departureAt,
    now,
  };

  const defaultWindow = evaluateCancellation(base);
  assert.equal(defaultWindow.eligible, true);
  assert.equal(defaultWindow.refundPolicy, "refund_requested");
  assert.equal(defaultWindow.windowHours, 2);

  const widerWindow = evaluateCancellation({ ...base, windowHours: 12 });
  assert.equal(widerWindow.eligible, false);
  assert.equal(widerWindow.code, "WITHIN_CUTOFF");
  assert.equal(widerWindow.windowHours, 12);
  assert.match(widerWindow.reason, /12 hours/);
  assert.equal(widerWindow.refundPolicy, "not_applicable");

  const operational = evaluateOperationalCancellation({ ...base, windowHours: 12 });
  assert.equal(operational.eligible, true);
  assert.equal(operational.refundPolicy, "refund_requested");
  assert.equal(operational.windowHours, 12);

  // Pending unpaid bookings remain cancellable inside the window.
  const pending = evaluateCancellation({
    status: "pending_payment",
    paymentStatus: "unpaid",
    holdExpiresAt: new Date(now.getTime() + 5 * 60 * 1000),
    departureAt,
    now,
    windowHours: 12,
  });
  assert.equal(pending.eligible, true);
  assert.equal(pending.refundPolicy, "not_applicable");
});
