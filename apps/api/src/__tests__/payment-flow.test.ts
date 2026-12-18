import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import mongoose from "mongoose";
import { app } from "../app";
import { env } from "../config/env";
import { AppError } from "../lib/errors";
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
import { AuditLogModel } from "../models/audit-log.model";
import { SystemSettingModel } from "../models/system-setting.model";
import { handlePaymentWebhook, verifyPaymentForOwner } from "../modules/payments/payment.service";
import { signWebhookPayload } from "../modules/payments/payment.rules";
import { hashQrPayload, qrPayloadForTicket } from "../modules/tickets/ticket.service";

// ---------------------------------------------------------------------------
// In-memory fake Mongoose store with transaction snapshot/rollback support.
// No local MongoDB/replica set is available in this environment; these route
// tests patch model statics + mongoose.startSession to exercise the real
// Express routes, services, validation and state machines end to end.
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

function makePlain(doc: Rec): Rec {
  const out: Rec = {};
  for (const [key, value] of Object.entries(doc)) {
    if (key === "save" || key === "toObject") continue;
    out[key] = value;
  }
  return out;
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

// ---------------------------------------------------------------------------
// Patch Mongoose models and sessions before tests start.
// ---------------------------------------------------------------------------

const patches: Array<{ target: Rec; key: string; original: unknown }> = [];

function patch(target: object, key: string, value: unknown): void {
  const record = target as Rec;
  patches.push({ target: record, key, original: record[key] });
  record[key] = value;
}

function installModel(
  target: object,
  storeKey: StoreKey,
  unique?: string[][],
): void {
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
  const seedUser = (id: string, role: "passenger" | "admin" | "super_admin", name: string) => {
    store.users.push({
      _id: new mongoose.Types.ObjectId(id),
      name,
      email: `${role}-${id.slice(-4)}@example.com`,
      phone: "01700000000",
      role,
      status: "active",
      createdAt,
      updatedAt: createdAt,
      lastLoginAt: createdAt,
    });
  };
  seedUser(OWNER_ID, "passenger", "Amina Rahman");
  seedUser(OTHER_ID, "passenger", "Karim Ahmed");
  seedUser(ADMIN_ID, "admin", "Station Admin");
  seedUser(SUPER_ADMIN_ID, "super_admin", "Super Admin");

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
  });
  store.trains.push({ _id: IDS.train, trainNumber: "701", name: "Suborno Express" });
  store.stations.push(
    { _id: IDS.fromStation, code: "DHA", name: "Dhaka" },
    { _id: IDS.toStation, code: "CTG", name: "Chattogram" },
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

function seedTicket(booking: Rec, overrides: Rec = {}): { ticket: Rec; qrPayload: string } {
  const ticketRef =
    (overrides.ticketRef as string | undefined) ??
    `TKT-20261218-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const qrPayload = qrPayloadForTicket(ticketRef, String(booking._id));
  const ticket: Rec = {
    _id: new mongoose.Types.ObjectId(),
    ticketRef,
    bookingId: booking._id,
    userId: booking.userId,
    occurrenceId: booking.occurrenceId,
    qrTokenHash: hashQrPayload(qrPayload),
    status: "active",
    issuedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  store.tickets.push(ticket);
  return { ticket, qrPayload };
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
  });
  return { booking, allocation, payment };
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

function errorCode(json: Rec): string | undefined {
  return (json.error as { code?: string } | undefined)?.code;
}

function dataOf<T = Rec>(json: Rec): T {
  return json.data as T;
}

function webhookPayload(payment: Rec, overrides: Rec = {}): Rec {
  const type = (overrides.type as string | undefined) ?? "payment.succeeded";
  const base: Rec = {
    eventId: `evt_${crypto.randomBytes(6).toString("hex")}`,
    type,
    paymentId: payment._id,
    providerOrderId: payment.providerOrderId,
    amount: payment.amount,
    currency: payment.currency,
  };
  if (type === "payment.succeeded") {
    base.providerPaymentId = `PROVPAY-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  }
  return { ...base, ...overrides };
}

async function sendWebhook(
  payload: Rec,
  options: {
    provider?: string;
    signature?: string | null;
    rawBody?: string;
  } = {},
): Promise<ApiResult> {
  const raw = options.rawBody ?? JSON.stringify(payload);
  const signature =
    options.signature === undefined
      ? signWebhookPayload(raw, env.PAYMENT_WEBHOOK_SECRET)
      : options.signature;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signature) headers["x-payment-signature"] = signature;
  const res = await fetch(`${baseUrl}/payments/webhook/${options.provider ?? "test"}`, {
    method: "POST",
    headers,
    body: raw,
  });
  const json = (await res.json().catch(() => ({}))) as Rec;
  return { status: res.status, json };
}

async function expectAppError(
  promise: Promise<unknown>,
  statusCode: number,
  code: string,
): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, statusCode);
    assert.equal(error.code, code);
    return true;
  });
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

before(async () => {
  installModel(SessionModel, "sessions");
  installModel(UserModel, "users");
  installModel(BookingModel, "bookings");
  installModel(PaymentModel, "payments", [["userId", "idempotencyKey"]]);
  installModel(RefundModel, "refunds", [["bookingId"]]);
  installModel(TicketModel, "tickets", [["bookingId"], ["ticketRef"]]);
  installModel(WebhookEventModel, "webhookEvents", [["provider", "eventId"]]);
  installModel(SeatAllocationModel, "allocations");
  installModel(PassengerModel, "passengers");
  installModel(ServiceOccurrenceModel, "occurrences");
  installModel(SeatModel, "seats");
  installModel(StationModel, "stations");
  installModel(RouteModel, "routes");
  installModel(TrainModel, "trains");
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
// Webhook security: signatures, provider allow-list, malformed input
// ---------------------------------------------------------------------------

test("webhook rejects missing/invalid signatures, unknown providers and leaves state untouched", async () => {
  const booking = seedBooking();
  const payment = seedPayment(booking);
  seedAllocation(booking);
  const payload = webhookPayload(payment);
  const raw = JSON.stringify(payload);
  const validSig = signWebhookPayload(raw, env.PAYMENT_WEBHOOK_SECRET);

  // Missing signature header.
  const missing = await sendWebhook(payload, { signature: null });
  assert.equal(missing.status, 401);
  assert.equal(errorCode(missing.json), "INVALID_WEBHOOK_SIGNATURE");

  // Wrong signature / wrong secret.
  const wrong = await sendWebhook(payload, {
    signature: signWebhookPayload(raw, "a-different-secret-value-123456"),
  });
  assert.equal(wrong.status, 401);
  assert.equal(errorCode(wrong.json), "INVALID_WEBHOOK_SIGNATURE");

  // Signature over a different body (tampered payload).
  const tampered = await sendWebhook({ ...payload, amount: 1 }, { signature: validSig });
  assert.equal(tampered.status, 401);
  assert.equal(errorCode(tampered.json), "INVALID_WEBHOOK_SIGNATURE");

  // Garbage signature.
  const garbage = await sendWebhook(payload, { signature: "not-a-signature" });
  assert.equal(garbage.status, 401);
  assert.equal(errorCode(garbage.json), "INVALID_WEBHOOK_SIGNATURE");

  // Unknown/unapproved provider is not processed.
  const unknown = await sendWebhook(payload, { provider: "unknown-gateway" });
  assert.equal(unknown.status, 404);
  assert.equal(errorCode(unknown.json), "NOT_FOUND");

  // Nothing changed after all rejected webhook attempts.
  assert.equal(payment.status, "initiated");
  assert.equal(booking.status, "pending_payment");
  assert.equal(booking.paymentStatus, "unpaid");
  assert.equal(store.tickets.length, 0);
  assert.equal(store.webhookEvents.length, 0);

  // Valid signature (including `sha256=` prefix) reaches the pipeline.
  const ok = await sendWebhook(payload, { signature: `sha256=${validSig}` });
  assert.equal(ok.status, 200);
  assert.equal(dataOf<{ outcome: string }>(ok.json).outcome, "confirmed");
});

// ---------------------------------------------------------------------------
// Payment initiation
// ---------------------------------------------------------------------------

test("payment initiation enforces auth, ownership, holds, Idempotency-Key and supersedes retries", async () => {
  const booking = seedBooking();
  seedAllocation(booking);
  const { booking: otherBooking } = (() => {
    const b = seedBooking({ userId: new mongoose.Types.ObjectId(OTHER_ID) });
    seedAllocation(b);
    return { booking: b };
  })();

  // Unauthenticated.
  const unauth = await api("/payments/initiate", {
    method: "POST",
    body: { bookingId: String(booking._id) },
    headers: { "Idempotency-Key": "idem-unauth" },
  });
  assert.equal(unauth.status, 401);

  // Admin/super_admin cannot initiate passenger payments.
  const asAdmin = await api("/payments/initiate", {
    method: "POST",
    token: "admin-token",
    body: { bookingId: String(booking._id) },
    headers: { "Idempotency-Key": "idem-admin" },
  });
  assert.equal(asAdmin.status, 403);

  // Missing Idempotency-Key.
  const noKey = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: String(booking._id) },
  });
  assert.equal(noKey.status, 400);
  assert.equal(errorCode(noKey.json), "VALIDATION_ERROR");

  // Invalid bookingId / extra fields.
  const badBody = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: "bad" },
    headers: { "Idempotency-Key": "idem-bad" },
  });
  assert.equal(badBody.status, 400);
  const extraField = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: String(booking._id), amount: 1 },
    headers: { "Idempotency-Key": "idem-extra" },
  });
  assert.equal(extraField.status, 400);

  // Can't initiate for another passenger's booking.
  const foreign = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: String(otherBooking._id) },
    headers: { "Idempotency-Key": "idem-foreign" },
  });
  assert.equal(foreign.status, 403);
  assert.equal(errorCode(foreign.json), "FORBIDDEN");

  // Can't initiate for a confirmed booking.
  const confirmed = seedConfirmedBooking();
  const confirmedRes = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: String(confirmed.booking._id) },
    headers: { "Idempotency-Key": "idem-confirmed" },
  });
  assert.equal(confirmedRes.status, 422);
  assert.equal(errorCode(confirmedRes.json), "BUSINESS_RULE_VIOLATION");

  // Expired hold is persisted as expired and rejected.
  const expiredBooking = seedBooking({
    holdExpiresAt: new Date(Date.now() - 60_000),
  });
  const expiredAllocation = seedAllocation(expiredBooking);
  const expiredRes = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: String(expiredBooking._id) },
    headers: { "Idempotency-Key": "idem-expired" },
  });
  assert.equal(expiredRes.status, 422);
  assert.equal(errorCode(expiredRes.json), "BUSINESS_RULE_VIOLATION");
  assert.equal(expiredBooking.status, "expired");
  assert.equal(expiredBooking.paymentStatus, "unpaid");
  assert.equal(expiredAllocation.status, "expired");

  // Valid initiation.
  const created = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: String(booking._id) },
    headers: { "Idempotency-Key": "idem-main-1" },
  });
  assert.equal(created.status, 201);
  const createdData = dataOf<{
    payment: Rec;
    checkoutUrl: string;
    idempotent: boolean;
  }>(created.json);
  assert.equal(createdData.idempotent, false);
  const firstPaymentId = String(createdData.payment._id);
  const expectedUrl = `${env.APP_URL.replace(/\/+$/, "")}/dashboard/payments/checkout/${firstPaymentId}`;
  assert.equal(createdData.checkoutUrl, expectedUrl);
  assert.equal(createdData.payment.checkoutUrl, expectedUrl);
  assert.equal(createdData.payment.status, "initiated");
  assert.equal(createdData.payment.amount, 400);
  assert.equal(createdData.payment.currency, "BDT");
  assert.equal("idempotencyKey" in createdData.payment, false);
  assert.equal("providerEventId" in createdData.payment, false);
  assert.equal(booking.status, "pending_payment");
  assert.equal(booking.paymentStatus, "pending");

  // Same key + same booking returns the same attempt (200, idempotent).
  const retry = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: String(booking._id) },
    headers: { "Idempotency-Key": "idem-main-1" },
  });
  assert.equal(retry.status, 200);
  const retryData = dataOf<{ payment: Rec; checkoutUrl: string; idempotent: boolean }>(
    retry.json,
  );
  assert.equal(retryData.idempotent, true);
  assert.equal(retryData.payment._id, firstPaymentId);
  assert.equal(retryData.checkoutUrl, expectedUrl);
  assert.equal(
    store.payments.filter((p) => p.idempotencyKey === "idem-main-1").length,
    1,
  );

  // Same key + different booking conflicts.
  const conflict = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: String(otherBooking._id) },
    headers: { "Idempotency-Key": "idem-main-1" },
  });
  assert.equal(conflict.status, 409);
  assert.equal(errorCode(conflict.json), "IDEMPOTENCY_CONFLICT");

  // New key while hold is active creates a new attempt and supersedes the old one.
  const second = await api("/payments/initiate", {
    method: "POST",
    token: "owner-token",
    body: { bookingId: String(booking._id) },
    headers: { "Idempotency-Key": "idem-main-2" },
  });
  assert.equal(second.status, 201);
  const secondPaymentId = String(dataOf<{ payment: Rec }>(second.json).payment._id);
  assert.notEqual(secondPaymentId, firstPaymentId);
  const oldPayment = store.payments.find((p) => String(p._id) === firstPaymentId);
  assert.equal(oldPayment?.status, "cancelled");
  assert.match(String(oldPayment?.failureReason), /Superseded/);
  assert.equal(booking.status, "pending_payment");
  assert.equal(booking.paymentStatus, "pending");
  assert.equal(store.tickets.length, 0);
});

// ---------------------------------------------------------------------------
// Verified webhook success + idempotency
// ---------------------------------------------------------------------------

test("verified success webhook confirms booking, seats and issues exactly one ticket; duplicates are idempotent", async () => {
  const booking = seedBooking();
  const allocation = seedAllocation(booking);
  const payment = seedPayment(booking);
  const payload = webhookPayload(payment);

  const first = await sendWebhook(payload);
  assert.equal(first.status, 200);
  const firstData = dataOf<{
    received: boolean;
    idempotent: boolean;
    outcome: string;
    ticketId: string | null;
    bookingStatus: string | null;
    payment: Rec;
  }>(first.json);
  assert.equal(firstData.received, true);
  assert.equal(firstData.idempotent, false);
  assert.equal(firstData.outcome, "confirmed");
  assert.equal(firstData.bookingStatus, "confirmed");
  assert.ok(firstData.ticketId);
  assert.equal(firstData.payment.status, "paid");
  assert.equal(firstData.payment.verifiedAt !== null, true);
  assert.equal("providerEventId" in firstData.payment, false);
  assert.equal("idempotencyKey" in firstData.payment, false);

  // Consistent store state: payment, booking, allocation, ticket, webhook ledger.
  assert.equal(payment.status, "paid");
  assert.ok(payment.verifiedAt instanceof Date);
  assert.equal(payment.providerEventId, payload.eventId);
  assert.equal(booking.status, "confirmed");
  assert.equal(booking.paymentStatus, "paid");
  assert.ok(booking.confirmedAt instanceof Date);
  assert.equal(allocation.status, "confirmed");
  assert.equal(store.tickets.length, 1);
  assert.equal(store.webhookEvents.length, 1);
  const ticket = store.tickets[0];
  assert.equal(String(ticket._id), firstData.ticketId);
  assert.equal(ticket.bookingId, booking._id);
  assert.equal(ticket.status, "active");
  assert.match(String(ticket.ticketRef), /^TKT-\d{8}-[A-F0-9]{8}$/);
  assert.notEqual(ticket.qrTokenHash, qrPayloadForTicket(String(ticket.ticketRef), String(booking._id)));
  const confirmedAt = booking.confirmedAt;

  // Exact duplicate event id: idempotent 200, no second ticket or mutation.
  const duplicate = await sendWebhook(payload);
  assert.equal(duplicate.status, 200);
  const duplicateData = dataOf<{
    idempotent: boolean;
    outcome: string;
    ticketId: string | null;
    payment: Rec | null;
    bookingStatus: string | null;
  }>(duplicate.json);
  assert.equal(duplicateData.idempotent, true);
  assert.equal(duplicateData.outcome, "confirmed");
  assert.equal(duplicateData.ticketId, null);
  assert.equal(duplicateData.payment, null);
  assert.equal(duplicateData.bookingStatus, null);
  assert.equal(store.tickets.length, 1);
  assert.equal(store.webhookEvents.length, 1);
  assert.equal(booking.confirmedAt, confirmedAt);

  // Different event id duplicate success for an already-paid payment is a noop.
  const duplicateSuccess = await sendWebhook(webhookPayload(payment, { eventId: "evt_dup_success" }));
  assert.equal(duplicateSuccess.status, 200);
  assert.equal(dataOf<{ outcome: string }>(duplicateSuccess.json).outcome, "noop");
  assert.equal(store.tickets.length, 1);
  assert.equal(store.webhookEvents.length, 2);

  // Late failure after payment is settled is also a noop.
  const lateFailure = await sendWebhook(
    webhookPayload(payment, { eventId: "evt_late_failure", type: "payment.failed" }),
  );
  assert.equal(lateFailure.status, 200);
  assert.equal(dataOf<{ outcome: string }>(lateFailure.json).outcome, "noop");
  assert.equal(payment.status, "paid");
  assert.equal(booking.status, "confirmed");
  assert.equal(allocation.status, "confirmed");
});

// ---------------------------------------------------------------------------
// Failed/cancelled webhooks
// ---------------------------------------------------------------------------

test("failed and cancelled webhooks close the attempt without confirming or prematurely releasing seats", async () => {
  const booking = seedBooking();
  const allocation = seedAllocation(booking);
  const payment = seedPayment(booking);

  const failed = await sendWebhook(webhookPayload(payment, { type: "payment.failed" }));
  assert.equal(failed.status, 200);
  const failedData = dataOf<{ outcome: string; bookingStatus: string; payment: Rec }>(
    failed.json,
  );
  assert.equal(failedData.outcome, "failed");
  assert.equal(failedData.bookingStatus, "pending_payment");
  assert.equal(failedData.payment.status, "failed");
  assert.equal(failedData.payment.failureReason, "Payment failed");
  assert.equal(payment.status, "failed");
  assert.equal(booking.status, "pending_payment");
  assert.equal(booking.paymentStatus, "failed");
  assert.equal(allocation.status, "held");
  assert.equal(store.tickets.length, 0);

  // Delayed success for a failed attempt cannot confirm; moves to manual reconciliation.
  const delayedSuccess = await sendWebhook(webhookPayload(payment));
  assert.equal(delayedSuccess.status, 200);
  const delayedData = dataOf<{ outcome: string; payment: Rec; ticketId: string | null }>(
    delayedSuccess.json,
  );
  assert.equal(delayedData.outcome, "pending_verification");
  assert.equal(delayedData.payment.status, "pending_verification");
  assert.match(String(delayedData.payment.failureReason), /Delayed success/i);
  assert.equal(delayedData.ticketId, null);
  assert.equal(booking.status, "pending_payment");
  assert.equal(store.tickets.length, 0);

  // Cancelled attempt.
  const cancelBooking = seedBooking();
  const cancelAllocation = seedAllocation(cancelBooking);
  const cancelPayment = seedPayment(cancelBooking);
  const cancelled = await sendWebhook(
    webhookPayload(cancelPayment, { type: "payment.cancelled" }),
  );
  assert.equal(cancelled.status, 200);
  assert.equal(dataOf<{ outcome: string }>(cancelled.json).outcome, "cancelled");
  assert.equal(cancelPayment.status, "cancelled");
  assert.equal(cancelPayment.failureReason, "Payment cancelled");
  assert.equal(cancelBooking.status, "pending_payment");
  assert.equal(cancelBooking.paymentStatus, "failed");
  assert.equal(cancelAllocation.status, "held");

  // Failure arriving after the hold expired expires booking + allocations safely.
  const staleBooking = seedBooking({ holdExpiresAt: new Date(Date.now() - 60_000) });
  const staleAllocation = seedAllocation(staleBooking, {
    holdExpiresAt: staleBooking.holdExpiresAt,
  });
  const stalePayment = seedPayment(staleBooking);
  const staleFailed = await sendWebhook(
    webhookPayload(stalePayment, { type: "payment.failed", eventId: "evt_stale_failed" }),
  );
  assert.equal(staleFailed.status, 200);
  const staleData = dataOf<{ outcome: string; bookingStatus: string }>(staleFailed.json);
  assert.equal(staleData.outcome, "failed");
  assert.equal(staleData.bookingStatus, "expired");
  assert.equal(stalePayment.status, "failed");
  assert.equal(staleBooking.status, "expired");
  assert.equal(staleBooking.paymentStatus, "unpaid");
  assert.equal(staleAllocation.status, "expired");
  assert.equal(store.tickets.length, 0);

  // Replaying the same event after state changes remains idempotent.
  const replay = await sendWebhook(
    webhookPayload(stalePayment, { type: "payment.failed", eventId: "evt_stale_failed" }),
  );
  assert.equal(replay.status, 200);
  assert.equal(dataOf<{ idempotent: boolean }>(replay.json).idempotent, true);
});

// ---------------------------------------------------------------------------
// Delayed success, mismatches, allocation inconsistency and conflicts
// ---------------------------------------------------------------------------

test("delayed success, amount/currency/reference mismatches and allocation problems never confirm", async () => {
  // Delayed success after hold expiry -> pending_verification + expiry, no ticket.
  const expiredBooking = seedBooking({ holdExpiresAt: new Date(Date.now() - 60_000) });
  const expiredAllocation = seedAllocation(expiredBooking, {
    holdExpiresAt: expiredBooking.holdExpiresAt,
  });
  const expiredPayment = seedPayment(expiredBooking);
  const delayed = await sendWebhook(webhookPayload(expiredPayment));
  assert.equal(delayed.status, 200);
  const delayedData = dataOf<{
    outcome: string;
    bookingStatus: string;
    ticketId: string | null;
    payment: Rec;
  }>(delayed.json);
  assert.equal(delayedData.outcome, "pending_verification");
  assert.equal(delayedData.bookingStatus, "expired");
  assert.equal(delayedData.ticketId, null);
  assert.equal(delayedData.payment.status, "pending_verification");
  assert.match(String(delayedData.payment.failureReason), /hold expired/i);
  assert.equal(expiredBooking.status, "expired");
  assert.equal(expiredAllocation.status, "expired");
  assert.equal(store.tickets.length, 0);

  // Success for an already cancelled booking -> pending_verification, no ticket.
  const cancelledBooking = seedBooking({
    status: "cancelled",
    refundStatus: "not_eligible",
    cancelledAt: new Date(),
    cancelReason: "Passenger cancelled",
  });
  seedAllocation(cancelledBooking, { status: "released" });
  const cancelledPayment = seedPayment(cancelledBooking);
  const cancelledSuccess = await sendWebhook(webhookPayload(cancelledPayment));
  assert.equal(cancelledSuccess.status, 200);
  assert.equal(
    dataOf<{ outcome: string }>(cancelledSuccess.json).outcome,
    "pending_verification",
  );
  assert.equal(cancelledPayment.status, "pending_verification");
  assert.equal(cancelledBooking.status, "cancelled");
  assert.equal(store.tickets.length, 0);

  // Amount mismatch.
  const mismatchBooking = seedBooking();
  seedAllocation(mismatchBooking);
  const mismatchPayment = seedPayment(mismatchBooking);
  const amountMismatch = await sendWebhook(
    webhookPayload(mismatchPayment, { eventId: "evt_amount_mismatch", amount: 401 }),
  );
  assert.equal(amountMismatch.status, 200);
  const mismatchData = dataOf<{ outcome: string; payment: Rec }>(amountMismatch.json);
  assert.equal(mismatchData.outcome, "pending_verification");
  assert.equal(mismatchData.payment.status, "pending_verification");
  assert.match(String(mismatchData.payment.failureReason), /amount mismatch/i);
  assert.equal(mismatchBooking.status, "pending_payment");
  assert.equal(store.tickets.length, 0);

  // Currency mismatch.
  const currencyBooking = seedBooking();
  seedAllocation(currencyBooking);
  const currencyPayment = seedPayment(currencyBooking);
  const currencyMismatch = await sendWebhook(
    webhookPayload(currencyPayment, { eventId: "evt_currency_mismatch", currency: "USD" }),
  );
  assert.equal(currencyMismatch.status, 200);
  assert.equal(
    dataOf<{ outcome: string }>(currencyMismatch.json).outcome,
    "pending_verification",
  );
  assert.equal(currencyBooking.status, "pending_payment");

  // Provider transaction reference mismatch.
  const refBooking = seedBooking();
  seedAllocation(refBooking);
  const refPayment = seedPayment(refBooking);
  const refMismatch = await sendWebhook(
    webhookPayload(refPayment, {
      eventId: "evt_ref_mismatch",
      providerOrderId: "PAY-OTHER-REFERENCE",
    }),
  );
  assert.equal(refMismatch.status, 200);
  const refData = dataOf<{ outcome: string; payment: Rec }>(refMismatch.json);
  assert.equal(refData.outcome, "pending_verification");
  assert.match(String(refData.payment.failureReason), /reference mismatch/i);
  assert.equal(refBooking.status, "pending_payment");

  // Missing seat allocation -> inconsistent, pending_verification, no confirm.
  const missingAllocBooking = seedBooking();
  const missingAllocPayment = seedPayment(missingAllocBooking);
  const missingAlloc = await sendWebhook(webhookPayload(missingAllocPayment));
  assert.equal(missingAlloc.status, 200);
  const missingAllocData = dataOf<{ outcome: string; payment: Rec }>(missingAlloc.json);
  assert.equal(missingAllocData.outcome, "pending_verification");
  assert.match(String(missingAllocData.payment.failureReason), /allocation state is inconsistent/i);
  assert.equal(missingAllocBooking.status, "pending_payment");
  assert.equal(missingAllocBooking.paymentStatus, "unpaid");

  // Allocation not held (e.g. already expired) -> inconsistent.
  const expiredAllocBooking = seedBooking();
  seedAllocation(expiredAllocBooking, { status: "expired" });
  const expiredAllocPayment = seedPayment(expiredAllocBooking);
  const expiredAlloc = await sendWebhook(webhookPayload(expiredAllocPayment));
  assert.equal(expiredAlloc.status, 200);
  assert.equal(dataOf<{ outcome: string }>(expiredAlloc.json).outcome, "pending_verification");
  assert.equal(expiredAllocBooking.status, "pending_payment");

  // Conflicting confirmed allocation for the same seat/segment -> pending_verification.
  const conflictBooking = seedBooking();
  const conflictAllocation = seedAllocation(conflictBooking);
  const conflictPayment = seedPayment(conflictBooking);
  const otherConfirmedBooking = seedBooking({
    status: "confirmed",
    paymentStatus: "paid",
    seatIds: [IDS.seat1],
  });
  seedAllocation(otherConfirmedBooking, { status: "confirmed", seatId: IDS.seat1 });
  const conflict = await sendWebhook(webhookPayload(conflictPayment));
  assert.equal(conflict.status, 200);
  const conflictData = dataOf<{ outcome: string; payment: Rec }>(conflict.json);
  assert.equal(conflictData.outcome, "pending_verification");
  assert.match(String(conflictData.payment.failureReason), /inventory conflict/i);
  assert.equal(conflictBooking.status, "pending_payment");
  assert.equal(conflictAllocation.status, "held");
  assert.equal(store.tickets.length, 0);
});

// ---------------------------------------------------------------------------
// SSLCommerz server-side validation
// ---------------------------------------------------------------------------

test("SSLCommerz webhook and verify validate payments server-side via the validation API", async () => {
  const prevProvider = env.PAYMENT_PROVIDER;
  const prevStoreId = env.SSLCOMMERZ_STORE_ID;
  const prevStorePassword = env.SSLCOMMERZ_STORE_PASSWORD;
  const prevSandbox = env.SSLCOMMERZ_SANDBOX;
  const prevFetch = globalThis.fetch;
  env.PAYMENT_PROVIDER = "sslcommerz";
  env.SSLCOMMERZ_STORE_ID = "store_test";
  env.SSLCOMMERZ_STORE_PASSWORD = "secret_store_password";
  env.SSLCOMMERZ_SANDBOX = true;

  const makeValidationFetch = (body: Rec): typeof fetch =>
    (async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

  try {
    // Invalid optional HMAC header is rejected before any provider call.
    let fetchCalls = 0;
    const countingFetch = (async () => {
      fetchCalls += 1;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    await expectAppError(
      handlePaymentWebhook({
        provider: "sslcommerz",
        rawBody: JSON.stringify({ val_id: "V1", tran_id: "T1" }),
        signature: "bad-signature",
        fetchImpl: countingFetch,
      }),
      401,
      "INVALID_WEBHOOK_SIGNATURE",
    );
    assert.equal(fetchCalls, 0);

    // Missing val_id / tran_id.
    await expectAppError(
      handlePaymentWebhook({
        provider: "sslcommerz",
        rawBody: JSON.stringify({ tran_id: "T1" }),
        parsedBody: { tran_id: "T1" },
        fetchImpl: countingFetch,
      }),
      400,
      "VALIDATION_ERROR",
    );

    // Unknown payment reference.
    await expectAppError(
      handlePaymentWebhook({
        provider: "sslcommerz",
        rawBody: JSON.stringify({ val_id: "V1", tran_id: "UNKNOWN-ORDER" }),
        parsedBody: { val_id: "V1", tran_id: "UNKNOWN-ORDER" },
        fetchImpl: countingFetch,
      }),
      404,
      "NOT_FOUND",
    );

    // Valid paid callback.
    const booking = seedBooking();
    const allocation = seedAllocation(booking);
    const payment = seedPayment(booking, {
      provider: "sslcommerz",
      providerOrderId: "PAY-SSL-100",
    });
    const validResult = await handlePaymentWebhook({
      provider: "sslcommerz",
      rawBody: JSON.stringify({ val_id: "VAL-1", tran_id: "PAY-SSL-100" }),
      parsedBody: { val_id: "VAL-1", tran_id: "PAY-SSL-100" },
      fetchImpl: makeValidationFetch({
        status: "VALID",
        val_id: "VAL-1",
        tran_id: "PAY-SSL-100",
        amount: "400.00",
        currency: "BDT",
        store_id: "store_test",
        bank_tran_id: "BANK-1",
      }),
    });
    assert.equal(validResult.outcome, "confirmed");
    assert.equal(payment.status, "paid");
    assert.equal(payment.providerPaymentId, "BANK-1");
    assert.equal(booking.status, "confirmed");
    assert.equal(allocation.status, "confirmed");
    assert.equal(store.tickets.length, 1);

    // Duplicate SSLCommerz event id is idempotent.
    const duplicateResult = await handlePaymentWebhook({
      provider: "sslcommerz",
      rawBody: JSON.stringify({ val_id: "VAL-1", tran_id: "PAY-SSL-100" }),
      parsedBody: { val_id: "VAL-1", tran_id: "PAY-SSL-100" },
      fetchImpl: makeValidationFetch({
        status: "VALID",
        val_id: "VAL-1",
        tran_id: "PAY-SSL-100",
        amount: "400.00",
        currency: "BDT",
        store_id: "store_test",
      }),
    });
    assert.equal(duplicateResult.idempotent, true);
    assert.equal(store.tickets.length, 1);

    // Amount mismatch reported by validation API -> manual reconciliation only.
    const mismatchBooking = seedBooking();
    seedAllocation(mismatchBooking);
    const mismatchPayment = seedPayment(mismatchBooking, {
      provider: "sslcommerz",
      providerOrderId: "PAY-SSL-200",
    });
    const mismatchResult = await handlePaymentWebhook({
      provider: "sslcommerz",
      rawBody: JSON.stringify({ val_id: "VAL-2", tran_id: "PAY-SSL-200" }),
      parsedBody: { val_id: "VAL-2", tran_id: "PAY-SSL-200" },
      fetchImpl: makeValidationFetch({
        status: "VALID",
        val_id: "VAL-2",
        tran_id: "PAY-SSL-200",
        amount: "399.00",
        currency: "BDT",
        store_id: "store_test",
      }),
    });
    assert.equal(mismatchResult.outcome, "pending_verification");
    assert.equal(mismatchPayment.status, "pending_verification");
    assert.equal(mismatchBooking.status, "pending_payment");

    // Store mismatch also requires reconciliation.
    const storeBooking = seedBooking();
    seedAllocation(storeBooking);
    const storePayment = seedPayment(storeBooking, {
      provider: "sslcommerz",
      providerOrderId: "PAY-SSL-250",
    });
    const storeResult = await handlePaymentWebhook({
      provider: "sslcommerz",
      rawBody: JSON.stringify({ val_id: "VAL-25", tran_id: "PAY-SSL-250" }),
      parsedBody: { val_id: "VAL-25", tran_id: "PAY-SSL-250" },
      fetchImpl: makeValidationFetch({
        status: "VALID",
        val_id: "VAL-25",
        tran_id: "PAY-SSL-250",
        amount: "400.00",
        currency: "BDT",
        store_id: "other_store",
      }),
    });
    assert.equal(storeResult.outcome, "pending_verification");
    assert.equal(storePayment.status, "pending_verification");

    // Validation API reports failure -> payment failed, booking not confirmed.
    const failedBooking = seedBooking();
    seedAllocation(failedBooking);
    const failedPayment = seedPayment(failedBooking, {
      provider: "sslcommerz",
      providerOrderId: "PAY-SSL-300",
    });
    const failedResult = await handlePaymentWebhook({
      provider: "sslcommerz",
      rawBody: JSON.stringify({ val_id: "VAL-3", tran_id: "PAY-SSL-300" }),
      parsedBody: { val_id: "VAL-3", tran_id: "PAY-SSL-300" },
      fetchImpl: makeValidationFetch({
        status: "FAILED",
        val_id: "VAL-3",
        tran_id: "PAY-SSL-300",
        amount: "400.00",
        currency: "BDT",
        store_id: "store_test",
      }),
    });
    assert.equal(failedResult.outcome, "failed");
    assert.equal(failedPayment.status, "failed");
    assert.equal(failedBooking.status, "pending_payment");
    assert.equal(failedBooking.paymentStatus, "failed");

    // Validation API returns an unrecognized/incomplete state -> pending_verification.
    const pendingBooking = seedBooking();
    seedAllocation(pendingBooking);
    const pendingPayment = seedPayment(pendingBooking, {
      provider: "sslcommerz",
      providerOrderId: "PAY-SSL-400",
    });
    const pendingResult = await handlePaymentWebhook({
      provider: "sslcommerz",
      rawBody: JSON.stringify({ val_id: "VAL-4", tran_id: "PAY-SSL-400" }),
      parsedBody: { val_id: "VAL-4", tran_id: "PAY-SSL-400" },
      fetchImpl: makeValidationFetch({
        status: "INVALID",
        val_id: "VAL-4",
        tran_id: "PAY-SSL-400",
        amount: "400.00",
        currency: "BDT",
        store_id: "store_test",
      }),
    });
    assert.equal(pendingResult.outcome, "pending_verification");
    assert.equal(pendingPayment.status, "pending_verification");
    assert.equal(pendingBooking.status, "pending_payment");

    // Owner verification endpoint logic (service) confirms via server-side validation.
    const verifyBooking = seedBooking({ seatIds: [IDS.seat2] });
    seedAllocation(verifyBooking);
    const verifyPayment = seedPayment(verifyBooking, {
      provider: "sslcommerz",
      providerOrderId: "PAY-SSL-500",
    });
    globalThis.fetch = makeValidationFetch({
      status: "VALID",
      val_id: "VAL-5",
      tran_id: "PAY-SSL-500",
      amount: "400.00",
      currency: "BDT",
      store_id: "store_test",
      bank_tran_id: "BANK-5",
    });
    const verified = await verifyPaymentForOwner({
      paymentId: String(verifyPayment._id),
      userId: OWNER_ID,
      valId: "VAL-5",
    });
    assert.equal(verified.verified, true);
    assert.equal(verified.payment.status, "paid");
    assert.equal(verified.booking?.status, "confirmed");
    assert.equal(verifyBooking.status, "confirmed");
    assert.equal(store.tickets.length, 2); // valid earlier + this verification

    // Verification with mismatched provider amount never confirms.
    const verifyMismatchBooking = seedBooking();
    seedAllocation(verifyMismatchBooking);
    const verifyMismatchPayment = seedPayment(verifyMismatchBooking, {
      provider: "sslcommerz",
      providerOrderId: "PAY-SSL-600",
    });
    globalThis.fetch = makeValidationFetch({
      status: "VALID",
      val_id: "VAL-6",
      tran_id: "PAY-SSL-600",
      amount: "1.00",
      currency: "BDT",
      store_id: "store_test",
    });
    const mismatchVerified = await verifyPaymentForOwner({
      paymentId: String(verifyMismatchPayment._id),
      userId: OWNER_ID,
      valId: "VAL-6",
    });
    assert.equal(mismatchVerified.verified, false);
    assert.equal(mismatchVerified.payment.status, "pending_verification");
    assert.equal(verifyMismatchBooking.status, "pending_payment");

    // Missing valId for an SSLCommerz payment is rejected.
    const noValBooking = seedBooking();
    const noValPayment = seedPayment(noValBooking, {
      provider: "sslcommerz",
      providerOrderId: "PAY-SSL-700",
    });
    await expectAppError(
      verifyPaymentForOwner({
        paymentId: String(noValPayment._id),
        userId: OWNER_ID,
      }),
      400,
      "VALIDATION_ERROR",
    );
  } finally {
    globalThis.fetch = prevFetch;
    env.PAYMENT_PROVIDER = prevProvider;
    env.SSLCOMMERZ_STORE_ID = prevStoreId;
    env.SSLCOMMERZ_STORE_PASSWORD = prevStorePassword;
    env.SSLCOMMERZ_SANDBOX = prevSandbox;
  }
});

// ---------------------------------------------------------------------------
// Payment read/verify/simulate routes
// ---------------------------------------------------------------------------

test("payment status/list/verify routes enforce ownership, sanitize output and never confirm from client", async () => {
  const booking = seedBooking();
  const allocation = seedAllocation(booking);
  const initiatedPayment = seedPayment(booking, {
    providerCheckoutUrl: "https://sandbox.example/checkout/1",
    idempotencyKey: "secret-idem-key",
    providerEventId: "evt_secret_value",
  });

  const paidBooking = seedConfirmedBooking({ seatIds: [IDS.seat2] });
  const paidPayment = paidBooking.payment;

  const otherBooking = seedBooking({ userId: new mongoose.Types.ObjectId(OTHER_ID) });
  seedAllocation(otherBooking);
  const otherPayment = seedPayment(otherBooking);

  // List scopes to owner and filters/paginates.
  const list = await api("/payments/me?page=1&limit=20", { token: "owner-token" });
  assert.equal(list.status, 200);
  const listData = dataOf<Rec[]>(list.json);
  const listIds = listData.map((p) => String(p._id));
  assert.equal(listData.length, 2);
  assert.ok(listIds.includes(String(initiatedPayment._id)));
  assert.ok(listIds.includes(String(paidPayment._id)));
  assert.equal(listIds.includes(String(otherPayment._id)), false);
  const meta = list.json.meta as { page: number; limit: number; total: number; totalPages: number };
  assert.deepEqual(meta, { page: 1, limit: 20, total: 2, totalPages: 1 });
  assert.equal(JSON.stringify(list.json).includes("secret-idem-key"), false);
  assert.equal(JSON.stringify(list.json).includes("evt_secret_value"), false);
  assert.equal(JSON.stringify(list.json).includes("idempotencyKey"), false);
  assert.equal(JSON.stringify(list.json).includes("providerEventId"), false);

  const filtered = await api("/payments/me?status=paid", { token: "owner-token" });
  assert.equal(filtered.status, 200);
  const filteredData = dataOf<Rec[]>(filtered.json);
  assert.equal(filteredData.length, 1);
  assert.equal(filteredData[0]._id, String(paidPayment._id));

  const badQuery = await api("/payments/me?userId=another", { token: "owner-token" });
  assert.equal(badQuery.status, 400);
  const badLimit = await api("/payments/me?limit=500", { token: "owner-token" });
  assert.equal(badLimit.status, 400);

  // Detail is owner-only and includes safe checkout/booking/refund info.
  const detail = await api(`/payments/${String(initiatedPayment._id)}`, {
    token: "owner-token",
  });
  assert.equal(detail.status, 200);
  const detailData = dataOf<Rec>(detail.json);
  assert.equal(detailData.status, "initiated");
  assert.equal(detailData.checkoutUrl, "https://sandbox.example/checkout/1");
  assert.equal(detailData.transactionRef, initiatedPayment.providerOrderId);
  assert.equal(detailData.refund, null);
  assert.equal(detailData.refundStatus, "not_requested");
  const detailBooking = detailData.booking as Rec;
  assert.equal(detailBooking.id, String(booking._id));
  assert.equal(detailBooking.bookingRef, booking.bookingRef);
  assert.equal(detailBooking.status, "pending_payment");
  assert.equal(JSON.stringify(detail.json).includes("secret-idem-key"), false);
  assert.equal(JSON.stringify(detail.json).includes("evt_secret_value"), false);

  const paidDetail = await api(`/payments/${String(paidPayment._id)}`, {
    token: "owner-token",
  });
  assert.equal(paidDetail.status, 200);
  const paidDetailData = dataOf<Rec>(paidDetail.json);
  assert.equal(paidDetailData.status, "paid");
  assert.equal(paidDetailData.transactionRef, paidPayment.providerPaymentId);

  // Wrong owner / admin cannot read a passenger's payment.
  const foreignDetail = await api(`/payments/${String(initiatedPayment._id)}`, {
    token: "other-token",
  });
  assert.equal(foreignDetail.status, 403);
  const adminDetail = await api(`/payments/${String(initiatedPayment._id)}`, {
    token: "admin-token",
  });
  assert.equal(adminDetail.status, 403);
  const unauthDetail = await api(`/payments/${String(initiatedPayment._id)}`);
  assert.equal(unauthDetail.status, 401);
  const invalidDetail = await api("/payments/not-an-id", { token: "owner-token" });
  assert.equal(invalidDetail.status, 400);
  const missingDetail = await api(
    `/payments/${new mongoose.Types.ObjectId().toString()}`,
    { token: "owner-token" },
  );
  assert.equal(missingDetail.status, 404);

  // Client-side "verify" never confirms a test payment.
  const verifyTest = await api(`/payments/${String(initiatedPayment._id)}/verify`, {
    method: "POST",
    token: "owner-token",
    body: {},
  });
  assert.equal(verifyTest.status, 200);
  const verifyTestData = dataOf<{ verified: boolean; payment: Rec }>(verifyTest.json);
  assert.equal(verifyTestData.verified, false);
  assert.equal(verifyTestData.payment.status, "initiated");
  assert.equal(initiatedPayment.status, "initiated");
  assert.equal(booking.status, "pending_payment");
  assert.equal(store.tickets.length, 0);

  const verifyPaid = await api(`/payments/${String(paidPayment._id)}/verify`, {
    method: "POST",
    token: "owner-token",
    body: {},
  });
  assert.equal(verifyPaid.status, 200);
  assert.equal(dataOf<{ verified: boolean }>(verifyPaid.json).verified, true);

  const verifyForeign = await api(`/payments/${String(initiatedPayment._id)}/verify`, {
    method: "POST",
    token: "other-token",
    body: {},
  });
  assert.equal(verifyForeign.status, 403);
  const verifyInvalid = await api("/payments/bad-id/verify", {
    method: "POST",
    token: "owner-token",
    body: {},
  });
  assert.equal(verifyInvalid.status, 400);
  const verifyMissing = await api(
    `/payments/${new mongoose.Types.ObjectId().toString()}/verify`,
    { method: "POST", token: "owner-token", body: {} },
  );
  assert.equal(verifyMissing.status, 404);

  // Test simulation runs the signed webhook pipeline and confirms once.
  const simulate = await api(`/payments/${String(initiatedPayment._id)}/simulate`, {
    method: "POST",
    token: "owner-token",
    body: { outcome: "success" },
  });
  assert.equal(simulate.status, 200);
  const simulateData = dataOf<{ outcome: string; ticketId: string | null; payment: Rec }>(
    simulate.json,
  );
  assert.equal(simulateData.outcome, "confirmed");
  assert.ok(simulateData.ticketId);
  assert.equal(simulateData.payment.status, "paid");
  assert.equal(booking.status, "confirmed");
  assert.equal(booking.paymentStatus, "paid");
  assert.equal(allocation.status, "confirmed");
  assert.equal(store.tickets.length, 1);

  // Re-simulating a settled payment is rejected.
  const simulateAgain = await api(`/payments/${String(initiatedPayment._id)}/simulate`, {
    method: "POST",
    token: "owner-token",
    body: { outcome: "success" },
  });
  assert.equal(simulateAgain.status, 422);
  assert.equal(errorCode(simulateAgain.json), "BUSINESS_RULE_VIOLATION");

  // Cannot simulate another user's payment.
  const foreignSimulate = await api(`/payments/${String(paidPayment._id)}/simulate`, {
    method: "POST",
    token: "other-token",
    body: { outcome: "failed" },
  });
  assert.equal(foreignSimulate.status, 403);

  // Invalid outcome is rejected by schema.
  const invalidOutcome = await api(`/payments/${String(otherPayment._id)}/simulate`, {
    method: "POST",
    token: "other-token",
    body: { outcome: "bogus" },
  });
  assert.equal(invalidOutcome.status, 400);

  // Non-test provider cannot be simulated.
  const sslBooking = seedBooking();
  seedAllocation(sslBooking);
  const sslPayment = seedPayment(sslBooking, {
    provider: "sslcommerz",
    providerOrderId: "PAY-SSL-SIM",
  });
  const sslSimulate = await api(`/payments/${String(sslPayment._id)}/simulate`, {
    method: "POST",
    token: "owner-token",
    body: { outcome: "success" },
  });
  assert.equal(sslSimulate.status, 422);

  // Production disables simulation entirely (404).
  const prodBooking = seedBooking();
  seedAllocation(prodBooking);
  const prodPayment = seedPayment(prodBooking);
  const prevNodeEnv = env.NODE_ENV;
  env.NODE_ENV = "production";
  try {
    const prodSimulate = await api(`/payments/${String(prodPayment._id)}/simulate`, {
      method: "POST",
      token: "owner-token",
      body: { outcome: "success" },
    });
    assert.equal(prodSimulate.status, 404);
  } finally {
    env.NODE_ENV = prevNodeEnv;
  }

  // amount_mismatch simulation never confirms.
  const mismatchSimBooking = seedBooking();
  seedAllocation(mismatchSimBooking);
  const mismatchSimPayment = seedPayment(mismatchSimBooking);
  const mismatchSimulate = await api(
    `/payments/${String(mismatchSimPayment._id)}/simulate`,
    { method: "POST", token: "owner-token", body: { outcome: "amount_mismatch" } },
  );
  assert.equal(mismatchSimulate.status, 200);
  assert.equal(
    dataOf<{ outcome: string }>(mismatchSimulate.json).outcome,
    "pending_verification",
  );
  assert.equal(mismatchSimBooking.status, "pending_payment");

  // failed/cancelled simulation closes payment but keeps booking pending.
  const failedSimBooking = seedBooking();
  seedAllocation(failedSimBooking);
  const failedSimPayment = seedPayment(failedSimBooking);
  const failedSimulate = await api(`/payments/${String(failedSimPayment._id)}/simulate`, {
    method: "POST",
    token: "owner-token",
    body: { outcome: "failed" },
  });
  assert.equal(failedSimulate.status, 200);
  assert.equal(dataOf<{ outcome: string }>(failedSimulate.json).outcome, "failed");
  assert.equal(failedSimPayment.status, "failed");
  assert.equal(failedSimBooking.paymentStatus, "failed");

  const cancelledSimBooking = seedBooking();
  seedAllocation(cancelledSimBooking);
  const cancelledSimPayment = seedPayment(cancelledSimBooking);
  const cancelledSimulate = await api(
    `/payments/${String(cancelledSimPayment._id)}/simulate`,
    { method: "POST", token: "owner-token", body: { outcome: "cancelled" } },
  );
  assert.equal(cancelledSimulate.status, 200);
  assert.equal(dataOf<{ outcome: string }>(cancelledSimulate.json).outcome, "cancelled");
  assert.equal(cancelledSimPayment.status, "cancelled");
  assert.equal(cancelledSimBooking.paymentStatus, "failed");
});

// ---------------------------------------------------------------------------
// Digital tickets & verification
// ---------------------------------------------------------------------------

test("ticket QR signing, owner view, lazy issuance and admin verification behave safely", async () => {
  const { booking } = seedConfirmedBooking();
  seedPassenger(booking);
  const { ticket, qrPayload } = seedTicket(booking);

  // Owner reads own ticket: QR payload present, stored hash never exposed.
  const ownerView = await api(`/tickets/${String(ticket._id)}`, { token: "owner-token" });
  assert.equal(ownerView.status, 200);
  const ownerData = dataOf<Rec>(ownerView.json);
  assert.equal(ownerData.ticketRef, ticket.ticketRef);
  assert.equal(ownerData.status, "active");
  assert.equal(ownerData.qrPayload, qrPayload);
  assert.equal(JSON.stringify(ownerView.json).includes("qrTokenHash"), false);
  assert.equal((ownerData.journey as Rec).durationMinutes, 120);

  const foreignView = await api(`/tickets/${String(ticket._id)}`, { token: "other-token" });
  assert.equal(foreignView.status, 403);
  const adminOwnerOnly = await api(`/tickets/${String(ticket._id)}`, { token: "admin-token" });
  assert.equal(adminOwnerOnly.status, 403);

  // Verification requires admin/super_admin role.
  const unauthVerify = await api("/tickets/verify", {
    method: "POST",
    body: { qrPayload },
  });
  assert.equal(unauthVerify.status, 401);
  const passengerVerify = await api("/tickets/verify", {
    method: "POST",
    token: "owner-token",
    body: { qrPayload },
  });
  assert.equal(passengerVerify.status, 403);

  // Valid QR verification returns required journey/passenger info only.
  const valid = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { qrPayload },
  });
  assert.equal(valid.status, 200);
  const validData = dataOf<Rec>(valid.json);
  assert.equal(validData.valid, true);
  assert.equal(validData.code, "VALID");
  assert.equal(validData.verificationMethod, "qr");
  const verifiedTicket = validData.ticket as Rec;
  assert.equal(verifiedTicket.ticketRef, ticket.ticketRef);
  assert.equal(verifiedTicket.status, "active");
  const verifiedBooking = verifiedTicket.booking as Rec;
  assert.equal(verifiedBooking.id, String(booking._id));
  assert.equal(verifiedBooking.bookingRef, booking.bookingRef);
  assert.equal(verifiedBooking.status, "confirmed");
  const journey = verifiedTicket.journey as Rec;
  assert.equal((journey.from as Rec).code, "DHA");
  assert.equal((journey.to as Rec).code, "CTG");
  assert.equal(((journey.train as Rec) ?? {}).trainNumber, "701");
  const seats = verifiedTicket.seats as Rec[];
  assert.equal(seats[0].coachCode, "A1");
  assert.equal(seats[0].seatNumber, "12");
  const passengers = verifiedTicket.passengers as Rec[];
  assert.equal(passengers[0].fullName, "Amina Rahman");
  assert.equal(JSON.stringify(valid.json).includes("qrTokenHash"), false);

  // Super admin can verify as well, by ticket reference only.
  const refVerify = await api("/tickets/verify", {
    method: "POST",
    token: "super-token",
    body: { ticketRef: ticket.ticketRef },
  });
  assert.equal(refVerify.status, 200);
  const refData = dataOf<Rec>(refVerify.json);
  assert.equal(refData.valid, true);
  assert.equal(refData.verificationMethod, "reference");

  // Tampered signature, malformed payload, unknown reference.
  const lastChar = qrPayload.slice(-1);
  const tampered = `${qrPayload.slice(0, -1)}${lastChar === "0" ? "1" : "0"}`;
  const tamperedVerify = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { qrPayload: tampered },
  });
  assert.equal(tamperedVerify.status, 200);
  assert.equal(dataOf<Rec>(tamperedVerify.json).valid, false);
  assert.equal(dataOf<Rec>(tamperedVerify.json).code, "INVALID_SIGNATURE");

  const malformed = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { qrPayload: "not-a-ticket-qr" },
  });
  assert.equal(malformed.status, 200);
  assert.equal(dataOf<Rec>(malformed.json).code, "INVALID_QR_FORMAT");

  const unknownRef = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { ticketRef: "TKT-20261218-DEADBEEF" },
  });
  assert.equal(unknownRef.status, 200);
  assert.equal(dataOf<Rec>(unknownRef.json).valid, false);
  assert.equal(dataOf<Rec>(unknownRef.json).code, "TICKET_NOT_FOUND");

  // Body validation: neither field, or malformed reference.
  const emptyVerify = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: {},
  });
  assert.equal(emptyVerify.status, 400);
  const badRef = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { ticketRef: "bad-ref" },
  });
  assert.equal(badRef.status, 400);

  // Lazy issuance for confirmed bookings and idempotency on repeat reads.
  const lazy = seedConfirmedBooking();
  const listBefore = await api("/tickets/me", { token: "owner-token" });
  assert.equal(listBefore.status, 200);
  const lazyTickets = dataOf<Rec[]>(listBefore.json);
  assert.equal(lazyTickets.length, 2);
  const lazyTicket = lazyTickets.find((t) => t.bookingId === String(lazy.booking._id));
  assert.ok(lazyTicket);
  assert.match(String(lazyTicket.qrPayload), /^RLT1:TKT-\d{8}-[A-F0-9]{8}:[a-f0-9]{32}$/);
  assert.equal(store.tickets.length, 2);
  const listAgain = await api("/tickets/me", { token: "owner-token" });
  assert.equal(listAgain.status, 200);
  assert.equal(dataOf<Rec[]>(listAgain.json).length, 2);
  assert.equal(store.tickets.length, 2);

  // Verify lazy-issued payload works too.
  const lazyVerify = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { qrPayload: lazyTicket.qrPayload },
  });
  assert.equal(lazyVerify.status, 200);
  assert.equal(dataOf<Rec>(lazyVerify.json).valid, true);

  // Ticket for non-confirmed booking is not active (and gets cancelled).
  const pendingBooking = seedBooking();
  const pendingTicketSeed = seedTicket(pendingBooking);
  const inactiveVerify = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { qrPayload: pendingTicketSeed.qrPayload },
  });
  assert.equal(inactiveVerify.status, 200);
  assert.equal(dataOf<Rec>(inactiveVerify.json).valid, false);
  assert.equal(dataOf<Rec>(inactiveVerify.json).code, "TICKET_NOT_ACTIVE");
  assert.equal(pendingTicketSeed.ticket.status, "cancelled");

  // Explicitly cancelled ticket is not active.
  const cancelledTicketSeed = seedTicket(booking, { status: "cancelled" });
  const cancelledVerify = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { ticketRef: cancelledTicketSeed.ticket.ticketRef },
  });
  assert.equal(cancelledVerify.status, 200);
  assert.equal(dataOf<Rec>(cancelledVerify.json).code, "TICKET_NOT_ACTIVE");

  // Missing booking reference.
  const orphanBooking = seedBooking({ status: "confirmed", paymentStatus: "paid" });
  const orphanSeed = seedTicket(orphanBooking);
  store.bookings = store.bookings.filter((b) => b._id !== orphanBooking._id);
  const orphanVerify = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { ticketRef: orphanSeed.ticket.ticketRef },
  });
  assert.equal(orphanVerify.status, 200);
  assert.equal(dataOf<Rec>(orphanVerify.json).valid, false);
  assert.equal(dataOf<Rec>(orphanVerify.json).code, "BOOKING_NOT_FOUND");
});

// ---------------------------------------------------------------------------
// Cancellation & refund creation
// ---------------------------------------------------------------------------

test("paid confirmed cancellation creates exactly one refund, releases seats and cancels tickets", async () => {
  const { booking, allocation, payment } = seedConfirmedBooking();
  seedPassenger(booking);
  const { ticket } = seedTicket(booking);

  // Other passenger cannot cancel.
  const foreignCancel = await api(`/bookings/${String(booking._id)}/cancel`, {
    method: "POST",
    token: "other-token",
    body: { reason: "Not mine" },
  });
  assert.equal(foreignCancel.status, 403);
  assert.equal(booking.status, "confirmed");
  assert.equal(store.refunds.length, 0);

  const cancel = await api(`/bookings/${String(booking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: { reason: "Change of plan" },
  });
  assert.equal(cancel.status, 200);
  const cancelledBooking = dataOf<{ booking: Rec }>(cancel.json).booking;
  assert.equal(cancelledBooking.status, "cancelled");
  assert.equal(cancelledBooking.refundStatus, "requested");
  assert.equal(cancelledBooking.cancelReason, "Change of plan");
  const refund = cancelledBooking.refund as Rec;
  assert.ok(refund);
  assert.equal(refund.bookingId, String(booking._id));
  assert.equal(refund.paymentId, String(payment._id));
  assert.equal(refund.amount, 400);
  assert.equal(refund.currency, "BDT");
  assert.equal(refund.status, "requested");
  assert.equal(refund.reason, "Change of plan");
  assert.equal((cancelledBooking.cancellation as Rec).refundPolicy, "refund_requested");

  // Store consistency: one refund, seats released, ticket cancelled, payment still paid.
  assert.equal(store.refunds.length, 1);
  assert.equal(allocation.status, "released");
  assert.ok(allocation.releasedAt instanceof Date);
  assert.equal(ticket.status, "cancelled");
  assert.equal(payment.status, "paid");
  assert.equal(booking.status, "cancelled");
  assert.equal(booking.refundStatus, "requested");

  // Booking detail includes serialized refund and cancelled ticket summary.
  const detail = await api(`/bookings/${String(booking._id)}`, { token: "owner-token" });
  assert.equal(detail.status, 200);
  const detailData = dataOf<Rec>(detail.json);
  assert.equal((detailData.booking as Rec).refundStatus, "requested");
  assert.equal((detailData.refund as Rec).status, "requested");
  assert.equal((detailData.refund as Rec).amount, 400);
  assert.equal((detailData.ticket as Rec).status, "cancelled");
  assert.equal((detailData.allocations as Rec[])[0].status, "released");
  assert.equal((detailData.passengers as Rec[])[0].fullName, "Amina Rahman");

  // Duplicate cancellation is rejected and does not create another refund.
  const duplicate = await api(`/bookings/${String(booking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: {},
  });
  assert.equal(duplicate.status, 422);
  assert.equal(errorCode(duplicate.json), "BUSINESS_RULE_VIOLATION");
  assert.equal(store.refunds.length, 1);

  // Ticket is no longer served as active to the passenger or verifier.
  const ticketView = await api(`/tickets/${String(ticket._id)}`, { token: "owner-token" });
  assert.equal(ticketView.status, 200);
  assert.equal(dataOf<Rec>(ticketView.json).status, "cancelled");
  assert.equal(dataOf<Rec>(ticketView.json).qrPayload, null);

  const verify = await api("/tickets/verify", {
    method: "POST",
    token: "admin-token",
    body: { ticketRef: ticket.ticketRef },
  });
  assert.equal(verify.status, 200);
  assert.equal(dataOf<Rec>(verify.json).valid, false);
  assert.equal(dataOf<Rec>(verify.json).code, "TICKET_NOT_ACTIVE");

  const myTickets = await api("/tickets/me", { token: "owner-token" });
  assert.equal(myTickets.status, 200);
  assert.equal(dataOf<Rec[]>(myTickets.json).length, 0);
});

test("pending unpaid cancellation releases hold without refund; cutoff and expired holds reject", async () => {
  // Pending unpaid booking with an open initiated payment attempt.
  const pendingBooking = seedBooking({ paymentStatus: "pending" });
  const pendingAllocation = seedAllocation(pendingBooking);
  const initiatedPayment = seedPayment(pendingBooking);
  const pendingCancel = await api(`/bookings/${String(pendingBooking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: {},
  });
  assert.equal(pendingCancel.status, 200);
  const pendingCancelled = dataOf<{ booking: Rec }>(pendingCancel.json).booking;
  assert.equal(pendingCancelled.status, "cancelled");
  assert.equal(pendingCancelled.refundStatus, "not_eligible");
  assert.equal(pendingCancelled.refund, null);
  assert.equal(store.refunds.length, 0);
  assert.equal(pendingAllocation.status, "released");
  assert.equal(initiatedPayment.status, "cancelled");

  // Confirmed booking inside the 2-hour cutoff cannot be cancelled (or refunded).
  const occurrence = store.occurrences[0];
  const originalDeparture = occurrence.departureAt;
  occurrence.departureAt = new Date(Date.now() + 60 * 60 * 1000);
  try {
    const { booking, allocation, payment } = seedConfirmedBooking();
    seedTicket(booking);
    const cutoff = await api(`/bookings/${String(booking._id)}/cancel`, {
      method: "POST",
      token: "owner-token",
      body: {},
    });
    assert.equal(cutoff.status, 422);
    assert.equal(errorCode(cutoff.json), "BUSINESS_RULE_VIOLATION");
    assert.match(
      ((cutoff.json.error as Rec).message as string) ?? "",
      /2 hours/,
    );
    assert.equal(booking.status, "confirmed");
    assert.equal(booking.refundStatus, "not_requested");
    assert.equal(allocation.status, "confirmed");
    assert.equal(payment.status, "paid");
    assert.equal(store.refunds.length, 0);
  } finally {
    occurrence.departureAt = originalDeparture;
  }

  // Pending booking whose hold has expired persists expiry and rejects cancel.
  const staleBooking = seedBooking({ holdExpiresAt: new Date(Date.now() - 60_000) });
  const staleAllocation = seedAllocation(staleBooking, {
    holdExpiresAt: staleBooking.holdExpiresAt,
  });
  const staleCancel = await api(`/bookings/${String(staleBooking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: {},
  });
  assert.equal(staleCancel.status, 422);
  assert.equal(errorCode(staleCancel.json), "BUSINESS_RULE_VIOLATION");
  assert.equal(staleBooking.status, "expired");
  assert.equal(staleBooking.paymentStatus, "unpaid");
  assert.equal(staleAllocation.status, "expired");
  assert.equal(store.refunds.length, 0);
});

test("confirmed paid cancellation without a paid payment record refunds booking total", async () => {
  const booking = seedBooking({ status: "confirmed", paymentStatus: "paid" });
  seedAllocation(booking, { status: "confirmed" });
  const cancel = await api(`/bookings/${String(booking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: {},
  });
  assert.equal(cancel.status, 200);
  const refund = dataOf<{ booking: Rec }>(cancel.json).booking.refund as Rec;
  assert.equal(refund.paymentId, null);
  assert.equal(refund.amount, 400);
  assert.equal(refund.status, "requested");
  assert.equal(store.refunds.length, 1);
});

// ---------------------------------------------------------------------------
// Admin refund tracking
// ---------------------------------------------------------------------------

test("admin refund endpoints list/filter/enrich and enforce role + idempotency", async () => {
  const { booking, payment } = seedConfirmedBooking();
  const cancel = await api(`/bookings/${String(booking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: { reason: "Refund test" },
  });
  assert.equal(cancel.status, 200);
  const refundId = String((dataOf<{ booking: Rec }>(cancel.json).booking.refund as Rec)._id);

  // Access control.
  const unauth = await api("/admin/refunds");
  assert.equal(unauth.status, 401);
  const asPassenger = await api("/admin/refunds", { token: "owner-token" });
  assert.equal(asPassenger.status, 403);

  const list = await api("/admin/refunds?page=1&limit=10", { token: "admin-token" });
  assert.equal(list.status, 200);
  const rows = dataOf<Rec[]>(list.json);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]._id, refundId);
  assert.equal(rows[0].status, "requested");
  assert.equal(rows[0].amount, 400);
  assert.equal((rows[0].booking as Rec).bookingRef, booking.bookingRef);
  assert.equal((rows[0].booking as Rec).status, "cancelled");
  assert.equal((rows[0].booking as Rec).refundStatus, "requested");
  assert.equal((rows[0].payment as Rec).id, String(payment._id));
  assert.equal((rows[0].payment as Rec).status, "paid");
  assert.equal((rows[0].payment as Rec).transactionRef, payment.providerPaymentId);
  assert.deepEqual(list.json.meta, { page: 1, limit: 10, total: 1, totalPages: 1 });

  const superList = await api("/admin/refunds", { token: "super-token" });
  assert.equal(superList.status, 200);
  assert.equal(dataOf<Rec[]>(superList.json).length, 1);

  const filteredRequested = await api("/admin/refunds?status=requested", {
    token: "admin-token",
  });
  assert.equal(filteredRequested.status, 200);
  assert.equal(dataOf<Rec[]>(filteredRequested.json).length, 1);
  const filteredRefunded = await api("/admin/refunds?status=refunded", {
    token: "admin-token",
  });
  assert.equal(filteredRefunded.status, 200);
  assert.equal(dataOf<Rec[]>(filteredRefunded.json).length, 0);
  const badFilter = await api("/admin/refunds?status=bogus", { token: "admin-token" });
  assert.equal(badFilter.status, 400);

  // Detail endpoint.
  const detail = await api(`/admin/refunds/${refundId}`, { token: "admin-token" });
  assert.equal(detail.status, 200);
  assert.equal(dataOf<Rec>(detail.json)._id, refundId);
  const detailInvalid = await api("/admin/refunds/bad-id", { token: "admin-token" });
  assert.equal(detailInvalid.status, 400);
  const detailMissing = await api(
    `/admin/refunds/${new mongoose.Types.ObjectId().toString()}`,
    { token: "admin-token" },
  );
  assert.equal(detailMissing.status, 404);
});

test("refund status transitions stay consistent with booking and payment and reject invalid updates", async () => {
  // Scenario 1: requested -> processing -> refunded.
  const first = seedConfirmedBooking();
  seedPassenger(first.booking);
  const firstCancel = await api(`/bookings/${String(first.booking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: {},
  });
  assert.equal(firstCancel.status, 200);
  const firstRefundId = String(
    (dataOf<{ booking: Rec }>(firstCancel.json).booking.refund as Rec)._id,
  );

  // Role check and Idempotency-Key requirement.
  const asPassenger = await api(`/admin/refunds/${firstRefundId}`, {
    method: "PATCH",
    token: "owner-token",
    body: { status: "processing" },
    headers: { "Idempotency-Key": "refund-key-passenger" },
  });
  assert.equal(asPassenger.status, 403);

  const missingKey = await api(`/admin/refunds/${firstRefundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "processing" },
  });
  assert.equal(missingKey.status, 400);
  assert.equal(errorCode(missingKey.json), "VALIDATION_ERROR");

  const invalidBody = await api(`/admin/refunds/${firstRefundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "refunded", extra: true },
    headers: { "Idempotency-Key": "refund-key-invalid" },
  });
  assert.equal(invalidBody.status, 400);

  const invalidStatus = await api(`/admin/refunds/${firstRefundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "unknown" },
    headers: { "Idempotency-Key": "refund-key-invalid-status" },
  });
  assert.equal(invalidStatus.status, 400);

  const processing = await api(`/admin/refunds/${firstRefundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "processing", note: "Sent to bank" },
    headers: { "Idempotency-Key": "refund-key-1" },
  });
  assert.equal(processing.status, 200);
  const processingData = dataOf<{
    refund: Rec;
    idempotent: boolean;
    bookingRefundStatus: string;
    paymentStatus: string | null;
  }>(processing.json);
  assert.equal(processingData.refund.status, "processing");
  assert.equal(processingData.refund.note, "Sent to bank");
  assert.equal(processingData.idempotent, false);
  assert.equal(processingData.bookingRefundStatus, "processing");
  assert.equal(processingData.paymentStatus, null);
  assert.equal("idempotencyKey" in processingData, false);
  assert.equal(first.booking.refundStatus, "processing");
  assert.equal(first.payment.status, "paid");

  // Re-applying the same status is an idempotent no-op.
  const processingAgain = await api(`/admin/refunds/${firstRefundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "processing" },
    headers: { "Idempotency-Key": "refund-key-1b" },
  });
  assert.equal(processingAgain.status, 200);
  assert.equal(dataOf<{ idempotent: boolean }>(processingAgain.json).idempotent, true);
  assert.equal(first.booking.refundStatus, "processing");

  // Completing the refund marks booking + paid payment refunded atomically.
  const refunded = await api(`/admin/refunds/${firstRefundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: {
      status: "refunded",
      providerRefundId: "RF-900",
      note: "Refunded to source",
    },
    headers: { "Idempotency-Key": "refund-key-2" },
  });
  assert.equal(refunded.status, 200);
  const refundedData = dataOf<{
    refund: Rec;
    idempotent: boolean;
    bookingRefundStatus: string;
    paymentStatus: string;
  }>(refunded.json);
  assert.equal(refundedData.refund.status, "refunded");
  assert.equal(refundedData.refund.providerRefundId, "RF-900");
  assert.equal(refundedData.refund.note, "Refunded to source");
  assert.ok(refundedData.refund.processedAt);
  assert.equal(refundedData.idempotent, false);
  assert.equal(refundedData.bookingRefundStatus, "refunded");
  assert.equal(refundedData.paymentStatus, "refunded");
  assert.equal(first.booking.refundStatus, "refunded");
  assert.equal(first.payment.status, "refunded");

  const processedAt = refundedData.refund.processedAt;

  // Same status on a terminal refund is still an idempotent no-op.
  const refundedAgain = await api(`/admin/refunds/${firstRefundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "refunded" },
    headers: { "Idempotency-Key": "refund-key-3" },
  });
  assert.equal(refundedAgain.status, 200);
  const refundedAgainData = dataOf<{ refund: Rec; idempotent: boolean }>(refundedAgain.json);
  assert.equal(refundedAgainData.idempotent, true);
  assert.equal(refundedAgainData.refund.processedAt, processedAt);

  // Backward/out-of-terminal transitions are rejected without state change.
  for (const target of ["processing", "failed", "requested"]) {
    const invalid = await api(`/admin/refunds/${firstRefundId}`, {
      method: "PATCH",
      token: "admin-token",
      body: { status: target },
      headers: { "Idempotency-Key": `refund-key-invalid-${target}` },
    });
    assert.equal(invalid.status, 422, `refunded -> ${target} must be rejected`);
    assert.equal(errorCode(invalid.json), "BUSINESS_RULE_VIOLATION");
  }
  assert.equal(first.payment.status, "refunded");
  assert.equal(first.booking.refundStatus, "refunded");

  // Payment status view reflects refunded payment and refund record.
  const paymentDetail = await api(`/payments/${String(first.payment._id)}`, {
    token: "owner-token",
  });
  assert.equal(paymentDetail.status, 200);
  const paymentDetailData = dataOf<Rec>(paymentDetail.json);
  assert.equal(paymentDetailData.status, "refunded");
  assert.equal((paymentDetailData.refund as Rec).status, "refunded");
  assert.equal((paymentDetailData.booking as Rec).refundStatus, "refunded");

  // Scenario 2: requested -> failed keeps payment paid and is terminal.
  const second = seedConfirmedBooking();
  const secondCancel = await api(`/bookings/${String(second.booking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: {},
  });
  const secondRefundId = String(
    (dataOf<{ booking: Rec }>(secondCancel.json).booking.refund as Rec)._id,
  );
  const failed = await api(`/admin/refunds/${secondRefundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "failed", note: "Bank rejected the transfer" },
    headers: { "Idempotency-Key": "refund-failed-1" },
  });
  assert.equal(failed.status, 200);
  const failedData = dataOf<{ refund: Rec; paymentStatus: string | null }>(failed.json);
  assert.equal(failedData.refund.status, "failed");
  assert.equal(failedData.refund.failureReason, "Bank rejected the transfer");
  assert.ok(failedData.refund.processedAt);
  assert.equal(failedData.paymentStatus, null);
  assert.equal(second.booking.refundStatus, "failed");
  assert.equal(second.payment.status, "paid");

  const fromFailed = await api(`/admin/refunds/${secondRefundId}`, {
    method: "PATCH",
    token: "admin-token",
    body: { status: "refunded" },
    headers: { "Idempotency-Key": "refund-failed-2" },
  });
  assert.equal(fromFailed.status, 422);
  assert.equal(errorCode(fromFailed.json), "BUSINESS_RULE_VIOLATION");
  assert.equal(second.payment.status, "paid");

  // Scenario 3: requested -> refunded directly also updates payment + booking.
  const third = seedConfirmedBooking({ status: "cancelled", refundStatus: "requested" });
  const thirdRefund = seedRefund(third.booking, third.payment);
  const direct = await api(`/admin/refunds/${String(thirdRefund._id)}`, {
    method: "PATCH",
    token: "super-token",
    body: { status: "refunded" },
    headers: { "Idempotency-Key": "refund-direct-1" },
  });
  assert.equal(direct.status, 200);
  assert.equal(dataOf<{ refund: Rec }>(direct.json).refund.status, "refunded");
  assert.equal(third.booking.refundStatus, "refunded");
  assert.equal(third.payment.status, "refunded");

  // Unknown refund id.
  const missing = await api(
    `/admin/refunds/${new mongoose.Types.ObjectId().toString()}`,
    {
      method: "PATCH",
      token: "admin-token",
      body: { status: "processing" },
      headers: { "Idempotency-Key": "refund-missing" },
    },
  );
  assert.equal(missing.status, 404);
});

// ---------------------------------------------------------------------------
// Booking detail: refund display + lazy expiry
// ---------------------------------------------------------------------------

test("booking detail exposes refund/ticket info and lazily expires stale pending holds", async () => {
  // Expired pending hold is lazily expired with its allocation on detail read.
  const staleBooking = seedBooking({ holdExpiresAt: new Date(Date.now() - 60_000) });
  const staleAllocation = seedAllocation(staleBooking, {
    holdExpiresAt: staleBooking.holdExpiresAt,
  });
  const staleDetail = await api(`/bookings/${String(staleBooking._id)}`, {
    token: "owner-token",
  });
  assert.equal(staleDetail.status, 200);
  const staleData = dataOf<Rec>(staleDetail.json);
  assert.equal((staleData.booking as Rec).status, "expired");
  assert.equal((staleData.booking as Rec).paymentStatus, "unpaid");
  assert.equal((staleData.allocations as Rec[])[0].status, "expired");
  assert.equal(staleData.refund, null);
  assert.equal(staleAllocation.status, "expired");

  // Active hold is not expired, no refund present.
  const activeBooking = seedBooking();
  seedAllocation(activeBooking, { holdExpiresAt: activeBooking.holdExpiresAt });
  const activeDetail = await api(`/bookings/${String(activeBooking._id)}`, {
    token: "owner-token",
  });
  assert.equal(activeDetail.status, 200);
  assert.equal((dataOf<Rec>(activeDetail.json).booking as Rec).status, "pending_payment");
  assert.equal(dataOf<Rec>(activeDetail.json).refund, null);
});

test("booking detail returns refund record and ticket after paid cancellation", async () => {
  const { booking } = seedConfirmedBooking();
  seedPassenger(booking);
  const { ticket } = seedTicket(booking);

  const detailBefore = await api(`/bookings/${String(booking._id)}`, { token: "owner-token" });
  assert.equal(detailBefore.status, 200);
  const beforeData = dataOf<Rec>(detailBefore.json);
  assert.equal((beforeData.ticket as Rec).ticketRef, ticket.ticketRef);
  assert.equal((beforeData.ticket as Rec).status, "active");
  assert.equal(JSON.stringify(detailBefore.json).includes("qrTokenHash"), false);
  assert.equal(beforeData.refund, null);

  const cancel = await api(`/bookings/${String(booking._id)}/cancel`, {
    method: "POST",
    token: "owner-token",
    body: { reason: "Trip postponed" },
  });
  assert.equal(cancel.status, 200);

  const detailAfter = await api(`/bookings/${String(booking._id)}`, { token: "owner-token" });
  assert.equal(detailAfter.status, 200);
  const afterData = dataOf<Rec>(detailAfter.json);
  assert.equal((afterData.booking as Rec).status, "cancelled");
  assert.equal((afterData.booking as Rec).refundStatus, "requested");
  const refund = afterData.refund as Rec;
  assert.ok(refund);
  assert.equal(refund.status, "requested");
  assert.equal(refund.amount, 400);
  assert.equal(refund.reason, "Trip postponed");
  assert.equal((afterData.ticket as Rec).status, "cancelled");

  // Other passenger cannot read the booking detail.
  const foreign = await api(`/bookings/${String(booking._id)}`, { token: "other-token" });
  assert.equal(foreign.status, 403);
});
