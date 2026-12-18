import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import mongoose from "mongoose";
import { app } from "../app";
import { hashSessionToken } from "../lib/auth";
import { SessionModel } from "../models/session.model";
import { UserModel } from "../models/user.model";
import { BookingModel } from "../models/booking.model";
import { ServiceOccurrenceModel } from "../models/service-occurrence.model";
import { SeatModel } from "../models/seat.model";
import { StationModel } from "../models/station.model";
import { RouteModel } from "../models/route.model";
import { TrainModel } from "../models/train.model";
import { PassengerModel } from "../models/passenger.model";
import { SeatAllocationModel } from "../models/seat-allocation.model";
import { TicketModel } from "../models/ticket.model";
import { PaymentModel } from "../models/payment.model";
import { hashPassword } from "../lib/auth";

const OWNER_ID = "507f1f77bcf86cd799439011";
const OTHER_ID = "507f1f77bcf86cd799439012";

const oid = (suffix: string) => new mongoose.Types.ObjectId(`507f1f77bcf86cd79943${suffix}`);

type QueryMock = {
  select: (...args: unknown[]) => QueryMock;
  sort: (...args: unknown[]) => QueryMock;
  skip: (...args: unknown[]) => QueryMock;
  limit: (...args: unknown[]) => QueryMock;
  session: (...args: unknown[]) => QueryMock;
  populate: (...args: unknown[]) => QueryMock;
  lean: () => Promise<unknown>;
  then: (onFulfilled?: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) => Promise<unknown>;
};

function mockQuery(value: unknown): QueryMock {
  const query: QueryMock = {
    select: () => query,
    sort: () => query,
    skip: () => query,
    limit: () => query,
    session: () => query,
    populate: () => query,
    lean: async () => value,
    then: (onFulfilled, onRejected) => Promise.resolve(value).then(onFulfilled, onRejected),
  };
  return query;
}

function toId(value: unknown): string {
  return (value as { toString(): string }).toString();
}

function makeUser(id: string, role: "passenger" | "admin" | "super_admin" = "passenger") {
  return {
    _id: new mongoose.Types.ObjectId(id),
    name: role === "passenger" ? "Amina Rahman" : "Admin User",
    email: `${id}@example.com`,
    phone: "01700000000",
    role,
    status: "active",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    lastLoginAt: new Date("2026-01-03T00:00:00.000Z"),
  };
}

type State = {
  users: Record<string, ReturnType<typeof makeUser> & { passwordHash?: string; save?: () => Promise<void> }>;
  bookingById: unknown;
  bookingsFind: (filter: Record<string, unknown>) => unknown[];
  bookingCount: number;
  occurrences: unknown[];
  seats: unknown[];
  stations: unknown[];
  routes: unknown[];
  trains: unknown[];
  passengers: unknown[];
  allocations: unknown[];
  ticketById: unknown;
  paymentById: unknown;
  payments: unknown[];
  paymentCount: number;
  lastBookingFilter: Record<string, unknown> | null;
  lastUpdate: Record<string, unknown> | null;
};

const state: State = {
  users: {},
  bookingById: null,
  bookingsFind: () => [],
  bookingCount: 0,
  occurrences: [],
  seats: [],
  stations: [],
  routes: [],
  trains: [],
  passengers: [],
  allocations: [],
  ticketById: null,
  paymentById: null,
  payments: [],
  paymentCount: 0,
  lastBookingFilter: null,
  lastUpdate: null,
};

type Patchable = Record<string, unknown>;
const originals: Array<{ target: Patchable; key: string; value: unknown }> = [];

function patch(target: object, key: string, value: unknown) {
  const record = target as Patchable;
  originals.push({ target: record, key, value: record[key] });
  record[key] = value;
}

let server: Server;
let baseUrl = "";

before(async () => {
  state.users = {
    [OWNER_ID]: makeUser(OWNER_ID),
    [OTHER_ID]: makeUser(OTHER_ID),
  };

  patch(SessionModel, "findOne", (filter: { tokenHash?: string }) => {
    const ownerHash = hashSessionToken("owner-token");
    const otherHash = hashSessionToken("other-token");
    if (filter?.tokenHash === ownerHash) return Promise.resolve({ userId: new mongoose.Types.ObjectId(OWNER_ID) });
    if (filter?.tokenHash === otherHash) return Promise.resolve({ userId: new mongoose.Types.ObjectId(OTHER_ID) });
    return Promise.resolve(null);
  });
  patch(SessionModel, "updateMany", async () => ({ modifiedCount: 1 }));

  patch(UserModel, "findById", (id: unknown) => mockQuery(state.users[toId(id)] ?? null));
  patch(UserModel, "findByIdAndUpdate", (_id: unknown, update: Record<string, unknown>) => {
    state.lastUpdate = update;
    const updated = { ...state.users[OWNER_ID], ...(update.$set as Record<string, unknown>) };
    state.users[OWNER_ID] = updated as (typeof state.users)[string];
    return mockQuery(updated);
  });

  patch(BookingModel, "findById", () => mockQuery(state.bookingById));
  patch(BookingModel, "find", (filter: Record<string, unknown>) => {
    state.lastBookingFilter = filter;
    return mockQuery(state.bookingsFind(filter));
  });
  patch(BookingModel, "countDocuments", async () => state.bookingCount);
  patch(BookingModel, "findOneAndUpdate", () => mockQuery(state.bookingById));

  patch(ServiceOccurrenceModel, "find", () => mockQuery(state.occurrences));
  patch(SeatModel, "find", () => mockQuery(state.seats));
  patch(StationModel, "find", () => mockQuery(state.stations));
  patch(RouteModel, "find", () => mockQuery(state.routes));
  patch(TrainModel, "find", () => mockQuery(state.trains));
  patch(PassengerModel, "find", () => mockQuery(state.passengers));
  patch(SeatAllocationModel, "find", () => mockQuery(state.allocations));
  patch(SeatAllocationModel, "updateMany", async () => ({ modifiedCount: 0 }));

  patch(TicketModel, "findById", () => mockQuery(state.ticketById));
  patch(TicketModel, "findOne", () => mockQuery(state.ticketById));

  patch(PaymentModel, "findById", () => mockQuery(state.paymentById));
  patch(PaymentModel, "find", () => mockQuery(state.payments));
  patch(PaymentModel, "countDocuments", async () => state.paymentCount);

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
  for (const { target, key, value } of originals.reverse()) {
    target[key] = value;
  }
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

beforeEach(() => {
  state.bookingById = null;
  state.bookingsFind = () => [];
  state.bookingCount = 0;
  state.occurrences = [];
  state.seats = [];
  state.stations = [];
  state.routes = [];
  state.trains = [];
  state.passengers = [];
  state.allocations = [];
  state.ticketById = null;
  state.paymentById = null;
  state.payments = [];
  state.paymentCount = 0;
  state.lastBookingFilter = null;
  state.lastUpdate = null;
});

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}`, "content-type": "application/json" };
}

test("unauthenticated requests are rejected with 401", async () => {
  for (const path of ["/bookings/me", "/tickets/me", "/payments/me", "/bookings/me/overview"]) {
    const res = await fetch(`${baseUrl}${path}`);
    assert.equal(res.status, 401, `${path} should require auth`);
    const json = (await res.json()) as { error: { code: string } };
    assert.equal(json.error.code, "UNAUTHORIZED");
  }
});

test("passenger cannot read another passenger's booking", async () => {
  const bookingId = oid("1101");
  state.bookingById = {
    _id: bookingId,
    bookingRef: "RL-20261220-AAAAAA",
    userId: new mongoose.Types.ObjectId(OWNER_ID),
    occurrenceId: oid("1102"),
    scheduleId: oid("1103"),
    fromStationId: oid("1104"),
    toStationId: oid("1105"),
    fromStopOrder: 1,
    toStopOrder: 2,
    journeyDate: "2026-12-25",
    seatIds: [],
    totalAmountMinor: 400,
    currency: "BDT",
    status: "confirmed",
    paymentStatus: "paid",
    refundStatus: "not_requested",
    holdExpiresAt: new Date("2026-12-20T00:00:00.000Z"),
  };

  const res = await fetch(`${baseUrl}/bookings/${bookingId.toString()}`, {
    headers: authHeaders("other-token"),
  });
  assert.equal(res.status, 403);
  const json = (await res.json()) as { error: { code: string; message: string } };
  assert.equal(json.error.code, "FORBIDDEN");
  assert.match(json.error.message, /do not have access/);
});

test("booking history scopes to the authenticated passenger and paginates/filters", async () => {
  const bookingId = oid("1201");
  const sampleBooking = {
    _id: bookingId,
    bookingRef: "RL-20261220-BBBBBB",
    userId: new mongoose.Types.ObjectId(OWNER_ID),
    occurrenceId: oid("1202"),
    scheduleId: oid("1203"),
    fromStationId: oid("1204"),
    toStationId: oid("1205"),
    fromStopOrder: 1,
    toStopOrder: 2,
    journeyDate: "2026-12-25",
    seatIds: [oid("1206")],
    totalAmountMinor: 400,
    currency: "BDT",
    status: "confirmed",
    paymentStatus: "paid",
    refundStatus: "not_requested",
    holdExpiresAt: new Date("2026-12-20T00:00:00.000Z"),
    createdAt: new Date("2026-12-18T00:00:00.000Z"),
  };
  state.bookingsFind = (filter) => {
    // Lazy expiry query for pending bookings should return nothing.
    if (filter.holdExpiresAt) return [];
    return [sampleBooking];
  };
  state.bookingCount = 12;

  const res = await fetch(
    `${baseUrl}/bookings/me?page=2&limit=5&status=confirmed&journeyDate=2026-12-25`,
    { headers: authHeaders("owner-token") },
  );
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    data: Array<{ bookingRef: string; refundStatus: string; cancellation: { code: string } }>;
    meta: { page: number; limit: number; total: number; totalPages: number };
  };
  assert.deepEqual(json.meta, { page: 2, limit: 5, total: 12, totalPages: 3 });
  assert.equal(json.data.length, 1);
  assert.equal(json.data[0].bookingRef, "RL-20261220-BBBBBB");
  assert.equal(json.data[0].refundStatus, "not_requested");
  assert.ok(json.data[0].cancellation);

  // Server-derived filter: userId always comes from the session, never query input.
  assert.equal(toId(state.lastBookingFilter?.userId), OWNER_ID);
  assert.equal(state.lastBookingFilter?.status, "confirmed");
  assert.equal(state.lastBookingFilter?.journeyDate, "2026-12-25");

  // Attempt to override ownership via query is rejected by strict validation.
  const override = await fetch(`${baseUrl}/bookings/me?userId=${OTHER_ID}`, {
    headers: authHeaders("owner-token"),
  });
  assert.equal(override.status, 400);
});

test("passenger cannot read another passenger's ticket or payment", async () => {
  const ticketId = oid("1301");
  state.ticketById = {
    _id: ticketId,
    ticketRef: "TKT-20261220-ABCDEF12",
    bookingId: oid("1302"),
    userId: new mongoose.Types.ObjectId(OWNER_ID),
    occurrenceId: oid("1303"),
    qrTokenHash: "secret-hash",
    status: "active",
    issuedAt: new Date("2026-12-18T00:00:00.000Z"),
  };
  const ticketRes = await fetch(`${baseUrl}/tickets/${ticketId.toString()}`, {
    headers: authHeaders("other-token"),
  });
  assert.equal(ticketRes.status, 403);

  const paymentId = oid("1304");
  state.paymentById = {
    _id: paymentId,
    bookingId: oid("1302"),
    userId: new mongoose.Types.ObjectId(OWNER_ID),
    provider: "test",
    providerOrderId: "order-1",
    amount: 400,
    currency: "BDT",
    status: "paid",
  };
  const paymentRes = await fetch(`${baseUrl}/payments/${paymentId.toString()}`, {
    headers: authHeaders("other-token"),
  });
  assert.equal(paymentRes.status, 403);
});

test("ticket owner receives QR payload and journey data without internal hashes", async () => {
  const ticketId = oid("1401");
  const bookingId = oid("1402");
  const occurrenceId = oid("1403");
  const routeId = oid("1404");
  const trainId = oid("1405");
  const fromStationId = oid("1406");
  const toStationId = oid("1407");
  const seatId = oid("1408");

  state.ticketById = {
    _id: ticketId,
    ticketRef: "TKT-20261220-ABCDEF12",
    bookingId,
    userId: new mongoose.Types.ObjectId(OWNER_ID),
    occurrenceId,
    qrTokenHash: "secret-hash-should-not-leak",
    status: "active",
    issuedAt: new Date("2026-12-18T00:00:00.000Z"),
    createdAt: new Date("2026-12-18T00:00:00.000Z"),
    updatedAt: new Date("2026-12-18T00:00:00.000Z"),
  };
  const booking = {
    _id: bookingId,
    bookingRef: "RL-20261220-CCCCCC",
    userId: new mongoose.Types.ObjectId(OWNER_ID),
    occurrenceId,
    scheduleId: oid("1409"),
    fromStationId,
    toStationId,
    fromStopOrder: 1,
    toStopOrder: 2,
    journeyDate: "2026-12-25",
    seatIds: [seatId],
    totalAmountMinor: 400,
    currency: "BDT",
    status: "confirmed",
    paymentStatus: "paid",
    refundStatus: "not_requested",
    holdExpiresAt: new Date("2026-12-20T00:00:00.000Z"),
    createdAt: new Date("2026-12-18T00:00:00.000Z"),
    confirmedAt: new Date("2026-12-18T00:05:00.000Z"),
  };
  state.bookingById = booking;
  state.bookingsFind = (filter) => (filter._id ? [booking] : []);
  state.occurrences = [
    {
      _id: occurrenceId,
      scheduleId: oid("1409"),
      trainId,
      routeId,
      journeyDate: "2026-12-25",
      status: "scheduled",
      departureAt: new Date("2026-12-25T03:00:00.000Z"),
      arrivalAt: new Date("2026-12-25T08:00:00.000Z"),
    },
  ];
  state.routes = [
    {
      _id: routeId,
      code: "R1",
      name: "Dhaka - Chattogram",
      stops: [
        { stationId: fromStationId, stopOrder: 1, arrivalOffsetMinutes: null, departureOffsetMinutes: 0, dayOffset: 0 },
        { stationId: toStationId, stopOrder: 2, arrivalOffsetMinutes: 120, departureOffsetMinutes: null, dayOffset: 0 },
      ],
    },
  ];
  state.trains = [{ _id: trainId, trainNumber: "701", name: "Suborno Express" }];
  state.stations = [
    { _id: fromStationId, code: "DHA", name: "Dhaka" },
    { _id: toStationId, code: "CTG", name: "Chattogram" },
  ];
  state.seats = [{ _id: seatId, coachCode: "A1", seatNumber: "12", classCode: "AC_B" }];

  const res = await fetch(`${baseUrl}/tickets/${ticketId.toString()}`, {
    headers: authHeaders("owner-token"),
  });
  assert.equal(res.status, 200);
  const json = (await res.json()) as {
    data: {
      ticketRef: string;
      qrPayload: string | null;
      qrTokenHash?: string;
      journey: { from: { code: string }; to: { code: string }; train: { trainNumber: string } } | null;
      seats: Array<{ coachCode: string; seatNumber: string }>;
    };
  };
  assert.equal(json.data.ticketRef, "TKT-20261220-ABCDEF12");
  assert.match(json.data.qrPayload ?? "", /^RLT1:TKT-20261220-ABCDEF12:[a-f0-9]{32}$/);
  assert.equal("qrTokenHash" in json.data, false);
  assert.equal(json.data.journey?.from.code, "DHA");
  assert.equal(json.data.journey?.to.code, "CTG");
  assert.equal(json.data.journey?.train.trainNumber, "701");
  assert.equal(json.data.seats[0].coachCode, "A1");
});

test("profile update accepts safe fields only and password change verifies current password", async () => {
  // PATCH /users/me rejects privilege/ownership fields.
  const forbidden = await fetch(`${baseUrl}/users/me`, {
    method: "PATCH",
    headers: authHeaders("owner-token"),
    body: JSON.stringify({ role: "admin" }),
  });
  assert.equal(forbidden.status, 400);

  const updated = await fetch(`${baseUrl}/users/me`, {
    method: "PATCH",
    headers: authHeaders("owner-token"),
    body: JSON.stringify({ name: "Amina Updated", phone: "01800000000" }),
  });
  assert.equal(updated.status, 200);
  const updatedJson = (await updated.json()) as { data: { user: { name: string; phone: string; role: string } } };
  assert.equal(updatedJson.data.user.name, "Amina Updated");
  assert.equal(updatedJson.data.user.role, "passenger");
  assert.deepEqual(state.lastUpdate, { $set: { name: "Amina Updated", phone: "01800000000" } });

  // Password change: wrong current password fails with 422 (not 401).
  const ownerWithPassword = state.users[OWNER_ID];
  ownerWithPassword.passwordHash = await hashPassword("oldpass123");
  ownerWithPassword.save = async () => undefined;

  const wrong = await fetch(`${baseUrl}/users/me/password`, {
    method: "POST",
    headers: authHeaders("owner-token"),
    body: JSON.stringify({ currentPassword: "wrongpass123", newPassword: "newpass123" }),
  });
  assert.equal(wrong.status, 422);

  const short = await fetch(`${baseUrl}/users/me/password`, {
    method: "POST",
    headers: authHeaders("owner-token"),
    body: JSON.stringify({ currentPassword: "oldpass123", newPassword: "short" }),
  });
  assert.equal(short.status, 400);

  const ok = await fetch(`${baseUrl}/users/me/password`, {
    method: "POST",
    headers: authHeaders("owner-token"),
    body: JSON.stringify({ currentPassword: "oldpass123", newPassword: "newpass123" }),
  });
  assert.equal(ok.status, 200);
  const okJson = (await ok.json()) as { data: { success: boolean } };
  assert.equal(okJson.data.success, true);
  assert.notEqual(state.users[OWNER_ID].passwordHash, "oldpass123");
});
