import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  STORE_KEYS,
  createApi,
  dataOf,
  errorCode,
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
// QA integration suite: full passenger journey against the real Express app,
// validation, RBAC middleware, services and audit/settings logic with an
// in-memory Mongoose harness (no local MongoDB replica set available).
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

function futureJourneyDate(days = 7) {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function cookieValue(result: ApiResult, name = "rt_session"): string {
  const raw = result.headers.get("set-cookie") ?? "";
  const match = raw.match(new RegExp(`${name}=([^;]+)`));
  assert.ok(match, `expected ${name} cookie, got: ${raw}`);
  return match[1];
}

function cookieHeader(token: string) {
  return `rt_session=${token}`;
}

async function registerPassenger(email: string, password = "Passenger123!") {
  const res = await api("/auth/register", {
    method: "POST",
    body: { name: "QA Passenger", email, phone: "01711111111", password },
  });
  assert.equal(res.status, 201);
  const data = dataOf<{ user: Rec; sessionExpiresAt: string }>(res.json);
  return {
    userId: String(data.user.id),
    token: cookieValue(res),
    res,
  };
}

type Catalog = {
  journeyDate: string;
  stations: { a: string; b: string; c: string; d: string };
  trainId: string;
  routeId: string;
  scheduleId: string;
  occurrenceId: string;
  seats: Array<Rec>;
};

async function createCatalog(overrides: { seatCount?: number } = {}): Promise<Catalog> {
  const journeyDate = futureJourneyDate();
  const adminToken = ids.tokens.admin;
  const stationDefs = [
    ["QAA", "QA Origin", "Dhaka"],
    ["QAB", "QA Mid One", "Narayanganj"],
    ["QAC", "QA Mid Two", "Comilla"],
    ["QAD", "QA Destination", "Chattogram"],
  ] as const;
  const stationIds: string[] = [];
  for (const [code, name, city] of stationDefs) {
    const res = await api("/admin/stations", {
      method: "POST",
      token: adminToken,
      body: { code, name, city },
    });
    assert.equal(res.status, 201);
    stationIds.push(String(dataOf<Rec>(res.json)._id));
  }

  const trainRes = await api("/admin/trains", {
    method: "POST",
    token: adminToken,
    body: { trainNumber: "QA-701", name: "QA Express" },
  });
  assert.equal(trainRes.status, 201);
  const trainId = String(dataOf<Rec>(trainRes.json)._id);

  const routeRes = await api("/admin/routes", {
    method: "POST",
    token: adminToken,
    body: {
      code: "qa-route-1",
      name: "Origin to Destination",
      stops: [
        { stationId: stationIds[0], stopOrder: 1, departureOffsetMinutes: 0, dayOffset: 0 },
        {
          stationId: stationIds[1],
          stopOrder: 2,
          arrivalOffsetMinutes: 120,
          departureOffsetMinutes: 130,
          dayOffset: 0,
        },
        {
          stationId: stationIds[2],
          stopOrder: 3,
          arrivalOffsetMinutes: 240,
          departureOffsetMinutes: 250,
          dayOffset: 0,
        },
        { stationId: stationIds[3], stopOrder: 4, arrivalOffsetMinutes: 360, dayOffset: 0 },
      ],
    },
  });
  assert.equal(routeRes.status, 201);
  const routeId = String(dataOf<Rec>(routeRes.json)._id);

  const weekday = new Date(`${journeyDate}T00:00:00Z`).getUTCDay();
  const scheduleRes = await api("/admin/schedules", {
    method: "POST",
    token: adminToken,
    body: {
      trainId,
      routeId,
      scheduleCode: "qa-sch-1",
      departureTime: "08:00",
      arrivalTime: "14:00",
      operatingDays: [weekday],
      status: "active",
      coachTemplate: [
        { coachCode: "S1", classCode: "SNIGDHA", seatCount: overrides.seatCount ?? 3 },
        { coachCode: "C1", classCode: "S_CHAIR", seatCount: 2 },
      ],
    },
  });
  assert.equal(scheduleRes.status, 201);
  const scheduleId = String(dataOf<Rec>(scheduleRes.json)._id);

  const occRes = await api(`/admin/schedules/${scheduleId}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate },
  });
  assert.equal(occRes.status, 201);
  const occData = dataOf<{ occurrence: Rec; seatsGenerated: number }>(occRes.json);
  const occurrenceId = String(occData.occurrence._id);

  const seatsRes = await api(`/admin/occurrences/${occurrenceId}/seats?limit=100`, {
    token: adminToken,
  });
  assert.equal(seatsRes.status, 200);
  const seats = dataOf<Rec[]>(seatsRes.json);

  return {
    journeyDate,
    stations: { a: stationIds[0], b: stationIds[1], c: stationIds[2], d: stationIds[3] },
    trainId,
    routeId,
    scheduleId,
    occurrenceId,
    seats,
  };
}

function seatIdFor(catalog: Catalog, coachCode: string, seatNumber: string): string {
  const seat = catalog.seats.find((s) => s.coachCode === coachCode && s.seatNumber === seatNumber);
  assert.ok(seat, `missing seat ${coachCode}/${seatNumber}`);
  return String(seat._id);
}

function bookingBody(
  catalog: Catalog,
  seatIds: string[],
  fromStationId: string,
  toStationId: string,
) {
  return {
    occurrenceId: catalog.occurrenceId,
    fromStationId,
    toStationId,
    seats: seatIds.map((seatId) => ({ seatId })),
    passenger: {
      fullName: "Amina Rahman",
      phone: "01700000000",
      age: 30,
      gender: "female",
    },
  };
}

async function createBooking(
  token: string,
  body: Rec,
  idempotencyKey: string,
): Promise<{ status: number; json: Rec; booking: Rec }> {
  const res = await api("/bookings", {
    method: "POST",
    token,
    headers: { "Idempotency-Key": idempotencyKey },
    body,
  });
  const booking =
    res.status === 201 || res.status === 200
      ? dataOf<{ booking: Rec }>(res.json).booking
      : ({} as Rec);
  return { status: res.status, json: res.json, booking };
}

test("passenger auth, session cookies, profile and password lifecycle", async () => {
  const registerRes = await api("/auth/register", {
    method: "POST",
    body: {
      name: "Nadia Akter",
      email: "Nadia@Example.com",
      phone: "01722222222",
      password: "Passenger123!",
    },
  });
  assert.equal(registerRes.status, 201);
  const registerData = dataOf<{ user: Rec; sessionExpiresAt: string }>(registerRes.json);
  assert.equal(registerData.user.role, "passenger");
  assert.equal(registerData.user.status, "active");
  assert.equal(registerData.user.email, "nadia@example.com");
  assert.equal("passwordHash" in registerData.user, false);
  assert.equal(JSON.stringify(registerRes.json).includes("passwordHash"), false);
  const setCookie = registerRes.headers.get("set-cookie") ?? "";
  assert.match(setCookie, /rt_session=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  const firstToken = cookieValue(registerRes);

  const meCookie = await api("/auth/me", { cookie: cookieHeader(firstToken) });
  assert.equal(meCookie.status, 200);
  assert.equal(dataOf<{ user: Rec }>(meCookie.json).user.email, "nadia@example.com");

  const duplicate = await api("/auth/register", {
    method: "POST",
    body: { name: "Dup", email: "nadia@example.com", password: "Passenger123!" },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(errorCode(duplicate.json), "CONFLICT");

  const roleAttempt = await api("/auth/register", {
    method: "POST",
    body: {
      name: "Escalate",
      email: "escalate@example.com",
      password: "Passenger123!",
      role: "admin",
    },
  });
  assert.equal(roleAttempt.status, 400);
  assert.equal(errorCode(roleAttempt.json), "VALIDATION_ERROR");

  const wrongLogin = await api("/auth/login", {
    method: "POST",
    body: { email: "nadia@example.com", password: "WrongPass123!" },
  });
  assert.equal(wrongLogin.status, 401);
  assert.equal(errorCode(wrongLogin.json), "UNAUTHORIZED");

  const loginRes = await api("/auth/login", {
    method: "POST",
    body: { email: "NADIA@example.com", password: "Passenger123!" },
  });
  assert.equal(loginRes.status, 200);
  const secondToken = cookieValue(loginRes);
  assert.notEqual(secondToken, firstToken);
  const loginData = dataOf<{ user: Rec }>(loginRes.json);
  assert.ok(loginData.user.lastLoginAt);

  // Profile update accepts only safe fields.
  const updateRes = await api("/users/me", {
    method: "PATCH",
    token: firstToken,
    body: { name: "Nadia Updated", phone: "01733333333" },
  });
  assert.equal(updateRes.status, 200);
  const updated = dataOf<{ user: Rec }>(updateRes.json).user;
  assert.equal(updated.name, "Nadia Updated");
  assert.equal(updated.phone, "01733333333");
  assert.equal("passwordHash" in updated, false);

  const massAssign = await api("/users/me", {
    method: "PATCH",
    token: firstToken,
    body: { role: "admin" },
  });
  assert.equal(massAssign.status, 400);
  assert.equal(errorCode(massAssign.json), "VALIDATION_ERROR");

  // Password change verifies current password and revokes other sessions.
  const badPw = await api("/users/me/password", {
    method: "POST",
    token: firstToken,
    body: { currentPassword: "WrongPass123!", newPassword: "NewPassenger123!" },
  });
  assert.equal(badPw.status, 422);
  assert.equal(errorCode(badPw.json), "BUSINESS_RULE_VIOLATION");

  const changePw = await api("/users/me/password", {
    method: "POST",
    token: firstToken,
    body: { currentPassword: "Passenger123!", newPassword: "NewPassenger123!" },
  });
  assert.equal(changePw.status, 200);
  const changeData = dataOf<{ success: boolean; revokedOtherSessions: number }>(
    changePw.json,
  );
  assert.equal(changeData.success, true);
  assert.equal(changeData.revokedOtherSessions, 1);

  const otherSession = await api("/auth/me", { token: secondToken });
  assert.equal(otherSession.status, 401);
  const currentSession = await api("/auth/me", { token: firstToken });
  assert.equal(currentSession.status, 200);

  const oldLogin = await api("/auth/login", {
    method: "POST",
    body: { email: "nadia@example.com", password: "Passenger123!" },
  });
  assert.equal(oldLogin.status, 401);
  const newLogin = await api("/auth/login", {
    method: "POST",
    body: { email: "nadia@example.com", password: "NewPassenger123!" },
  });
  assert.equal(newLogin.status, 200);

  // Logout revokes the current session and clears the cookie.
  const logoutRes = await api("/auth/logout", {
    method: "POST",
    token: firstToken,
  });
  assert.equal(logoutRes.status, 200);
  assert.equal(dataOf<{ success: boolean }>(logoutRes.json).success, true);
  assert.match(logoutRes.headers.get("set-cookie") ?? "", /rt_session=;/);
  const afterLogout = await api("/auth/me", { token: firstToken });
  assert.equal(afterLogout.status, 401);
  const stillValid = await api("/auth/me", { token: newLogin.headers.get("set-cookie") ? cookieValue(newLogin) : "" });
  assert.equal(stillValid.status, 200);
});

test("catalog setup, search, availability, booking idempotency/conflicts and segment partial overlaps", async () => {
  const catalog = await createCatalog();
  const { token: passengerToken } = await registerPassenger("journey1@example.com");
  const { token: otherToken } = await registerPassenger("journey2@example.com");
  const adminToken = ids.tokens.admin;

  // Idempotent occurrence generation + coach/seat materialization.
  const duplicateOcc = await api(`/admin/schedules/${catalog.scheduleId}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate: catalog.journeyDate },
  });
  assert.equal(duplicateOcc.status, 200);
  const dupData = dataOf<{ occurrence: Rec; idempotent: boolean; seatsGenerated: number }>(
    duplicateOcc.json,
  );
  assert.equal(dupData.idempotent, true);
  assert.equal(String(dupData.occurrence._id), catalog.occurrenceId);
  assert.equal(dupData.seatsGenerated, 5);
  assert.equal(store.seats.length, 5);
  assert.equal(
    store.occurrences.find((o) => String(o._id) === catalog.occurrenceId)?.bookingLockVersion,
    0,
  );

  const coachesRes = await api(`/admin/occurrences/${catalog.occurrenceId}/coaches`, {
    token: adminToken,
  });
  assert.equal(coachesRes.status, 200);
  const coaches = dataOf<Rec[]>(coachesRes.json);
  assert.equal(coaches.length, 2);
  assert.deepEqual(
    coaches.map((c) => c.coachCode).sort(),
    ["C1", "S1"],
  );

  const filteredSeats = await api(
    `/admin/occurrences/${catalog.occurrenceId}/seats?classCode=SNIGDHA&coachCode=S1`,
    { token: adminToken },
  );
  assert.equal(filteredSeats.status, 200);
  const snigdhaSeats = dataOf<Rec[]>(filteredSeats.json);
  assert.equal(snigdhaSeats.length, 3);
  assert.ok(snigdhaSeats.every((s) => s.classCode === "SNIGDHA" && s.coachCode === "S1"));

  // Search finds the scheduled occurrence and computes segment times.
  const search = await api(
    `/search/trains?fromStationId=${catalog.stations.a}&toStationId=${catalog.stations.c}&journeyDate=${catalog.journeyDate}`,
  );
  assert.equal(search.status, 200);
  const searchRows = dataOf<Rec[]>(search.json);
  assert.equal(searchRows.length, 1);
  const row = searchRows[0];
  assert.equal(row.occurrenceId, catalog.occurrenceId);
  assert.equal((row.train as Rec).trainNumber, "QA-701");
  assert.equal((row.from as Rec).stopOrder, 1);
  assert.equal((row.to as Rec).stopOrder, 3);
  assert.equal(row.durationMinutes, 240);
  assert.equal(new Date((row.from as Rec).departureAt as string).toISOString(), `${catalog.journeyDate}T08:00:00.000Z`);
  assert.equal(new Date((row.to as Rec).arrivalAt as string).toISOString(), `${catalog.journeyDate}T12:00:00.000Z`);

  const reverseSearch = await api(
    `/search/trains?fromStationId=${catalog.stations.c}&toStationId=${catalog.stations.a}&journeyDate=${catalog.journeyDate}`,
  );
  assert.equal(reverseSearch.status, 200);
  assert.deepEqual(dataOf<Rec[]>(reverseSearch.json), []);

  const pastSearch = await api(
    `/search/trains?fromStationId=${catalog.stations.a}&toStationId=${catalog.stations.b}&journeyDate=2020-01-01`,
  );
  assert.equal(pastSearch.status, 400);
  assert.equal(errorCode(pastSearch.json), "VALIDATION_ERROR");

  const sameStation = await api(
    `/search/trains?fromStationId=${catalog.stations.a}&toStationId=${catalog.stations.a}&journeyDate=${catalog.journeyDate}`,
  );
  assert.equal(sameStation.status, 400);

  // Availability initially shows all seats available in both coaches.
  const availability = await api(
    `/occurrences/${catalog.occurrenceId}/availability?fromStationId=${catalog.stations.a}&toStationId=${catalog.stations.c}`,
  );
  assert.equal(availability.status, 200);
  const availData = dataOf<Rec>(availability.json);
  assert.equal((availData.summary as Rec).totalSeats, 5);
  assert.equal((availData.summary as Rec).availableSeats, 5);
  assert.equal((availData.coaches as Rec[]).length, 2);
  assert.ok(
    (availData.coaches as Rec[]).every((coach) =>
      (coach.seats as Rec[]).every((seat) => seat.status === "available"),
    ),
  );

  const seatSnigdha1 = seatIdFor(catalog, "S1", "1");
  const seatSnigdha2 = seatIdFor(catalog, "S1", "2");
  const seatChair1 = seatIdFor(catalog, "C1", "1");

  // Booking validation and required Idempotency-Key.
  const bodyAC = bookingBody(catalog, [seatSnigdha1], catalog.stations.a, catalog.stations.c);
  const missingKey = await api("/bookings", {
    method: "POST",
    token: passengerToken,
    body: bodyAC,
  });
  assert.equal(missingKey.status, 400);
  assert.equal(errorCode(missingKey.json), "VALIDATION_ERROR");

  const duplicateSeats = await createBooking(
    passengerToken,
    bookingBody(catalog, [seatSnigdha1, seatSnigdha1], catalog.stations.a, catalog.stations.c),
    "dup-seat-key",
  );
  assert.equal(duplicateSeats.status, 400);

  const invalidStation = await createBooking(
    passengerToken,
    bookingBody(catalog, [seatSnigdha1], catalog.stations.c, catalog.stations.a),
    "reverse-seg-key",
  );
  assert.equal(invalidStation.status, 400);
  assert.equal(errorCode(invalidStation.json), "VALIDATION_ERROR");

  const foreignSeat = await createBooking(
    passengerToken,
    bookingBody(catalog, ["507f1f77bcf86cd799439011"], catalog.stations.a, catalog.stations.c),
    "foreign-seat-key",
  );
  assert.equal(foreignSeat.status, 400);

  // Create booking, verify hold + fare (2 stops distance * 50 * SNIGDHA 1.8 = 180).
  const created = await createBooking(passengerToken, bodyAC, "book-a-c-1");
  assert.equal(created.status, 201);
  assert.equal(created.booking.status, "pending_payment");
  assert.equal(created.booking.paymentStatus, "unpaid");
  assert.equal(created.booking.refundStatus, "not_requested");
  assert.equal(created.booking.totalAmountMinor, 180);
  assert.equal(created.booking.currency, "BDT");
  assert.equal(String(created.booking.fromStopOrder), "1");
  assert.equal(String(created.booking.toStopOrder), "3");
  assert.ok(new Date(created.booking.holdExpiresAt as string).getTime() > Date.now());
  const bookingId = String(created.booking._id);
  const bookingIdem = await createBooking(passengerToken, bodyAC, "book-a-c-1");
  assert.equal(bookingIdem.status, 200);
  assert.equal(String(bookingIdem.booking._id), bookingId);
  assert.equal(store.bookings.length, 1);
  assert.equal(store.allocations.length, 1);
  assert.equal(store.allocations[0].status, "held");
  assert.equal(
    store.occurrences.find((o) => String(o._id) === catalog.occurrenceId)?.bookingLockVersion,
    1,
  );

  // Same seat/overlapping segment from another passenger is rejected (409).
  const conflict = await createBooking(
    otherToken,
    bookingBody(catalog, [seatSnigdha1], catalog.stations.a, catalog.stations.c),
    "book-a-c-2",
  );
  assert.equal(conflict.status, 409);
  assert.equal(errorCode(conflict.json), "CONFLICT");
  assert.equal(store.bookings.length, 1);
  // Failed transaction rolls back the occurrence write-lock bump.
  assert.equal(
    store.occurrences.find((o) => String(o._id) === catalog.occurrenceId)?.bookingLockVersion,
    1,
  );

  // Non-overlapping downstream segment on the same physical seat succeeds.
  const downstream = await createBooking(
    otherToken,
    bookingBody(catalog, [seatSnigdha1], catalog.stations.c, catalog.stations.d),
    "book-c-d-1",
  );
  assert.equal(downstream.status, 201);
  assert.equal(downstream.booking.totalAmountMinor, 100);
  assert.equal(String(downstream.booking.fromStopOrder), "3");
  assert.equal(String(downstream.booking.toStopOrder), "4");
  assert.equal(store.allocations.filter((a) => String(a.seatId) === seatSnigdha1).length, 2);
  assert.equal(
    store.occurrences.find((o) => String(o._id) === catalog.occurrenceId)?.bookingLockVersion,
    2,
  );

  // Overlapping mid segment B->C cannot take either A->C's or C->D's seat? B->C
  // overlaps A->C and touches C->D at endpoint (no overlap with C->D since range
  // starts at 3 and requested ends at 3), so conflict comes from A->C.
  const overlapMid = await createBooking(
    otherToken,
    bookingBody(catalog, [seatSnigdha1], catalog.stations.b, catalog.stations.c),
    "book-b-c-1",
  );
  assert.equal(overlapMid.status, 409);

  // Full A->D overlaps both allocations and is blocked.
  const overlapFull = await createBooking(
    otherToken,
    bookingBody(catalog, [seatSnigdha1], catalog.stations.a, catalog.stations.d),
    "book-a-d-1",
  );
  assert.equal(overlapFull.status, 409);

  // Availability reflects held seats for overlapping query, and still free for
  // non-overlapping downstream segment when queried A->C? A->C sees A->C held.
  const availabilityAfter = await api(
    `/occurrences/${catalog.occurrenceId}/availability?fromStationId=${catalog.stations.a}&toStationId=${catalog.stations.c}`,
  );
  assert.equal(availabilityAfter.status, 200);
  const afterData = dataOf<Rec>(availabilityAfter.json);
  assert.equal((afterData.summary as Rec).availableSeats, 4);
  const s1Coach = (afterData.coaches as Rec[]).find((c) => c.coachCode === "S1") as Rec;
  const heldSeat = (s1Coach.seats as Rec[]).find((s) => s.seatId === seatSnigdha1) as Rec;
  assert.equal(heldSeat.status, "held");

  // Seat on another coach/seat remains available and can be booked concurrently
  // (sequential holder verifies uniqueness across allocations).
  const secondBooking = await createBooking(
    passengerToken,
    bookingBody(catalog, [seatSnigdha2], catalog.stations.a, catalog.stations.c),
    "book-a-c-3",
  );
  assert.equal(secondBooking.status, 201);
  assert.equal(store.allocations.filter((a) => a.status === "held").length, 3);

  // Stale hold cleanup expires the stale booking across ALL its seats, not just
  // the seat requested by the next booking.
  const stale = await createBooking(
    passengerToken,
    bookingBody(catalog, [seatChair1, seatIdFor(catalog, "C1", "2")], catalog.stations.a, catalog.stations.c),
    "book-stale-1",
  );
  assert.equal(stale.status, 201);
  const staleBookingId = String(stale.booking._id);
  const staleRow = store.bookings.find((b) => String(b._id) === staleBookingId)!;
  staleRow.holdExpiresAt = new Date(Date.now() - 60_000);
  for (const alloc of store.allocations.filter((a) => String(a.bookingId) === staleBookingId)) {
    alloc.holdExpiresAt = new Date(Date.now() - 60_000);
  }
  const reclaimRes = await createBooking(
    otherToken,
    bookingBody(catalog, [seatChair1], catalog.stations.a, catalog.stations.c),
    "book-reclaim-1",
  );
  assert.equal(reclaimRes.status, 201);
  assert.equal(staleRow.status, "expired");
  assert.equal(staleRow.paymentStatus, "unpaid");
  const staleAllocations = store.allocations.filter((a) => String(a.bookingId) === staleBookingId);
  assert.equal(staleAllocations.length, 2);
  assert.ok(staleAllocations.every((a) => a.status === "expired"));
  assert.ok(staleAllocations.every((a) => a.releasedAt));
  const freshAlloc = store.allocations.find(
    (a) => String(a.bookingId) === String(reclaimRes.booking._id),
  )!;
  assert.equal(freshAlloc.status, "held");
});

test("payment initiation, server-verified simulation, tickets, QR verification, history and ownership", async () => {
  const catalog = await createCatalog();
  const { token: passengerToken, userId } = await registerPassenger("pay1@example.com");
  const { token: otherToken } = await registerPassenger("pay2@example.com");
  const adminToken = ids.tokens.admin;
  const seat1 = seatIdFor(catalog, "S1", "1");
  const seat2 = seatIdFor(catalog, "S1", "2");
  const seat3 = seatIdFor(catalog, "C1", "1");

  const bookingRes = await createBooking(
    passengerToken,
    bookingBody(catalog, [seat1], catalog.stations.a, catalog.stations.c),
    "pay-book-1",
  );
  assert.equal(bookingRes.status, 201);
  const bookingId = String(bookingRes.booking._id);

  const secondBookingRes = await createBooking(
    passengerToken,
    bookingBody(catalog, [seat2], catalog.stations.a, catalog.stations.c),
    "pay-book-2",
  );
  assert.equal(secondBookingRes.status, 201);
  const secondBookingId = String(secondBookingRes.booking._id);

  // Initiate validation & ownership checks.
  const missingKey = await api("/payments/initiate", {
    method: "POST",
    token: passengerToken,
    body: { bookingId },
  });
  assert.equal(missingKey.status, 400);
  assert.equal(errorCode(missingKey.json), "VALIDATION_ERROR");

  const otherInitiate = await api("/payments/initiate", {
    method: "POST",
    token: otherToken,
    headers: { "Idempotency-Key": "steal-pay-1" },
    body: { bookingId },
  });
  assert.equal(otherInitiate.status, 403);
  assert.equal(errorCode(otherInitiate.json), "FORBIDDEN");

  const nonexistentBooking = await api("/payments/initiate", {
    method: "POST",
    token: passengerToken,
    headers: { "Idempotency-Key": "missing-booking" },
    body: { bookingId: "507f1f77bcf86cd799439011" },
  });
  assert.equal(nonexistentBooking.status, 404);

  const initiate = await api("/payments/initiate", {
    method: "POST",
    token: passengerToken,
    headers: { "Idempotency-Key": "pay-key-1" },
    body: { bookingId },
  });
  assert.equal(initiate.status, 201);
  const initData = dataOf<{ payment: Rec; checkoutUrl: string; idempotent: boolean }>(
    initiate.json,
  );
  assert.equal(initData.idempotent, false);
  assert.equal(initData.payment.status, "initiated");
  assert.equal(initData.payment.provider, "test");
  assert.equal(initData.payment.amount, 180);
  assert.match(initData.checkoutUrl, /^http:\/\/localhost:3000\/dashboard\/payments\/checkout\//);
  assert.equal("idempotencyKey" in initData.payment, false);
  assert.equal("providerEventId" in initData.payment, false);
  const paymentId = String(initData.payment._id);
  assert.equal(
    store.bookings.find((b) => String(b._id) === bookingId)?.paymentStatus,
    "pending",
  );

  // Idempotent retry with same key returns same payment.
  const replay = await api("/payments/initiate", {
    method: "POST",
    token: passengerToken,
    headers: { "Idempotency-Key": "pay-key-1" },
    body: { bookingId },
  });
  assert.equal(replay.status, 200);
  const replayData = dataOf<{ payment: Rec; checkoutUrl: string; idempotent: boolean }>(
    replay.json,
  );
  assert.equal(replayData.idempotent, true);
  assert.equal(String(replayData.payment._id), paymentId);
  assert.equal(replayData.checkoutUrl, initData.checkoutUrl);
  assert.equal(store.payments.length, 1);

  // Same key for a different booking is rejected.
  const reusedKey = await api("/payments/initiate", {
    method: "POST",
    token: passengerToken,
    headers: { "Idempotency-Key": "pay-key-1" },
    body: { bookingId: secondBookingId },
  });
  assert.equal(reusedKey.status, 409);
  assert.equal(errorCode(reusedKey.json), "IDEMPOTENCY_CONFLICT");

  // A newer payment attempt supersedes the earlier initiated attempt.
  const secondInitiate = await api("/payments/initiate", {
    method: "POST",
    token: passengerToken,
    headers: { "Idempotency-Key": "pay-key-2" },
    body: { bookingId },
  });
  assert.equal(secondInitiate.status, 201);
  const secondPaymentId = String(
    dataOf<{ payment: Rec }>(secondInitiate.json).payment._id,
  );
  assert.notEqual(secondPaymentId, paymentId);
  assert.equal(store.payments.find((p) => String(p._id) === paymentId)?.status, "cancelled");
  assert.equal(
    store.payments.find((p) => String(p._id) === secondPaymentId)?.status,
    "initiated",
  );

  // Ownership checks on payment verify/simulate/read.
  const otherVerify = await api(`/payments/${secondPaymentId}/verify`, {
    method: "POST",
    token: otherToken,
    body: {},
  });
  assert.equal(otherVerify.status, 403);
  const adminVerify = await api(`/payments/${secondPaymentId}/verify`, {
    method: "POST",
    token: adminToken,
    body: {},
  });
  assert.equal(adminVerify.status, 403);
  const ownerTestVerify = await api(`/payments/${secondPaymentId}/verify`, {
    method: "POST",
    token: passengerToken,
    body: {},
  });
  assert.equal(ownerTestVerify.status, 200);
  assert.equal(dataOf<{ verified: boolean }>(ownerTestVerify.json).verified, false);

  const otherSim = await api(`/payments/${secondPaymentId}/simulate`, {
    method: "POST",
    token: otherToken,
    body: { outcome: "success" },
  });
  assert.equal(otherSim.status, 403);
  assert.equal(errorCode(otherSim.json), "FORBIDDEN");

  const simulate = await api(`/payments/${secondPaymentId}/simulate`, {
    method: "POST",
    token: passengerToken,
    body: { outcome: "success" },
  });
  assert.equal(simulate.status, 200);
  const simData = dataOf<{
    outcome: string;
    payment: Rec;
    bookingStatus: string;
    ticketId: string;
  }>(simulate.json);
  assert.equal(simData.outcome, "confirmed");
  assert.equal(simData.bookingStatus, "confirmed");
  assert.equal(simData.payment.status, "paid");
  assert.ok(simData.ticketId);
  assert.equal("idempotencyKey" in simData.payment, false);
  assert.equal("providerEventId" in simData.payment, false);

  const bookedRow = store.bookings.find((b) => String(b._id) === bookingId)!;
  assert.equal(bookedRow.status, "confirmed");
  assert.equal(bookedRow.paymentStatus, "paid");
  assert.ok(bookedRow.confirmedAt);
  assert.ok(
    store.allocations
      .filter((a) => String(a.bookingId) === bookingId)
      .every((a) => a.status === "confirmed"),
  );
  const ticketRow = store.tickets.find((t) => String(t.bookingId) === bookingId)!;
  assert.ok(ticketRow);
  assert.equal(ticketRow.status, "active");
  assert.match(String(ticketRow.qrTokenHash), /^[a-f0-9]{64}$/);

  const reSimulate = await api(`/payments/${secondPaymentId}/simulate`, {
    method: "POST",
    token: passengerToken,
    body: { outcome: "success" },
  });
  assert.equal(reSimulate.status, 422);
  assert.equal(errorCode(reSimulate.json), "BUSINESS_RULE_VIOLATION");

  // Verify response reflects paid state, booking summary and no secrets.
  const verified = await api(`/payments/${secondPaymentId}/verify`, {
    method: "POST",
    token: passengerToken,
    body: {},
  });
  assert.equal(verified.status, 200);
  const verifiedData = dataOf<{ verified: boolean; payment: Rec; booking: Rec }>(
    verified.json,
  );
  assert.equal(verifiedData.verified, true);
  assert.equal(verifiedData.payment.status, "paid");
  assert.equal(verifiedData.booking.status, "confirmed");
  assert.equal(JSON.stringify(verified.json).includes("idempotencyKey"), false);
  assert.equal(JSON.stringify(verified.json).includes("providerEventId"), false);

  // Payment read / list owner scoping.
  const ownerPayment = await api(`/payments/${secondPaymentId}`, { token: passengerToken });
  assert.equal(ownerPayment.status, 200);
  const ownerPaymentData = dataOf<Rec>(ownerPayment.json);
  assert.equal(ownerPaymentData._id, secondPaymentId);
  assert.equal("idempotencyKey" in ownerPaymentData, false);
  assert.equal("providerEventId" in ownerPaymentData, false);
  assert.equal((ownerPaymentData.booking as Rec).status, "confirmed");

  const otherPaymentRead = await api(`/payments/${secondPaymentId}`, { token: otherToken });
  assert.equal(otherPaymentRead.status, 403);
  const adminPaymentRead = await api(`/payments/${secondPaymentId}`, { token: adminToken });
  assert.equal(adminPaymentRead.status, 403);

  const otherPayments = await api("/payments/me", { token: otherToken });
  assert.equal(otherPayments.status, 200);
  assert.deepEqual(dataOf<Rec[]>(otherPayments.json), []);

  const myPayments = await api("/payments/me?status=paid", { token: passengerToken });
  assert.equal(myPayments.status, 200);
  const myPaymentRows = dataOf<Rec[]>(myPayments.json);
  assert.equal(myPaymentRows.length, 1);
  assert.equal(myPaymentRows[0]._id, secondPaymentId);
  assert.equal("providerEventId" in myPaymentRows[0], false);
  assert.equal("idempotencyKey" in myPaymentRows[0], false);

  // Ticket list/detail behavior and ownership.
  const ticketsMe = await api("/tickets/me", { token: passengerToken });
  assert.equal(ticketsMe.status, 200);
  const ticketRows = dataOf<Rec[]>(ticketsMe.json);
  assert.equal(ticketRows.length, 1);
  const ticket = ticketRows[0];
  assert.equal(ticket.ticketRef, ticketRow.ticketRef);
  assert.ok(typeof ticket.qrPayload === "string" && ticket.qrPayload.startsWith("RLT1:"));
  assert.equal("qrTokenHash" in ticket, false);
  assert.equal(JSON.stringify(ticketsMe.json).includes("qrTokenHash"), false);
  assert.equal((ticket.booking as Rec).status, "confirmed");
  assert.equal((ticket.seats as Rec[]).length, 1);
  assert.equal((ticket.passengers as Rec[]).length, 1);
  assert.equal(((ticket.passengers as Rec[])[0] as Rec).fullName, "Amina Rahman");

  const ticketId = String(ticket._id);
  const ownerTicket = await api(`/tickets/${ticketId}`, { token: passengerToken });
  assert.equal(ownerTicket.status, 200);
  assert.equal(dataOf<Rec>(ownerTicket.json).qrPayload, ticket.qrPayload);
  const otherTicket = await api(`/tickets/${ticketId}`, { token: otherToken });
  assert.equal(otherTicket.status, 403);
  const adminTicketRead = await api(`/tickets/${ticketId}`, { token: adminToken });
  assert.equal(adminTicketRead.status, 403);
  const meOtherTickets = await api("/tickets/me", { token: otherToken });
  assert.equal(meOtherTickets.status, 200);
  assert.deepEqual(dataOf<Rec[]>(meOtherTickets.json), []);
  const invalidTicketId = await api("/tickets/not-an-id", { token: passengerToken });
  assert.equal(invalidTicketId.status, 400);

  // Admin QR verification accepts valid QR/reference and rejects tampered/unknown ones.
  const qrVerify = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { qrPayload: ticket.qrPayload },
  });
  assert.equal(qrVerify.status, 200);
  const qrVerifyData = dataOf<Rec>(qrVerify.json);
  assert.equal(qrVerifyData.valid, true);
  assert.equal(qrVerifyData.code, "VALID");
  assert.equal(qrVerifyData.verificationMethod, "qr");
  assert.equal(JSON.stringify(qrVerify.json).includes("qrTokenHash"), false);

  const refVerify = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { ticketRef: ticket.ticketRef },
  });
  assert.equal(refVerify.status, 200);
  assert.equal(dataOf<Rec>(refVerify.json).valid, true);
  assert.equal(dataOf<Rec>(refVerify.json).verificationMethod, "reference");

  const badFormat = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { qrPayload: "not-a-valid-qr" },
  });
  assert.equal(badFormat.status, 200);
  assert.equal(dataOf<Rec>(badFormat.json).valid, false);
  assert.equal(dataOf<Rec>(badFormat.json).code, "INVALID_QR_FORMAT");

  const tamperedQr = `${String(ticket.qrPayload).slice(0, -1)}${
    String(ticket.qrPayload).endsWith("0") ? "1" : "0"
  }`;
  const tampered = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { qrPayload: tamperedQr },
  });
  assert.equal(tampered.status, 200);
  assert.equal(dataOf<Rec>(tampered.json).valid, false);
  assert.equal(dataOf<Rec>(tampered.json).code, "INVALID_SIGNATURE");

  const unknownRef = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { ticketRef: "TKT-20261218-DEADBEEF" },
  });
  assert.equal(unknownRef.status, 200);
  assert.equal(dataOf<Rec>(unknownRef.json).valid, false);
  assert.equal(dataOf<Rec>(unknownRef.json).code, "TICKET_NOT_FOUND");

  const passengerVerify = await api("/tickets/verify", {
    method: "POST",
    token: passengerToken,
    body: { ticketRef: ticket.ticketRef },
  });
  assert.equal(passengerVerify.status, 403);

  const invalidVerifyBody = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { ticketRef: "bad-ref" },
  });
  assert.equal(invalidVerifyBody.status, 400);

  // Booking history, overview, detail ownership and admin enrichment.
  const confirmedList = await api("/bookings/me?status=confirmed", {
    token: passengerToken,
  });
  assert.equal(confirmedList.status, 200);
  const confirmedRows = dataOf<Rec[]>(confirmedList.json);
  assert.equal(confirmedRows.length, 1);
  assert.equal(String(confirmedRows[0]._id), bookingId);
  assert.equal((confirmedRows[0].seats as Rec[]).length, 1);

  const overview = await api("/bookings/me/overview", { token: passengerToken });
  assert.equal(overview.status, 200);
  const overviewData = dataOf<{ stats: Rec; upcomingJourneys: Rec[]; recentBookings: Rec[] }>(
    overview.json,
  );
  assert.equal(overviewData.stats.totalBookings, 2);
  assert.equal(overviewData.stats.confirmed, 1);
  assert.equal(overviewData.stats.pendingPayment, 1);
  assert.equal(overviewData.stats.confirmedFareMinor, 180);
  assert.equal(overviewData.recentBookings.length, 2);
  assert.equal(overviewData.upcomingJourneys.length, 2);

  const detail = await api(`/bookings/${bookingId}`, { token: passengerToken });
  assert.equal(detail.status, 200);
  const detailData = dataOf<Rec>(detail.json);
  assert.equal((detailData.booking as Rec).status, "confirmed");
  assert.equal((detailData.booking as Rec).refundStatus, "not_requested");
  assert.equal((detailData.ticket as Rec).ticketRef, ticketRow.ticketRef);
  assert.equal((detailData.allocations as Rec[])[0].status, "confirmed");
  assert.equal((detailData.seats as Rec[])[0]._id, seat1);
  assert.equal((detailData.passengers as Rec[])[0].fullName, "Amina Rahman");
  assert.equal(detailData.refund, null);
  assert.equal(JSON.stringify(detail.json).includes("qrTokenHash"), false);

  const otherDetail = await api(`/bookings/${bookingId}`, { token: otherToken });
  assert.equal(otherDetail.status, 403);
  const adminDetail = await api(`/bookings/${bookingId}`, { token: adminToken });
  assert.equal(adminDetail.status, 200);
  const adminBookingDetail = await api(`/admin/bookings/${bookingId}`, {
    token: adminToken,
  });
  assert.equal(adminBookingDetail.status, 200);
  const adminDetailData = dataOf<Rec>(adminBookingDetail.json);
  assert.equal((adminDetailData.customer as Rec).email, "pay1@example.com");

  const adminList = await api(`/admin/bookings?q=${encodeURIComponent("pay1")}`, {
    token: adminToken,
  });
  assert.equal(adminList.status, 200);
  const adminRows = dataOf<Rec[]>(adminList.json);
  assert.equal(adminRows.length, 2);
  assert.ok(adminRows.every((b) => (b.customer as Rec).email === "pay1@example.com"));
  assert.ok(adminRows.every((b) => b.journey));

  const adminPayments = await api(`/admin/payments?userId=${userId}&status=paid`, {
    token: adminToken,
  });
  assert.equal(adminPayments.status, 200);
  const adminPaymentRows = dataOf<Rec[]>(adminPayments.json);
  assert.equal(adminPaymentRows.length, 1);
  assert.equal((adminPaymentRows[0].customer as Rec).email, "pay1@example.com");
  assert.equal("providerEventId" in adminPaymentRows[0], false);
  assert.equal("idempotencyKey" in adminPaymentRows[0], false);

  // Third pending booking for cancellation flow.
  const thirdBookingRes = await createBooking(
    passengerToken,
    bookingBody(catalog, [seat3], catalog.stations.a, catalog.stations.c),
    "pay-book-3",
  );
  assert.equal(thirdBookingRes.status, 201);
});

test("cancellation, refund tracking transitions, ticket invalidation and pending-hold cancel", async () => {
  const catalog = await createCatalog();
  const { token: passengerToken } = await registerPassenger("cancel1@example.com");
  const { token: otherToken } = await registerPassenger("cancel2@example.com");
  const adminToken = ids.tokens.admin;
  const seat1 = seatIdFor(catalog, "S1", "1");
  const seat2 = seatIdFor(catalog, "S1", "2");
  const seat3 = seatIdFor(catalog, "C1", "1");

  // Confirmed + paid booking with ticket.
  const b1 = await createBooking(
    passengerToken,
    bookingBody(catalog, [seat1], catalog.stations.a, catalog.stations.c),
    "cancel-book-1",
  );
  assert.equal(b1.status, 201);
  const bookingId = String(b1.booking._id);
  const pay1 = await api("/payments/initiate", {
    method: "POST",
    token: passengerToken,
    headers: { "Idempotency-Key": "cancel-pay-1" },
    body: { bookingId },
  });
  const paymentId = String(dataOf<{ payment: Rec }>(pay1.json).payment._id);
  const sim = await api(`/payments/${paymentId}/simulate`, {
    method: "POST",
    token: passengerToken,
    body: { outcome: "success" },
  });
  assert.equal(sim.status, 200);
  const ticketsBefore = await api("/tickets/me", { token: passengerToken });
  const ticket = dataOf<Rec[]>(ticketsBefore.json)[0];
  assert.ok(ticket);

  // Ownership / method restrictions on cancel.
  const otherCancel = await api(`/bookings/${bookingId}/cancel`, {
    method: "POST",
    token: otherToken,
    body: {},
  });
  assert.equal(otherCancel.status, 403);
  const adminOnPassengerCancel = await api(`/bookings/${bookingId}/cancel`, {
    method: "POST",
    token: adminToken,
    body: {},
  });
  assert.equal(adminOnPassengerCancel.status, 403);

  const wrongBody = await api(`/bookings/${bookingId}/cancel`, {
    method: "POST",
    token: passengerToken,
    body: { reason: "x" },
  });
  assert.equal(wrongBody.status, 400);

  const cancel = await api(`/bookings/${bookingId}/cancel`, {
    method: "POST",
    token: passengerToken,
    body: { reason: "Plans changed" },
  });
  assert.equal(cancel.status, 200);
  const cancelled = dataOf<{ booking: Rec }>(cancel.json).booking;
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.refundStatus, "requested");
  assert.equal((cancelled.cancellation as Rec).eligible, true);
  assert.equal((cancelled.cancellation as Rec).code, "ELIGIBLE");
  const refund = cancelled.refund as Rec;
  assert.equal(refund.status, "requested");
  assert.equal(refund.amount, 180);
  assert.equal(refund.currency, "BDT");
  assert.equal(refund.paymentId, paymentId);
  const refundId = String(refund._id);

  const dbBooking = store.bookings.find((b) => String(b._id) === bookingId)!;
  assert.equal(dbBooking.status, "cancelled");
  assert.equal(dbBooking.refundStatus, "requested");
  assert.equal(dbBooking.cancelReason, "Plans changed");
  assert.ok(dbBooking.cancelledAt);
  assert.ok(
    store.allocations
      .filter((a) => String(a.bookingId) === bookingId)
      .every((a) => a.status === "released" && a.releasedAt),
  );
  assert.equal(store.tickets.filter((t) => String(t.bookingId) === bookingId)[0].status, "cancelled");
  assert.equal(store.refunds.length, 1);

  const cancelAgain = await api(`/bookings/${bookingId}/cancel`, {
    method: "POST",
    token: passengerToken,
    body: {},
  });
  assert.equal(cancelAgain.status, 422);
  assert.equal(errorCode(cancelAgain.json), "BUSINESS_RULE_VIOLATION");
  assert.equal(store.refunds.length, 1);

  // Ticket is no longer active and admin verify rejects it.
  const ticketAfter = await api(`/tickets/${String(ticket._id)}`, { token: passengerToken });
  assert.equal(ticketAfter.status, 200);
  assert.equal(dataOf<Rec>(ticketAfter.json).status, "cancelled");
  assert.equal(dataOf<Rec>(ticketAfter.json).qrPayload, null);
  const myTicketsAfter = await api("/tickets/me", { token: passengerToken });
  assert.equal(myTicketsAfter.status, 200);
  assert.deepEqual(dataOf<Rec[]>(myTicketsAfter.json), []);
  const verifyCancelled = await api("/tickets/verify", {
    method: "POST",
    token: adminToken,
    body: { qrPayload: ticket.qrPayload },
  });
  assert.equal(verifyCancelled.status, 200);
  assert.equal(dataOf<Rec>(verifyCancelled.json).valid, false);
  assert.equal(dataOf<Rec>(verifyCancelled.json).code, "TICKET_NOT_ACTIVE");

  // Admin refund tracking: RBAC, idempotency key, transitions, consistency.
  const unauthRefund = await api("/admin/refunds");
  assert.equal(unauthRefund.status, 401);
  const passengerRefund = await api("/admin/refunds", { token: passengerToken });
  assert.equal(passengerRefund.status, 403);

  const refundList = await api("/admin/refunds?status=requested", { token: adminToken });
  assert.equal(refundList.status, 200);
  const refundRows = dataOf<Rec[]>(refundList.json);
  assert.equal(refundRows.length, 1);
  assert.equal(String(refundRows[0]._id), refundId);
  assert.equal((refundRows[0].booking as Rec).bookingRef, b1.booking.bookingRef);
  assert.equal((refundRows[0].booking as Rec).status, "cancelled");
  assert.equal((refundRows[0].payment as Rec).id, paymentId);
  assert.equal((refundRows[0].payment as Rec).status, "paid");

  const refundDetail = await api(`/admin/refunds/${refundId}`, { token: adminToken });
  assert.equal(refundDetail.status, 200);
  assert.equal(dataOf<Rec>(refundDetail.json).status, "requested");
  const invalidRefundId = await api("/admin/refunds/not-an-id", { token: adminToken });
  assert.equal(invalidRefundId.status, 400);
  const missingRefund = await api("/admin/refunds/507f1f77bcf86cd799439011", {
    token: adminToken,
  });
  assert.equal(missingRefund.status, 404);

  const noKeyPatch = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "processing" },
  });
  assert.equal(noKeyPatch.status, 400);
  assert.equal(errorCode(noKeyPatch.json), "VALIDATION_ERROR");

  const badTransition = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: adminToken,
    headers: { "Idempotency-Key": "refund-bad-1" },
    body: { status: "requested" },
  });
  assert.equal(badTransition.status, 200);
  assert.equal(dataOf<{ idempotent: boolean }>(badTransition.json).idempotent, true);
  assert.equal(
    store.auditLogs.filter((a) => a.action === "REFUND_STATUS_UPDATED").length,
    0,
  );

  const processRes = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: adminToken,
    headers: { "Idempotency-Key": "refund-process-1" },
    body: { status: "processing", note: "Sent to gateway" },
  });
  assert.equal(processRes.status, 200);
  const processed = dataOf<{
    refund: Rec;
    idempotent: boolean;
    bookingRefundStatus: string;
    paymentStatus: string | null;
  }>(processRes.json);
  assert.equal(processed.idempotent, false);
  assert.equal(processed.refund.status, "processing");
  assert.equal(processed.refund.note, "Sent to gateway");
  assert.equal(processed.bookingRefundStatus, "processing");
  assert.equal(processed.paymentStatus, null);
  assert.equal(store.bookings.find((b) => String(b._id) === bookingId)?.refundStatus, "processing");
  assert.equal(store.payments.find((p) => String(p._id) === paymentId)?.status, "paid");

  const idempotentProcess = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: adminToken,
    headers: { "Idempotency-Key": "refund-process-2" },
    body: { status: "processing" },
  });
  assert.equal(idempotentProcess.status, 200);
  assert.equal(dataOf<{ idempotent: boolean }>(idempotentProcess.json).idempotent, true);
  assert.equal(
    store.auditLogs.filter((a) => a.action === "REFUND_STATUS_UPDATED").length,
    1,
  );

  const refunded = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: adminToken,
    headers: { "Idempotency-Key": "refund-complete-1" },
    body: { status: "refunded", providerRefundId: "GW-REF-001" },
  });
  assert.equal(refunded.status, 200);
  const refundedData = dataOf<{
    refund: Rec;
    idempotent: boolean;
    bookingRefundStatus: string;
    paymentStatus: string;
  }>(refunded.json);
  assert.equal(refundedData.idempotent, false);
  assert.equal(refundedData.refund.status, "refunded");
  assert.equal(refundedData.refund.providerRefundId, "GW-REF-001");
  assert.equal(refundedData.bookingRefundStatus, "refunded");
  assert.equal(refundedData.paymentStatus, "refunded");
  assert.equal(store.bookings.find((b) => String(b._id) === bookingId)?.refundStatus, "refunded");
  assert.equal(store.payments.find((p) => String(p._id) === paymentId)?.status, "refunded");
  assert.equal(
    store.auditLogs.filter((a) => a.action === "REFUND_STATUS_UPDATED").length,
    2,
  );

  const replayRefunded = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: adminToken,
    headers: { "Idempotency-Key": "refund-complete-2" },
    body: { status: "refunded" },
  });
  assert.equal(replayRefunded.status, 200);
  assert.equal(dataOf<{ idempotent: boolean }>(replayRefunded.json).idempotent, true);

  const backwards = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: adminToken,
    headers: { "Idempotency-Key": "refund-back-1" },
    body: { status: "processing" },
  });
  assert.equal(backwards.status, 422);
  assert.equal(errorCode(backwards.json), "BUSINESS_RULE_VIOLATION");

  // Pending unpaid booking cancel: not eligible for refund, releases hold and
  // cancels any initiated payment attempt.
  const pending = await createBooking(
    passengerToken,
    bookingBody(catalog, [seat2], catalog.stations.a, catalog.stations.c),
    "cancel-book-pending",
  );
  assert.equal(pending.status, 201);
  const pendingId = String(pending.booking._id);
  const initiated = await api("/payments/initiate", {
    method: "POST",
    token: passengerToken,
    headers: { "Idempotency-Key": "cancel-pending-pay" },
    body: { bookingId: pendingId },
  });
  assert.equal(initiated.status, 201);
  const pendingPaymentId = String(dataOf<{ payment: Rec }>(initiated.json).payment._id);

  const pendingCancel = await api(`/bookings/${pendingId}/cancel`, {
    method: "POST",
    token: passengerToken,
    body: {},
  });
  assert.equal(pendingCancel.status, 200);
  const pendingCancelled = dataOf<{ booking: Rec }>(pendingCancel.json).booking;
  assert.equal(pendingCancelled.status, "cancelled");
  assert.equal(pendingCancelled.refundStatus, "not_eligible");
  assert.equal(pendingCancelled.refund, null);
  assert.equal(store.refunds.length, 1);
  assert.equal(store.payments.find((p) => String(p._id) === pendingPaymentId)?.status, "cancelled");
  assert.equal(
    store.allocations
      .filter((a) => String(a.bookingId) === pendingId)
      .every((a) => a.status === "released"),
    true,
  );

  // Booking history filter for cancelled bookings.
  const cancelledList = await api("/bookings/me?status=cancelled", {
    token: passengerToken,
  });
  assert.equal(cancelledList.status, 200);
  assert.equal(dataOf<Rec[]>(cancelledList.json).length, 2);

  // Unused seat remains bookable and no hidden store leakage.
  assert.equal(store.tickets.length, 1);
  const seat3Available = await api(
    `/occurrences/${catalog.occurrenceId}/availability?fromStationId=${catalog.stations.a}&toStationId=${catalog.stations.c}`,
  );
  assert.equal(seat3Available.status, 200);
  assert.ok(((dataOf<Rec>(seat3Available.json).summary as Rec).availableSeats as number) >= 4);
  void seat3;
});

// Explicitly assert helper STORE_KEYS type surface is unchanged for other suites.
void STORE_KEYS;
