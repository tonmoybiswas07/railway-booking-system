import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import mongoose from "mongoose";
import { env } from "../config/env";
import { hashSessionToken } from "../lib/auth";
import { signWebhookPayload } from "../modules/payments/payment.rules";
import {
  createApi,
  dataOf,
  installAllModels,
  resetStore,
  restorePatches,
  seedDefaultUsers,
  startTestServer,
  store,
  type ApiResult,
  type Rec,
} from "./helpers/fake-mongoose";

// ---------------------------------------------------------------------------
// QA security & concurrency suite: session/cookie handling, RBAC matrix,
// ownership/IDOR boundaries, webhook signature/state security, sensitive-data
// exposure, and booking inventory/lock-version controls.
// ---------------------------------------------------------------------------

let api: ReturnType<typeof createApi>;
let stopServer: () => Promise<void>;
let ids: ReturnType<typeof seedDefaultUsers>;

before(async () => {
  installAllModels();
  const started = await startTestServer();
  api = createApi(started.baseUrl);
  stopServer = started.stop;
});

after(async () => {
  await stopServer();
  restorePatches();
});

beforeEach(() => {
  resetStore();
  ids = seedDefaultUsers();
});

function futureJourneyDate(days = 7): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function weekdayOf(journeyDate: string): number {
  return new Date(`${journeyDate}T00:00:00Z`).getUTCDay();
}

function cookieValue(result: ApiResult, name = "rt_session"): string {
  const raw = result.headers.get("set-cookie") ?? "";
  const match = raw.match(new RegExp(`${name}=([^;]+)`));
  assert.ok(match, `expected ${name} cookie, got: ${raw}`);
  return match[1];
}

function assertErrorEnvelope(
  result: ApiResult,
  status: number,
  code: string,
  label: string,
): void {
  assert.equal(result.status, status, `${label}: unexpected status (${JSON.stringify(result.json)})`);
  const error = result.json.error as Rec | undefined;
  assert.ok(error, `${label}: missing error envelope`);
  assert.equal(error.code, code, `${label}: unexpected error code`);
  assert.equal(typeof error.message, "string", `${label}: missing message`);
  assert.ok(
    typeof error.requestId === "string" && (error.requestId as string).length > 0,
    `${label}: missing requestId`,
  );
  assert.equal(result.headers.get("x-request-id"), error.requestId, `${label}: header mismatch`);
  assert.equal("stack" in error, false, `${label}: stack leaked in error envelope`);
  assert.equal(JSON.stringify(error).includes(" at "), false, `${label}: stack trace leaked`);
}

const FORBIDDEN_KEYS = new Set([
  "passwordhash",
  "qrtokenhash",
  "idempotencykey",
  "providereventid",
  "password",
  "tokenhash",
  "sessiontoken",
  "authorization",
  "secret",
]);

function findForbiddenKeys(value: unknown, path = "$"): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findForbiddenKeys(item, `${path}[${index}]`));
  }
  if (value === null || typeof value !== "object") return [];
  const found: string[] = [];
  for (const [key, child] of Object.entries(value as Rec)) {
    if (FORBIDDEN_KEYS.has(key.toLowerCase())) found.push(`${path}.${key}`);
    found.push(...findForbiddenKeys(child, `${path}.${key}`));
  }
  return found;
}

function assertNoSensitiveKeys(body: unknown, label: string): void {
  const found = findForbiddenKeys(body);
  assert.deepEqual(found, [], `${label} leaked sensitive keys: ${found.join(", ")}`);
}

type Catalog = {
  journeyDate: string;
  stations: { a: string; b: string; c: string };
  trainId: string;
  routeId: string;
  scheduleId: string;
  occurrenceId: string;
  seats: Rec[];
};

async function createCatalog(): Promise<Catalog> {
  const adminToken = ids.tokens.admin;
  const journeyDate = futureJourneyDate(7);
  const weekday = weekdayOf(journeyDate);
  const stations: string[] = [];
  for (const [code, name] of [
    ["QSA", "QA Security Origin"],
    ["QSB", "QA Security Mid"],
    ["QSC", "QA Security Destination"],
  ] as const) {
    const res = await api("/admin/stations", {
      method: "POST",
      token: adminToken,
      body: { code, name, city: "QA City" },
    });
    assert.equal(res.status, 201, `station create failed: ${JSON.stringify(res.json)}`);
    stations.push(String(dataOf<Rec>(res.json)._id));
  }

  const trainRes = await api("/admin/trains", {
    method: "POST",
    token: adminToken,
    body: { trainNumber: "QS-901", name: "QA Security Express" },
  });
  assert.equal(trainRes.status, 201);
  const trainId = String(dataOf<Rec>(trainRes.json)._id);

  const routeRes = await api("/admin/routes", {
    method: "POST",
    token: adminToken,
    body: {
      code: "qa-security-route",
      name: "QA Security Route",
      stops: [
        { stationId: stations[0], stopOrder: 1, departureOffsetMinutes: 0 },
        {
          stationId: stations[1],
          stopOrder: 2,
          arrivalOffsetMinutes: 60,
          departureOffsetMinutes: 70,
        },
        { stationId: stations[2], stopOrder: 3, arrivalOffsetMinutes: 180 },
      ],
    },
  });
  assert.equal(routeRes.status, 201);
  const routeId = String(dataOf<Rec>(routeRes.json)._id);

  const scheduleRes = await api("/admin/schedules", {
    method: "POST",
    token: adminToken,
    body: {
      trainId,
      routeId,
      scheduleCode: "qa-security-schedule",
      departureTime: "08:00",
      arrivalTime: "12:00",
      operatingDays: [weekday],
      coachTemplate: [
        { coachCode: "S1", classCode: "SNIGDHA", seatCount: 4 },
        { coachCode: "C1", classCode: "S_CHAIR", seatCount: 4 },
      ],
    },
  });
  assert.equal(scheduleRes.status, 201, `schedule failed: ${JSON.stringify(scheduleRes.json)}`);
  const scheduleId = String(dataOf<Rec>(scheduleRes.json)._id);

  const occRes = await api(`/admin/schedules/${scheduleId}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate },
  });
  assert.equal(occRes.status, 201, `occurrence failed: ${JSON.stringify(occRes.json)}`);
  const occurrenceId = String(dataOf<{ occurrence: Rec }>(occRes.json).occurrence._id);
  const seats = store.seats.filter((seat) => String(seat.occurrenceId) === occurrenceId);
  assert.equal(seats.length, 8);

  return {
    journeyDate,
    stations: { a: stations[0], b: stations[1], c: stations[2] },
    trainId,
    routeId,
    scheduleId,
    occurrenceId,
    seats,
  };
}

function pickSeat(seats: Rec[], coachCode: string, seatNumber: string): Rec {
  const seat = seats.find(
    (candidate) =>
      candidate.coachCode === coachCode && candidate.seatNumber === seatNumber,
  );
  assert.ok(seat, `seat ${coachCode}-${seatNumber} not found`);
  return seat;
}

async function createBooking(
  token: string,
  catalog: Catalog,
  seatId: string,
  key: string,
  fullName = "QA Security Passenger",
): Promise<{ booking: Rec; res: ApiResult }> {
  const res = await retryBooking(token, catalog, seatId, key, fullName);
  assert.equal(res.status, 201, `booking failed: ${JSON.stringify(res.json)}`);
  return { booking: dataOf<{ booking: Rec }>(res.json).booking, res };
}

async function retryBooking(
  token: string,
  catalog: Catalog,
  seatId: string,
  key: string,
  fullName = "QA Security Passenger",
): Promise<ApiResult> {
  return api("/bookings", {
    method: "POST",
    token,
    headers: { "Idempotency-Key": key },
    body: {
      occurrenceId: catalog.occurrenceId,
      fromStationId: catalog.stations.a,
      toStationId: catalog.stations.c,
      seats: [{ seatId }],
      passenger: {
        fullName,
        phone: "01711111111",
        age: 30,
        gender: "male",
      },
    },
  });
}

async function initiatePayment(
  token: string,
  bookingId: string,
  key: string,
): Promise<{ payment: Rec; res: ApiResult }> {
  const res = await api("/payments/initiate", {
    method: "POST",
    token,
    headers: { "Idempotency-Key": key },
    body: { bookingId },
  });
  assert.equal(res.status, 201, `payment initiate failed: ${JSON.stringify(res.json)}`);
  return { payment: dataOf<{ payment: Rec }>(res.json).payment, res };
}

async function createBookingAndPayment(
  token: string,
  catalog: Catalog,
  seatId: string,
  label: string,
): Promise<{ booking: Rec; payment: Rec }> {
  const { booking } = await createBooking(
    token,
    catalog,
    seatId,
    `qa-sec-book-${label}`,
  );
  const { payment } = await initiatePayment(
    token,
    String(booking._id),
    `qa-sec-pay-${label}`,
  );
  return { booking, payment };
}

function makeWebhookPayload(payment: Rec, overrides: Rec = {}): Rec {
  const payload: Rec = {
    eventId: `qa_evt_${crypto.randomBytes(8).toString("hex")}`,
    type: "payment.succeeded",
    paymentId: String(payment._id),
    providerOrderId: String(payment.providerOrderId),
    amount: payment.amount,
    currency: payment.currency,
    ...overrides,
  };
  if (
    payload.type === "payment.succeeded" &&
    !Object.prototype.hasOwnProperty.call(overrides, "providerPaymentId")
  ) {
    payload.providerPaymentId = `QAPAY-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  }
  return payload;
}

async function postWebhook(
  payloadOrRaw: Rec | string,
  options: {
    provider?: string;
    signature?: string | null;
    signaturePrefix?: boolean;
    contentType?: string;
  } = {},
): Promise<ApiResult> {
  const raw = typeof payloadOrRaw === "string" ? payloadOrRaw : JSON.stringify(payloadOrRaw);
  let signature =
    options.signature === undefined
      ? signWebhookPayload(raw, env.PAYMENT_WEBHOOK_SECRET)
      : options.signature;
  if (options.signaturePrefix && signature) signature = `sha256=${signature}`;
  const headers: Record<string, string> = {
    "content-type": options.contentType ?? "application/json",
  };
  if (signature) headers["x-payment-signature"] = signature;
  return api(`/payments/webhook/${options.provider ?? "test"}`, {
    method: "POST",
    rawBody: raw,
    headers,
  });
}

test("auth sessions, cookie precedence, logout, strict schemas, RBAC matrix and error envelope", async () => {
  const { tokens } = ids;

  // Unauthenticated access is denied across every protected route family.
  const unauthPaths: Array<[string, string]> = [
    ["GET", "/auth/me"],
    ["GET", "/users/me"],
    ["GET", "/bookings/me"],
    ["GET", "/tickets/me"],
    ["GET", "/payments/me"],
    ["GET", "/admin/users"],
    ["GET", "/admin/bookings"],
    ["GET", "/admin/dashboard/summary"],
    ["GET", "/admin/settings"],
    ["POST", "/tickets/verify"],
    ["POST", "/payments/initiate"],
  ];
  for (const [method, path] of unauthPaths) {
    const res = await api(path, {
      method,
      ...(method === "POST" ? { body: {} } : {}),
    });
    assertErrorEnvelope(res, 401, "UNAUTHORIZED", `unauth ${method} ${path}`);
  }
  assert.equal(store.bookings.length, 0);
  assert.equal(store.payments.length, 0);

  // Public endpoints stay public.
  assert.equal((await api("/stations")).status, 200);
  assert.equal((await api("/health")).status, 200);

  // Error envelope: 404 + malformed JSON include requestId and no stack.
  const notFound = await api("/this-route-does-not-exist");
  assertErrorEnvelope(notFound, 404, "NOT_FOUND", "unknown route");
  const malformed = await api("/auth/login", {
    method: "POST",
    rawBody: "{not-json",
    headers: { "content-type": "application/json" },
  });
  assertErrorEnvelope(malformed, 400, "VALIDATION_ERROR", "malformed JSON");
  assert.match(String((malformed.json.error as Rec).message), /Invalid JSON body/);

  // Strict schemas reject privilege-escalation fields.
  const registerRole = await api("/auth/register", {
    method: "POST",
    body: {
      name: "Escalator",
      email: "escalate@example.com",
      password: "Passenger123!",
      role: "super_admin",
    },
  });
  assertErrorEnvelope(registerRole, 400, "VALIDATION_ERROR", "register role injection");

  const loginRole = await api("/auth/login", {
    method: "POST",
    body: { email: "amina@example.com", password: "whatever", role: "admin" },
  });
  assertErrorEnvelope(loginRole, 400, "VALIDATION_ERROR", "login role injection");

  const profileRole = await api("/users/me", {
    method: "PATCH",
    token: tokens.owner,
    body: { role: "admin" },
  });
  assertErrorEnvelope(profileRole, 400, "VALIDATION_ERROR", "profile role injection");

  const passwordRole = await api("/users/me/password", {
    method: "POST",
    token: tokens.owner,
    body: {
      currentPassword: "old-password",
      newPassword: "new-password-123",
      role: "admin",
    },
  });
  assertErrorEnvelope(passwordRole, 400, "VALIDATION_ERROR", "password role injection");

  const adminCreateRole = await api("/admin/users/admins", {
    method: "POST",
    token: tokens.superAdmin,
    body: {
      name: "Rogue Admin",
      email: "rogue@example.com",
      password: "AdminPass123!",
      role: "super_admin",
    },
  });
  assertErrorEnvelope(adminCreateRole, 400, "VALIDATION_ERROR", "admin create role injection");

  const roleAssignSuper = await api(`/admin/users/${ids.ownerId}/role`, {
    method: "PATCH",
    token: tokens.superAdmin,
    body: { role: "super_admin" },
  });
  assertErrorEnvelope(roleAssignSuper, 400, "VALIDATION_ERROR", "role assign super_admin");
  assert.equal(store.users.find((u) => String(u._id) === ids.ownerId)?.role, "passenger");

  // RBAC matrix: passenger denied all admin surfaces.
  const passengerAdminAttempts: Array<[string, string, Rec?]> = [
    ["GET", "/admin/users"],
    ["GET", "/admin/bookings"],
    ["GET", "/admin/dashboard/summary"],
    ["GET", "/admin/audit-logs"],
    ["GET", "/admin/settings"],
    ["POST", "/admin/stations", { code: "ZZZ", name: "Nope Station" }],
    ["POST", "/tickets/verify", { ticketRef: "TKT-20260101-AAAAAAAA" }],
  ];
  for (const [method, path, body] of passengerAdminAttempts) {
    const res = await api(path, {
      method,
      token: tokens.owner,
      ...(method === "POST" ? { body: body ?? {} } : {}),
    });
    assertErrorEnvelope(res, 403, "FORBIDDEN", `passenger ${method} ${path}`);
  }

  // Admin denied super-admin-only surfaces.
  const adminSuperAttempts: Array<[string, string, Rec]> = [
    ["GET", "/admin/audit-logs", {}],
    ["GET", "/admin/settings", {}],
    [
      "POST",
      "/admin/users/admins",
      { name: "Rogue", email: "rogue2@example.com", password: "AdminPass123!" },
    ],
    ["PATCH", `/admin/users/${ids.ownerId}/role`, { role: "admin" }],
  ];
  for (const [method, path, body] of adminSuperAttempts) {
    const res = await api(path, {
      method,
      token: tokens.admin,
      ...(method === "GET" ? {} : { body }),
    });
    assertErrorEnvelope(res, 403, "FORBIDDEN", `admin ${method} ${path}`);
  }

  // Admin operational surfaces allowed; super admin-only surfaces allowed for super_admin.
  for (const path of [
    "/admin/bookings",
    "/admin/refunds",
    "/admin/payments",
    "/admin/passengers",
    "/admin/dashboard/summary",
  ]) {
    assert.equal((await api(path, { token: tokens.admin })).status, 200, `admin GET ${path}`);
  }
  assert.equal((await api("/admin/audit-logs", { token: tokens.superAdmin })).status, 200);
  assert.equal((await api("/admin/settings", { token: tokens.superAdmin })).status, 200);

  const adminPassengerOnly = await api("/bookings", {
    method: "POST",
    token: tokens.admin,
    body: {},
  });
  assertErrorEnvelope(
    adminPassengerOnly,
    403,
    "FORBIDDEN",
    "admin passenger-only create booking",
  );

  // Expired, revoked and inactive-account sessions are rejected.
  const expiredToken = "expired-session-token";
  store.sessions.push({
    _id: new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(ids.ownerId),
    tokenHash: hashSessionToken(expiredToken),
    expiresAt: new Date(Date.now() - 60_000),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  assertErrorEnvelope(
    await api("/users/me", { token: expiredToken }),
    401,
    "UNAUTHORIZED",
    "expired session",
  );

  const revokedToken = "revoked-session-token";
  store.sessions.push({
    _id: new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(ids.ownerId),
    tokenHash: hashSessionToken(revokedToken),
    expiresAt: new Date(Date.now() + 3600_000),
    revokedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  assertErrorEnvelope(
    await api("/users/me", { token: revokedToken }),
    401,
    "UNAUTHORIZED",
    "revoked session",
  );

  const otherUser = store.users.find((u) => String(u._id) === ids.otherId)!;
  otherUser.status = "inactive";
  assertErrorEnvelope(
    await api("/users/me", { token: tokens.other }),
    401,
    "UNAUTHORIZED",
    "inactive account session",
  );

  // Cookie authentication takes precedence over Bearer tokens.
  const cookieWins = await api("/users/me", {
    cookie: "rt_session=owner-token",
    token: tokens.admin,
  });
  assert.equal(cookieWins.status, 200);
  assert.equal(dataOf<{ user: Rec }>(cookieWins.json).user.id, ids.ownerId);
  assert.equal(dataOf<{ user: Rec }>(cookieWins.json).user.role, "passenger");
  const invalidCookie = await api("/users/me", {
    cookie: "rt_session=not-a-valid-session",
    token: tokens.admin,
  });
  assertErrorEnvelope(
    invalidCookie,
    401,
    "UNAUTHORIZED",
    "invalid cookie takes precedence over bearer",
  );

  // Registration cookie flags, no token leakage, logout revocation.
  const registered = await api("/auth/register", {
    method: "POST",
    body: {
      name: "Session QA",
      email: "session-qa@example.com",
      phone: "01712345678",
      password: "Passenger123!",
    },
  });
  assert.equal(registered.status, 201);
  assertNoSensitiveKeys(registered.json, "register response");
  const registeredData = dataOf<{ user: Rec; sessionExpiresAt: string }>(registered.json);
  assert.equal(registeredData.user.role, "passenger");
  assert.equal("token" in registeredData, false);
  assert.equal(JSON.stringify(registered.json).includes("Passenger123!"), false);
  const setCookie = registered.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /rt_session=[A-Za-z0-9]+/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  const sessionToken = cookieValue(registered);
  assert.equal(JSON.stringify(registered.json).includes(sessionToken), false);

  const meAfterRegister = await api("/auth/me", { token: sessionToken });
  assert.equal(meAfterRegister.status, 200);
  assertNoSensitiveKeys(meAfterRegister.json, "auth me response");

  const logout = await api("/auth/logout", { method: "POST", token: sessionToken });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie") ?? "", /rt_session=;/);
  assertErrorEnvelope(
    await api("/auth/me", { token: sessionToken }),
    401,
    "UNAUTHORIZED",
    "session after logout",
  );
});

test("ownership/IDOR boundaries, role restrictions and sensitive data protection", async () => {
  const ownerToken = ids.tokens.owner;
  const otherToken = ids.tokens.other;
  const adminToken = ids.tokens.admin;
  const superToken = ids.tokens.superAdmin;

  const catalog = await createCatalog();
  const seatA = pickSeat(catalog.seats, "S1", "1");
  const seatB = pickSeat(catalog.seats, "C1", "1");

  // Passenger A creates booking + payment; responses must never expose internals.
  const bookingA = await createBooking(
    ownerToken,
    catalog,
    String(seatA._id),
    "qa-sec-book-owner-a",
    "Owner Passenger A",
  );
  const bookingAId = String(bookingA.booking._id);
  assertNoSensitiveKeys(bookingA.res.json, "booking create response");
  assert.equal("idempotencyKey" in bookingA.booking, false);
  assert.equal(JSON.stringify(bookingA.res.json).includes("qa-sec-book-owner-a"), false);

  const retryBooking = await api("/bookings", {
    method: "POST",
    token: ownerToken,
    headers: { "Idempotency-Key": "qa-sec-book-owner-a" },
    body: {
      occurrenceId: catalog.occurrenceId,
      fromStationId: catalog.stations.a,
      toStationId: catalog.stations.c,
      seats: [{ seatId: String(seatB._id) }],
      passenger: { fullName: "Ignored Retry" },
    },
  });
  assert.equal(retryBooking.status, 200);
  const retryBookingData = dataOf<{ booking: Rec; idempotent: boolean }>(retryBooking.json);
  assert.equal(retryBookingData.idempotent, true);
  assert.equal(String(retryBookingData.booking._id), bookingAId);
  assert.equal("idempotencyKey" in retryBookingData.booking, false);
  assertNoSensitiveKeys(retryBooking.json, "booking idempotent retry");
  assert.equal(store.bookings.length, 1);
  assert.equal(store.allocations.length, 1);

  const paymentA = await initiatePayment(
    ownerToken,
    bookingAId,
    "qa-sec-pay-owner-a",
  );
  const paymentAId = String(paymentA.payment._id);
  assertNoSensitiveKeys(paymentA.res.json, "payment initiate response");
  assert.equal("idempotencyKey" in paymentA.payment, false);
  assert.equal("providerEventId" in paymentA.payment, false);
  assert.equal(JSON.stringify(paymentA.res.json).includes("qa-sec-pay-owner-a"), false);

  const retryPayment = await api("/payments/initiate", {
    method: "POST",
    token: ownerToken,
    headers: { "Idempotency-Key": "qa-sec-pay-owner-a" },
    body: { bookingId: bookingAId },
  });
  assert.equal(retryPayment.status, 200);
  const retryPaymentData = dataOf<{ payment: Rec; idempotent: boolean }>(retryPayment.json);
  assert.equal(retryPaymentData.idempotent, true);
  assert.equal(String(retryPaymentData.payment._id), paymentAId);
  assertNoSensitiveKeys(retryPayment.json, "payment idempotent retry");
  assert.equal(store.payments.length, 1);

  // Passenger B creates own booking (no payment) for history scoping checks.
  const bookingB = await createBooking(
    otherToken,
    catalog,
    String(seatB._id),
    "qa-sec-book-other-b",
    "Other Passenger B",
  );
  const bookingBId = String(bookingB.booking._id);

  // Cross-passenger IDOR attempts.
  assertErrorEnvelope(
    await api(`/bookings/${bookingAId}`, { token: otherToken }),
    403,
    "FORBIDDEN",
    "other passenger booking detail",
  );
  assertErrorEnvelope(
    await api(`/bookings/${bookingAId}/cancel`, { method: "POST", token: otherToken, body: {} }),
    403,
    "FORBIDDEN",
    "other passenger booking cancel",
  );
  assertErrorEnvelope(
    await api(`/payments/${paymentAId}`, { token: otherToken }),
    403,
    "FORBIDDEN",
    "other passenger payment detail",
  );
  assertErrorEnvelope(
    await api(`/payments/${paymentAId}/verify`, { method: "POST", token: otherToken, body: {} }),
    403,
    "FORBIDDEN",
    "other passenger payment verify",
  );
  assertErrorEnvelope(
    await api(`/payments/${paymentAId}/simulate`, {
      method: "POST",
      token: otherToken,
      body: { outcome: "success" },
    }),
    403,
    "FORBIDDEN",
    "other passenger payment simulate",
  );

  // List scoping: B never sees A resources; query ownership overrides rejected.
  const otherBookings = await api("/bookings/me", { token: otherToken });
  assert.equal(otherBookings.status, 200);
  assert.deepEqual(
    dataOf<Rec[]>(otherBookings.json).map((b) => String(b._id)),
    [bookingBId],
  );
  for (const path of [
    `/bookings/me?userId=${ids.ownerId}`,
    `/payments/me?userId=${ids.ownerId}`,
    `/tickets/me?userId=${ids.ownerId}`,
  ]) {
    const res = await api(path, { token: otherToken });
    assertErrorEnvelope(res, 400, "VALIDATION_ERROR", `ownership override ${path}`);
  }
  const otherPayments = await api("/payments/me", { token: otherToken });
  assert.equal(otherPayments.status, 200);
  assert.deepEqual(dataOf<Rec[]>(otherPayments.json), []);
  const otherTickets = await api("/tickets/me", { token: otherToken });
  assert.equal(otherTickets.status, 200);
  assert.deepEqual(dataOf<Rec[]>(otherTickets.json), []);

  // Admins cannot read passenger payment/ticket endpoints (owner-only).
  assertErrorEnvelope(
    await api(`/payments/${paymentAId}`, { token: adminToken }),
    403,
    "FORBIDDEN",
    "admin passenger payment detail",
  );
  assertErrorEnvelope(
    await api(`/payments/${paymentAId}/simulate`, {
      method: "POST",
      token: adminToken,
      body: { outcome: "success" },
    }),
    403,
    "FORBIDDEN",
    "admin passenger payment simulate",
  );
  assertErrorEnvelope(
    await api(`/payments/${paymentAId}/verify`, {
      method: "POST",
      token: adminToken,
      body: {},
    }),
    403,
    "FORBIDDEN",
    "admin passenger payment verify",
  );
  // Role restrictions: passenger cannot use admin-only verify; admin can only
  // manage passengers through admin passenger endpoints.
  assertErrorEnvelope(
    await api("/tickets/verify", {
      method: "POST",
      token: ownerToken,
      body: { ticketRef: "TKT-20260101-AAAAAAAA" },
    }),
    403,
    "FORBIDDEN",
    "passenger admin ticket verify",
  );
  assertErrorEnvelope(
    await api(`/admin/passengers/${ids.adminId}`, { token: superToken }),
    403,
    "FORBIDDEN",
    "admin account through passenger endpoint",
  );
  assertErrorEnvelope(
    await api(`/admin/users/${ids.superAdminId}`, {
      method: "PATCH",
      token: adminToken,
      body: { name: "Attempted Takeover" },
    }),
    403,
    "FORBIDDEN",
    "admin managing super admin account",
  );
  assertErrorEnvelope(
    await api(`/admin/users/${bookingBId}/role`, {
      method: "PATCH",
      token: adminToken,
      body: { role: "admin" },
    }),
    403,
    "FORBIDDEN",
    "admin role management",
  );

  // Owner confirms payment via signed test simulation -> ticket issued.
  const confirmRes = await api(`/payments/${paymentAId}/simulate`, {
    method: "POST",
    token: ownerToken,
    body: { outcome: "success" },
  });
  assert.equal(confirmRes.status, 200, JSON.stringify(confirmRes.json));
  assert.equal(dataOf<Rec>(confirmRes.json).outcome, "confirmed");
  assertNoSensitiveKeys(confirmRes.json, "simulate success response");

  const ticketRow = store.tickets.find((t) => String(t.bookingId) === bookingAId)!;
  assert.ok(ticketRow, "expected ticket issued on payment success");
  const ticketId = String(ticketRow._id);
  const storedQrHash = String(ticketRow.qrTokenHash);

  // Ticket owner-only payload + no hash/internal leakage anywhere.
  const myTickets = await api("/tickets/me", { token: ownerToken });
  assert.equal(myTickets.status, 200);
  assertNoSensitiveKeys(myTickets.json, "my tickets response");
  const myTicketRows = dataOf<Rec[]>(myTickets.json);
  assert.equal(myTicketRows.length, 1);
  assert.equal(myTicketRows[0]._id, ticketId);
  assert.ok(typeof myTicketRows[0].qrPayload === "string" && myTicketRows[0].qrPayload.length > 0);
  assert.equal(JSON.stringify(myTickets.json).includes(storedQrHash), false);

  const ticketDetail = await api(`/tickets/${ticketId}`, { token: ownerToken });
  assert.equal(ticketDetail.status, 200);
  assertNoSensitiveKeys(ticketDetail.json, "ticket detail response");
  assert.equal(JSON.stringify(ticketDetail.json).includes(storedQrHash), false);
  const qrPayload = String(dataOf<Rec>(ticketDetail.json).qrPayload);
  assert.match(qrPayload, /^RLT1:TKT-\d{8}-[A-F0-9]{8}:[a-f0-9]{32}$/);

  assertErrorEnvelope(
    await api(`/tickets/${ticketId}`, { token: otherToken }),
    403,
    "FORBIDDEN",
    "other passenger ticket detail",
  );
  assertErrorEnvelope(
    await api(`/tickets/${ticketId}`, { token: adminToken }),
    403,
    "FORBIDDEN",
    "admin passenger ticket detail",
  );

  // Admin verification: valid QR/reference, tampered QR, invalid format.
  const verifyQr = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { qrPayload },
  });
  assert.equal(verifyQr.status, 200);
  const verifyQrData = dataOf<Rec>(verifyQr.json);
  assert.equal(verifyQrData.valid, true);
  assert.equal(verifyQrData.code, "VALID");
  assert.equal(verifyQrData.verificationMethod, "qr");
  assertNoSensitiveKeys(verifyQr.json, "ticket verify QR response");
  assert.equal(JSON.stringify(verifyQr.json).includes(storedQrHash), false);
  assert.equal(JSON.stringify(verifyQr.json).includes("qa-sec-book-owner-a"), false);

  const verifyRef = await api("/tickets/verify", {
    method: "POST",
    token: superToken,
    body: { ticketRef: String(ticketRow.ticketRef) },
  });
  assert.equal(verifyRef.status, 200);
  assert.equal(dataOf<Rec>(verifyRef.json).valid, true);
  assert.equal(dataOf<Rec>(verifyRef.json).verificationMethod, "reference");
  assertNoSensitiveKeys(verifyRef.json, "ticket verify reference response");

  const lastChar = qrPayload.slice(-1);
  const tamperedPayload = `${qrPayload.slice(0, -1)}${lastChar === "0" ? "1" : "0"}`;
  const tamperedVerify = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { qrPayload: tamperedPayload },
  });
  assert.equal(tamperedVerify.status, 200);
  assert.equal(dataOf<Rec>(tamperedVerify.json).valid, false);
  assert.equal(dataOf<Rec>(tamperedVerify.json).code, "INVALID_SIGNATURE");

  const badFormatVerify = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { qrPayload: "NOT-A-RAIL-TICKET" },
  });
  assert.equal(badFormatVerify.status, 200);
  assert.equal(dataOf<Rec>(badFormatVerify.json).valid, false);
  assert.equal(dataOf<Rec>(badFormatVerify.json).code, "INVALID_QR_FORMAT");

  // Booking detail/list/overview omit idempotency keys and QR hashes.
  const ownerBookingDetail = await api(`/bookings/${bookingAId}`, { token: ownerToken });
  assert.equal(ownerBookingDetail.status, 200);
  assertNoSensitiveKeys(ownerBookingDetail.json, "booking detail response");
  const detailData = dataOf<Rec>(ownerBookingDetail.json);
  assert.equal((detailData.booking as Rec).status, "confirmed");
  assert.equal((detailData.ticket as Rec).ticketRef, ticketRow.ticketRef);
  assert.equal(JSON.stringify(ownerBookingDetail.json).includes("qa-sec-book-owner-a"), false);
  assert.equal(JSON.stringify(ownerBookingDetail.json).includes(storedQrHash), false);

  const ownerBookingList = await api("/bookings/me", { token: ownerToken });
  assert.equal(ownerBookingList.status, 200);
  assertNoSensitiveKeys(ownerBookingList.json, "booking list response");
  assert.equal(dataOf<Rec[]>(ownerBookingList.json).length, 1);
  assert.equal(JSON.stringify(ownerBookingList.json).includes("qa-sec-book-owner-a"), false);

  const overview = await api("/bookings/me/overview", { token: ownerToken });
  assert.equal(overview.status, 200);
  assertNoSensitiveKeys(overview.json, "booking overview response");
  assert.equal(JSON.stringify(overview.json).includes("qa-sec-book-owner-a"), false);

  // Payment detail/history and admin payment listing never expose internal keys.
  const paymentDetail = await api(`/payments/${paymentAId}`, { token: ownerToken });
  assert.equal(paymentDetail.status, 200);
  assertNoSensitiveKeys(paymentDetail.json, "payment detail response");
  const paymentAStore = store.payments.find((p) => String(p._id) === paymentAId)!;
  assert.ok(
    typeof paymentAStore.providerEventId === "string" &&
      paymentAStore.providerEventId.length > 0,
  );
  assert.equal(
    JSON.stringify(paymentDetail.json).includes(String(paymentAStore.idempotencyKey)),
    false,
  );
  assert.equal(
    JSON.stringify(paymentDetail.json).includes(String(paymentAStore.providerEventId)),
    false,
  );

  const myPayments = await api("/payments/me", { token: ownerToken });
  assert.equal(myPayments.status, 200);
  assertNoSensitiveKeys(myPayments.json, "payments list response");
  assert.equal(dataOf<Rec[]>(myPayments.json).length, 1);
  assert.equal(JSON.stringify(myPayments.json).includes("qa-sec-pay-owner-a"), false);
  assert.equal(
    JSON.stringify(myPayments.json).includes(String(paymentAStore.providerEventId)),
    false,
  );

  const adminBookingDetail = await api(`/admin/bookings/${bookingAId}`, { token: adminToken });
  assert.equal(adminBookingDetail.status, 200);
  assertNoSensitiveKeys(adminBookingDetail.json, "admin booking detail response");
  assert.equal(JSON.stringify(adminBookingDetail.json).includes("qa-sec-book-owner-a"), false);
  assert.equal(JSON.stringify(adminBookingDetail.json).includes(storedQrHash), false);

  const adminPaymentList = await api(`/admin/payments?userId=${ids.ownerId}`, { token: adminToken });
  assert.equal(adminPaymentList.status, 200);
  assertNoSensitiveKeys(adminPaymentList.json, "admin payment list response");
  const adminPaymentRows = dataOf<Rec[]>(adminPaymentList.json);
  assert.equal(adminPaymentRows.length, 1);
  assert.equal(JSON.stringify(adminPaymentList.json).includes("qa-sec-pay-owner-a"), false);
  assert.equal(
    JSON.stringify(adminPaymentList.json).includes(String(paymentAStore.providerEventId)),
    false,
  );

  // Auth/profile responses never expose password hashes or session tokens.
  const ownerRow = store.users.find((u) => String(u._id) === ids.ownerId)!;
  const me = await api("/users/me", { token: ownerToken });
  assert.equal(me.status, 200);
  assertNoSensitiveKeys(me.json, "users me response");
  assert.equal(JSON.stringify(me.json).includes(String(ownerRow.passwordHash)), false);
  assert.equal(JSON.stringify(me.json).includes(ownerToken), false);

  const profileUpdate = await api("/users/me", {
    method: "PATCH",
    token: ownerToken,
    body: { name: "Amina Updated", phone: "01799990000" },
  });
  assert.equal(profileUpdate.status, 200);
  assertNoSensitiveKeys(profileUpdate.json, "profile update response");
  assert.equal(dataOf<{ user: Rec }>(profileUpdate.json).user.name, "Amina Updated");
  assert.equal(JSON.stringify(profileUpdate.json).includes(String(ownerRow.passwordHash)), false);

  // Admin operational cancellation creates an audit entry without leaking secrets.
  const adminCancel = await api(`/admin/bookings/${bookingAId}/cancel`, {
    method: "PATCH",
    token: adminToken,
    body: { reason: "Security QA operational cancellation" },
  });
  assert.equal(adminCancel.status, 200, JSON.stringify(adminCancel.json));
  assertNoSensitiveKeys(adminCancel.json, "admin cancel response");
  const cancelData = dataOf<{ booking: Rec; refund: Rec }>(adminCancel.json);
  assert.equal(cancelData.booking.status, "cancelled");
  assert.equal(cancelData.booking.refundStatus, "requested");
  assert.equal(cancelData.refund.status, "requested");
  assert.equal(JSON.stringify(adminCancel.json).includes(storedQrHash), false);
  assert.equal(JSON.stringify(adminCancel.json).includes("qa-sec-book-owner-a"), false);

  const auditLogs = await api("/admin/audit-logs", { token: superToken });
  assert.equal(auditLogs.status, 200);
  assertNoSensitiveKeys(auditLogs.json, "audit logs response");
  const auditJson = JSON.stringify(auditLogs.json);
  assert.equal(auditJson.includes(storedQrHash), false);
  assert.equal(auditJson.includes(String(ownerRow.passwordHash)), false);
  assert.equal(auditJson.includes("qa-sec-book-owner-a"), false);
  assert.equal(auditJson.includes("qa-sec-pay-owner-a"), false);
  assert.ok(dataOf<Rec[]>(auditLogs.json).length >= 1);

  const verifyCancelled = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { qrPayload },
  });
  assert.equal(verifyCancelled.status, 200);
  assert.equal(dataOf<Rec>(verifyCancelled.json).valid, false);
  assert.equal(dataOf<Rec>(verifyCancelled.json).code, "TICKET_NOT_ACTIVE");
});

test("webhook security rejects unauthorized/tampered payloads, deduplicates events and routes mismatches to pending_verification", async () => {
  const ownerToken = ids.tokens.owner;
  const catalog = await createCatalog();

  const scenario0 = await createBookingAndPayment(
    ownerToken,
    catalog,
    String(pickSeat(catalog.seats, "S1", "1")._id),
    "web0",
  );
  const p0 = scenario0.payment;
  const p0Id = String(p0._id);
  const booking0Id = String(scenario0.booking._id);
  const basePayload = makeWebhookPayload(p0, { eventId: "qa_evt_webhook_base_1" });
  const baseRaw = JSON.stringify(basePayload);
  const baseSig = signWebhookPayload(baseRaw, env.PAYMENT_WEBHOOK_SECRET);

  const unknownProvider = await postWebhook(basePayload, { provider: "unknown-gateway" });
  assertErrorEnvelope(unknownProvider, 404, "NOT_FOUND", "unknown webhook provider");

  const missingSig = await postWebhook(basePayload, { signature: null });
  assertErrorEnvelope(missingSig, 401, "INVALID_WEBHOOK_SIGNATURE", "missing webhook signature");

  const wrongSig = await postWebhook(basePayload, { signature: "a".repeat(64) });
  assertErrorEnvelope(wrongSig, 401, "INVALID_WEBHOOK_SIGNATURE", "wrong webhook signature");

  const garbageSig = await postWebhook(basePayload, { signature: "not-a-signature" });
  assertErrorEnvelope(garbageSig, 401, "INVALID_WEBHOOK_SIGNATURE", "garbage webhook signature");

  const tamperedBody = JSON.stringify({ ...basePayload, amount: 1 });
  const tamperedRes = await api("/payments/webhook/test", {
    method: "POST",
    rawBody: tamperedBody,
    headers: { "content-type": "application/json", "x-payment-signature": baseSig },
  });
  assertErrorEnvelope(tamperedRes, 401, "INVALID_WEBHOOK_SIGNATURE", "tampered webhook body");

  const malformedJson = await postWebhook("{broken-json", { contentType: "application/json" });
  assertErrorEnvelope(malformedJson, 400, "VALIDATION_ERROR", "malformed webhook JSON");

  const invalidSchema = await postWebhook({ eventId: "qa_evt_invalid_schema" });
  assertErrorEnvelope(invalidSchema, 400, "VALIDATION_ERROR", "invalid webhook schema");

  const invalidType = await postWebhook({ ...basePayload, type: "payment.unknown" });
  assertErrorEnvelope(invalidType, 400, "VALIDATION_ERROR", "invalid webhook event type");

  // None of the rejected attempts mutated state or recorded events.
  assert.equal(store.payments.find((p) => String(p._id) === p0Id)?.status, "initiated");
  assert.equal(
    store.bookings.find((b) => String(b._id) === booking0Id)?.status,
    "pending_payment",
  );
  assert.equal(store.tickets.length, 0);
  assert.equal(store.webhookEvents.length, 0);

  // Valid signed success (sha256= prefix accepted) confirms exactly once.
  const success = await postWebhook(basePayload, { signaturePrefix: true });
  assert.equal(success.status, 200, JSON.stringify(success.json));
  const successData = dataOf<Rec>(success.json);
  assert.equal(successData.received, true);
  assert.equal(successData.idempotent, false);
  assert.equal(successData.outcome, "confirmed");
  assert.equal(successData.bookingStatus, "confirmed");
  assert.ok(typeof successData.ticketId === "string" && successData.ticketId.length > 0);
  assertNoSensitiveKeys(success.json, "webhook success response");
  assert.equal(JSON.stringify(success.json).includes(String(basePayload.eventId)), false);
  assert.equal(JSON.stringify(success.json).includes("qa-sec-pay-web0"), false);

  const p0Row = store.payments.find((p) => String(p._id) === p0Id)!;
  assert.equal(p0Row.status, "paid");
  assert.equal(p0Row.providerEventId, basePayload.eventId);
  const booking0Row = store.bookings.find((b) => String(b._id) === booking0Id)!;
  assert.equal(booking0Row.status, "confirmed");
  assert.equal(booking0Row.paymentStatus, "paid");
  assert.ok(booking0Row.confirmedAt);
  const booking0Allocations = store.allocations.filter(
    (a) => String(a.bookingId) === booking0Id,
  );
  assert.equal(booking0Allocations.length, 1);
  assert.equal(booking0Allocations.every((a) => a.status === "confirmed"), true);
  assert.equal(store.tickets.length, 1);
  assert.equal(store.webhookEvents.length, 1);

  // Duplicate provider event is idempotent and never creates a second ticket.
  const duplicate = await postWebhook(basePayload);
  assert.equal(duplicate.status, 200);
  const duplicateData = dataOf<Rec>(duplicate.json);
  assert.equal(duplicateData.received, true);
  assert.equal(duplicateData.idempotent, true);
  assert.equal(duplicateData.outcome, "confirmed");
  assert.equal(duplicateData.ticketId, null);
  assert.equal(store.tickets.length, 1);
  assert.equal(store.webhookEvents.length, 1);
  assert.equal(store.payments.find((p) => String(p._id) === p0Id)?.status, "paid");

  // A new success event for an already-paid payment is a no-op.
  const alreadyPaid = await postWebhook(
    makeWebhookPayload(p0, { eventId: "qa_evt_already_paid_1" }),
  );
  assert.equal(alreadyPaid.status, 200);
  const alreadyPaidData = dataOf<Rec>(alreadyPaid.json);
  assert.equal(alreadyPaidData.outcome, "noop");
  assert.equal(alreadyPaidData.idempotent, false);
  assert.equal(alreadyPaidData.ticketId, null);
  assert.equal(store.tickets.length, 1);
  assert.equal(store.webhookEvents.length, 2);

  // Provider reference mismatch -> manual verification, no confirmation/ticket.
  const mismatchScenario = await createBookingAndPayment(
    ownerToken,
    catalog,
    String(pickSeat(catalog.seats, "S1", "2")._id),
    "web-mismatch",
  );
  const mismatchRes = await postWebhook(
    makeWebhookPayload(mismatchScenario.payment, {
      eventId: "qa_evt_mismatch_ref_1",
      providerOrderId: "PAY-QA-WRONG-ORDER-0001",
    }),
  );
  assert.equal(mismatchRes.status, 200);
  const mismatchData = dataOf<Rec>(mismatchRes.json);
  assert.equal(mismatchData.outcome, "pending_verification");
  assert.equal((mismatchData.payment as Rec).status, "pending_verification");
  assert.match(String((mismatchData.payment as Rec).failureReason), /mismatch/i);
  assert.equal(
    store.bookings.find((b) => String(b._id) === String(mismatchScenario.booking._id))?.status,
    "pending_payment",
  );
  assert.equal(store.tickets.length, 1);

  // Amount mismatch -> pending verification, booking preserved.
  const amountScenario = await createBookingAndPayment(
    ownerToken,
    catalog,
    String(pickSeat(catalog.seats, "C1", "1")._id),
    "web-amount",
  );
  const amountRes = await postWebhook(
    makeWebhookPayload(amountScenario.payment, {
      eventId: "qa_evt_mismatch_amount_1",
      amount: Number(amountScenario.payment.amount) + 1,
    }),
  );
  assert.equal(amountRes.status, 200);
  const amountData = dataOf<Rec>(amountRes.json);
  assert.equal(amountData.outcome, "pending_verification");
  assert.match(String((amountData.payment as Rec).failureReason), /amount mismatch/i);
  assert.equal(
    store.bookings.find((b) => String(b._id) === String(amountScenario.booking._id))?.status,
    "pending_payment",
  );
  assert.equal(store.tickets.length, 1);

  // Currency mismatch -> pending verification.
  const currencyScenario = await createBookingAndPayment(
    ownerToken,
    catalog,
    String(pickSeat(catalog.seats, "C1", "2")._id),
    "web-currency",
  );
  const currencyRes = await postWebhook(
    makeWebhookPayload(currencyScenario.payment, {
      eventId: "qa_evt_mismatch_currency_1",
      currency: "USD",
    }),
  );
  assert.equal(currencyRes.status, 200);
  const currencyData = dataOf<Rec>(currencyRes.json);
  assert.equal(currencyData.outcome, "pending_verification");
  assert.match(String((currencyData.payment as Rec).failureReason), /currency mismatch/i);
  assert.equal(store.tickets.length, 1);

  // Payment referencing a missing booking -> pending verification.
  const orphanPaymentId = new mongoose.Types.ObjectId();
  const orphanPayment: Rec = {
    _id: orphanPaymentId,
    bookingId: new mongoose.Types.ObjectId(),
    userId: new mongoose.Types.ObjectId(ids.ownerId),
    provider: "test",
    providerOrderId: "PAY-QA-ORPHAN-0001",
    amount: 180,
    currency: "BDT",
    status: "initiated",
    idempotencyKey: "qa-sec-pay-orphan",
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  store.payments.push(orphanPayment);
  const orphanRes = await postWebhook(
    makeWebhookPayload(orphanPayment, { eventId: "qa_evt_orphan_1" }),
  );
  assert.equal(orphanRes.status, 200);
  const orphanData = dataOf<Rec>(orphanRes.json);
  assert.equal(orphanData.outcome, "pending_verification");
  assert.equal((orphanData.payment as Rec).status, "pending_verification");
  assert.match(String((orphanData.payment as Rec).failureReason), /Booking not found/i);
  const orphanRow = store.payments.find((p) => String(p._id) === String(orphanPaymentId))!;
  assert.equal(orphanRow.status, "pending_verification");
  assert.equal(orphanRow.providerEventId, "qa_evt_orphan_1");
  assert.equal(store.tickets.length, 1);
});

test("webhook failed/cancelled/expired/allocation edge cases and booking concurrency/lock-version inventory controls", async () => {
  const ownerToken = ids.tokens.owner;
  const otherToken = ids.tokens.other;
  const catalog = await createCatalog();

  // 1) Failed then duplicate then delayed success.
  const failedScenario = await createBookingAndPayment(
    ownerToken,
    catalog,
    String(pickSeat(catalog.seats, "S1", "1")._id),
    "failed",
  );
  const failedId = String(failedScenario.booking._id);
  const failedPaymentId = String(failedScenario.payment._id);
  const failedEvent = makeWebhookPayload(failedScenario.payment, {
    eventId: "qa_evt_failed_1",
    type: "payment.failed",
  });
  const failedRes = await postWebhook(failedEvent);
  assert.equal(failedRes.status, 200);
  assert.equal(dataOf<Rec>(failedRes.json).outcome, "failed");
  assert.equal(store.payments.find((p) => String(p._id) === failedPaymentId)?.status, "failed");
  const failedBooking = store.bookings.find((b) => String(b._id) === failedId)!;
  assert.equal(failedBooking.status, "pending_payment");
  assert.equal(failedBooking.paymentStatus, "failed");
  assert.equal(store.allocations.find((a) => String(a.bookingId) === failedId)?.status, "held");
  assert.equal(store.tickets.length, 0);

  const failedDup = await postWebhook(failedEvent);
  assert.equal(failedDup.status, 200);
  assert.equal(dataOf<Rec>(failedDup.json).idempotent, true);
  assert.equal(dataOf<Rec>(failedDup.json).outcome, "failed");
  assert.equal(store.webhookEvents.length, 1);

  const delayedSuccess = await postWebhook(
    makeWebhookPayload(failedScenario.payment, { eventId: "qa_evt_delayed_success_1" }),
  );
  assert.equal(delayedSuccess.status, 200);
  const delayedData = dataOf<Rec>(delayedSuccess.json);
  assert.equal(delayedData.outcome, "pending_verification");
  assert.match(String((delayedData.payment as Rec).failureReason), /Delayed success/i);
  assert.equal(store.bookings.find((b) => String(b._id) === failedId)?.status, "pending_payment");
  assert.equal(store.tickets.length, 0);

  // 2) Cancelled attempt closes payment without releasing held allocation.
  const cancelledScenario = await createBookingAndPayment(
    ownerToken,
    catalog,
    String(pickSeat(catalog.seats, "S1", "2")._id),
    "cancelled",
  );
  const cancelledId = String(cancelledScenario.booking._id);
  const cancelledPaymentId = String(cancelledScenario.payment._id);
  const cancelledEvent = makeWebhookPayload(cancelledScenario.payment, {
    eventId: "qa_evt_cancelled_1",
    type: "payment.cancelled",
  });
  const cancelledRes = await postWebhook(cancelledEvent);
  assert.equal(cancelledRes.status, 200);
  assert.equal(dataOf<Rec>(cancelledRes.json).outcome, "cancelled");
  assert.equal(
    store.payments.find((p) => String(p._id) === cancelledPaymentId)?.status,
    "cancelled",
  );
  const cancelledBooking = store.bookings.find((b) => String(b._id) === cancelledId)!;
  assert.equal(cancelledBooking.status, "pending_payment");
  assert.equal(cancelledBooking.paymentStatus, "failed");
  assert.equal(store.allocations.find((a) => String(a.bookingId) === cancelledId)?.status, "held");
  const cancelledDup = await postWebhook(cancelledEvent);
  assert.equal(dataOf<Rec>(cancelledDup.json).idempotent, true);
  assert.equal(dataOf<Rec>(cancelledDup.json).outcome, "cancelled");
  const closedFailed = await postWebhook(
    makeWebhookPayload(cancelledScenario.payment, {
      eventId: "qa_evt_closed_failed_1",
      type: "payment.failed",
    }),
  );
  assert.equal(closedFailed.status, 200);
  assert.equal(dataOf<Rec>(closedFailed.json).outcome, "noop");
  assert.equal(store.tickets.length, 0);

  // 3) Delayed success after hold expiry expires booking + allocations, no ticket.
  const expiredScenario = await createBookingAndPayment(
    ownerToken,
    catalog,
    String(pickSeat(catalog.seats, "C1", "1")._id),
    "expired",
  );
  const expiredId = String(expiredScenario.booking._id);
  const expiredRow = store.bookings.find((b) => String(b._id) === expiredId)!;
  expiredRow.holdExpiresAt = new Date(Date.now() - 60_000);
  const expiredRes = await postWebhook(
    makeWebhookPayload(expiredScenario.payment, { eventId: "qa_evt_expired_hold_1" }),
  );
  assert.equal(expiredRes.status, 200);
  const expiredData = dataOf<Rec>(expiredRes.json);
  assert.equal(expiredData.outcome, "pending_verification");
  assert.match(String((expiredData.payment as Rec).failureReason), /hold expired/i);
  const expiredBookingAfter = store.bookings.find((b) => String(b._id) === expiredId)!;
  assert.equal(expiredBookingAfter.status, "expired");
  assert.equal(expiredBookingAfter.paymentStatus, "unpaid");
  assert.equal(store.allocations.find((a) => String(a.bookingId) === expiredId)?.status, "expired");
  assert.equal(store.tickets.length, 0);

  // 4) Missing allocation record -> pending verification (no confirmation).
  const missingAllocScenario = await createBookingAndPayment(
    ownerToken,
    catalog,
    String(pickSeat(catalog.seats, "C1", "2")._id),
    "missing-alloc",
  );
  const missingAllocId = String(missingAllocScenario.booking._id);
  store.allocations = store.allocations.filter((a) => String(a.bookingId) !== missingAllocId);
  const missingAllocRes = await postWebhook(
    makeWebhookPayload(missingAllocScenario.payment, { eventId: "qa_evt_missing_alloc_1" }),
  );
  assert.equal(missingAllocRes.status, 200);
  const missingAllocData = dataOf<Rec>(missingAllocRes.json);
  assert.equal(missingAllocData.outcome, "pending_verification");
  assert.match(
    String((missingAllocData.payment as Rec).failureReason),
    /allocation state is inconsistent/i,
  );
  assert.equal(
    store.bookings.find((b) => String(b._id) === missingAllocId)?.status,
    "pending_payment",
  );
  assert.equal(store.tickets.length, 0);

  // 5) Conflicting confirmed seat allocation -> pending verification.
  const conflictSeat = pickSeat(catalog.seats, "C1", "3");
  const allocationConflictScenario = await createBookingAndPayment(
    ownerToken,
    catalog,
    String(conflictSeat._id),
    "alloc-conflict",
  );
  const conflictBookingId = String(allocationConflictScenario.booking._id);
  const conflictingBookingId = new mongoose.Types.ObjectId();
  store.allocations.push({
    _id: new mongoose.Types.ObjectId(),
    occurrenceId: new mongoose.Types.ObjectId(catalog.occurrenceId),
    seatId: new mongoose.Types.ObjectId(String(conflictSeat._id)),
    bookingId: conflictingBookingId,
    userId: new mongoose.Types.ObjectId(ids.otherId),
    fromStationId: new mongoose.Types.ObjectId(catalog.stations.a),
    toStationId: new mongoose.Types.ObjectId(catalog.stations.c),
    fromStopOrder: 1,
    toStopOrder: 3,
    status: "confirmed",
    holdExpiresAt: new Date(Date.now() + 3600_000),
    idempotencyKey: "qa-sec-conflicting-allocation",
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const conflictRes = await postWebhook(
    makeWebhookPayload(allocationConflictScenario.payment, {
      eventId: "qa_evt_alloc_conflict_1",
    }),
  );
  assert.equal(conflictRes.status, 200);
  const conflictData = dataOf<Rec>(conflictRes.json);
  assert.equal(conflictData.outcome, "pending_verification");
  assert.match(String((conflictData.payment as Rec).failureReason), /inventory conflict/i);
  assert.equal(
    store.bookings.find((b) => String(b._id) === conflictBookingId)?.status,
    "pending_payment",
  );
  assert.equal(store.tickets.length, 0);
  // Remove synthetic conflicting allocation before inventory assertions.
  store.allocations = store.allocations.filter(
    (a) => String(a.bookingId) !== String(conflictingBookingId),
  );

  // 6) Sequential same-seat conflict, transaction rollback of lock version,
  // idempotent retry stability, and no extra booking/allocation rows.
  const lockSeat = pickSeat(catalog.seats, "S1", "3");
  const lockedBooking = await createBooking(
    ownerToken,
    catalog,
    String(lockSeat._id),
    "qa-sec-lock-owner-1",
    "Lock Seat Passenger",
  );
  const lockedBookingId = String(lockedBooking.booking._id);
  const occurrenceRow = () =>
    store.occurrences.find((o) => String(o._id) === catalog.occurrenceId)!;
  const lockVersionAfterCreate = Number(occurrenceRow().bookingLockVersion);
  assert.ok(lockVersionAfterCreate >= 1, "booking creation should bump occurrence lock version");
  const bookingCount = store.bookings.length;
  const allocationCount = store.allocations.length;

  const conflictBooking = await api("/bookings", {
    method: "POST",
    token: otherToken,
    headers: { "Idempotency-Key": "qa-sec-lock-other-conflict" },
    body: {
      occurrenceId: catalog.occurrenceId,
      fromStationId: catalog.stations.a,
      toStationId: catalog.stations.c,
      seats: [{ seatId: String(lockSeat._id) }],
      passenger: { fullName: "Conflicting Passenger", phone: "01722222222" },
    },
  });
  assertErrorEnvelope(conflictBooking, 409, "CONFLICT", "same-seat overlapping conflict");
  assert.equal(Number(occurrenceRow().bookingLockVersion), lockVersionAfterCreate);
  assert.equal(store.bookings.length, bookingCount);
  assert.equal(store.allocations.length, allocationCount);

  const idempotentRetry = await retryBooking(
    ownerToken,
    catalog,
    String(lockSeat._id),
    "qa-sec-lock-owner-1",
  );
  assert.equal(idempotentRetry.status, 200);
  const idempotentRetryData = dataOf<{ booking: Rec; idempotent: boolean }>(idempotentRetry.json);
  assert.equal(idempotentRetryData.idempotent, true);
  assert.equal(String(idempotentRetryData.booking._id), lockedBookingId);
  assert.equal("idempotencyKey" in idempotentRetryData.booking, false);
  assertNoSensitiveKeys(idempotentRetry.json, "inventory idempotent retry");
  assert.equal(Number(occurrenceRow().bookingLockVersion), lockVersionAfterCreate);
  assert.equal(store.bookings.length, bookingCount);
  assert.equal(store.allocations.length, allocationCount);
});
