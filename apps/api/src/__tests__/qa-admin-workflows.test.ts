import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { writeAuditLog } from "../modules/audit/audit.service";
import {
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
// QA integration suite: admin catalog/schedule management, super-admin account
// and role lifecycle, last-active-super_admin protection, approved settings,
// audit log filtering/redaction, passenger support, operational cancellation,
// refunds, and dashboard summary.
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

function weekdayOf(journeyDate: string) {
  return new Date(`${journeyDate}T00:00:00Z`).getUTCDay();
}

function cookieValue(result: ApiResult, name = "rt_session"): string {
  const raw = result.headers.get("set-cookie") ?? "";
  const match = raw.match(new RegExp(`${name}=([^;]+)`));
  assert.ok(match, `expected ${name} cookie, got: ${raw}`);
  return match[1];
}

async function registerPassenger(email: string, password = "Passenger123!") {
  const res = await api("/auth/register", {
    method: "POST",
    body: {
      name: "QA Passenger",
      email,
      phone: "01711111111",
      password,
    },
  });
  assert.equal(res.status, 201);
  const data = dataOf<{ user: Rec }>(res.json);
  return { userId: String(data.user.id), token: cookieValue(res), res };
}

async function createStation(token: string, code: string, name: string) {
  const res = await api("/admin/stations", {
    method: "POST",
    token,
    body: { code, name, city: "QA City" },
  });
  assert.equal(res.status, 201);
  return dataOf<Rec>(res.json);
}

async function createBasicCatalog() {
  const adminToken = ids.tokens.admin;
  const journeyDate = futureJourneyDate();
  const weekday = weekdayOf(journeyDate);
  const stationDefs = [
    ["QAA", "QA Origin"],
    ["QAB", "QA Mid"],
    ["QAC", "QA Destination"],
  ] as const;
  const stations: string[] = [];
  for (const [code, name] of stationDefs) {
    stations.push(String((await createStation(adminToken, code, name))._id));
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
      code: "qa-admin-route",
      name: "QA Admin Route",
      stops: [
        { stationId: stations[0], stopOrder: 1, departureOffsetMinutes: 0 },
        { stationId: stations[1], stopOrder: 2, arrivalOffsetMinutes: 90, departureOffsetMinutes: 100 },
        { stationId: stations[2], stopOrder: 3, arrivalOffsetMinutes: 240 },
      ],
    },
  });
  assert.equal(routeRes.status, 201);
  const routeId = String(dataOf<Rec>(routeRes.json)._id);
  return { journeyDate, weekday, stations, trainId, routeId };
}

async function createSchedule(
  input: {
    trainId: string;
    routeId: string;
    scheduleCode: string;
    departureTime: string;
    arrivalTime: string;
    operatingDays: number[];
    status?: "active" | "inactive";
    coachTemplate?: Array<{ coachCode: string; classCode: string; seatCount: number }>;
  },
  token = ids.tokens.admin,
) {
  return api("/admin/schedules", {
    method: "POST",
    token,
    body: {
      ...input,
      coachTemplate: input.coachTemplate ?? [
        { coachCode: "S1", classCode: "SNIGDHA", seatCount: 2 },
        { coachCode: "C1", classCode: "S_CHAIR", seatCount: 1 },
      ],
    },
  });
}

test("admin station/train/route management validates, normalizes, escapes search and protects referenced data", async () => {
  const adminToken = ids.tokens.admin;
  const passengerToken = ids.tokens.owner;

  // RBAC on admin catalog writes.
  const passengerCreate = await api("/admin/stations", {
    method: "POST",
    token: passengerToken,
    body: { code: "NOPE", name: "Nope Station" },
  });
  assert.equal(passengerCreate.status, 403);
  assert.equal(errorCode(passengerCreate.json), "FORBIDDEN");

  // Station create normalizes code and applies defaults.
  const stationRes = await api("/admin/stations", {
    method: "POST",
    token: adminToken,
    body: { code: "qaa", name: "QA Station One", city: "Dhaka" },
  });
  assert.equal(stationRes.status, 201);
  const station1 = dataOf<Rec>(stationRes.json);
  assert.equal(station1.code, "QAA");
  assert.equal(station1.isActive, true);
  const station1Id = String(station1._id);

  const duplicateStation = await api("/admin/stations", {
    method: "POST",
    token: adminToken,
    body: { code: "QAA", name: "Duplicate" },
  });
  assert.equal(duplicateStation.status, 409);
  assert.equal(errorCode(duplicateStation.json), "CONFLICT");

  const invalidStation = await api("/admin/stations", {
    method: "POST",
    token: adminToken,
    body: { code: "X", name: "Bad" },
  });
  assert.equal(invalidStation.status, 400);
  assert.equal(errorCode(invalidStation.json), "VALIDATION_ERROR");

  const extraFieldStation = await api("/admin/stations", {
    method: "POST",
    token: adminToken,
    body: { code: "QAX", name: "Extra Field", role: "admin" },
  });
  assert.equal(extraFieldStation.status, 400);

  const publicStation = await api(`/stations/${station1Id}`);
  assert.equal(publicStation.status, 200);
  assert.equal(dataOf<Rec>(publicStation.json).code, "QAA");
  assert.equal((await api("/stations/not-an-id")).status, 400);
  assert.equal(
    (await api("/stations/507f1f77bcf86cd799439011")).status,
    404,
  );

  // Regex-special search terms are escaped (no wildcard takeover / no regex crash).
  const wildcardStations = await api(`/stations?q=${encodeURIComponent(".*")}`);
  assert.equal(wildcardStations.status, 200);
  assert.equal(dataOf<Rec[]>(wildcardStations.json).length, 0);
  const bracketStations = await api(`/stations?q=${encodeURIComponent("[")}`);
  assert.equal(bracketStations.status, 200);
  assert.equal(dataOf<Rec[]>(bracketStations.json).length, 0);
  const matchingStations = await api(`/stations?q=${encodeURIComponent("QAA")}`);
  assert.equal(dataOf<Rec[]>(matchingStations.json).length, 1);
  const inactiveFilter = await api("/stations?isActive=false");
  assert.equal(dataOf<Rec[]>(inactiveFilter.json).length, 0);

  // Station patch.
  const patchStation = await api(`/admin/stations/${station1Id}`, {
    method: "PATCH",
    token: adminToken,
    body: { city: "Chattogram" },
  });
  assert.equal(patchStation.status, 200);
  assert.equal(dataOf<Rec>(patchStation.json).city, "Chattogram");
  const emptyPatch = await api(`/admin/stations/${station1Id}`, {
    method: "PATCH",
    token: adminToken,
    body: {},
  });
  assert.equal(emptyPatch.status, 400);

  // Second station for route creation.
  const station2 = await createStation(adminToken, "qab", "QA Station Two");
  const station2Id = String(station2._id);
  const unusedStation = await createStation(adminToken, "qun", "QA Unused");
  const unusedStationId = String(unusedStation._id);

  // Train management.
  const trainRes = await api("/admin/trains", {
    method: "POST",
    token: adminToken,
    body: { trainNumber: "QA-101", name: "QA Express" },
  });
  assert.equal(trainRes.status, 201);
  const train = dataOf<Rec>(trainRes.json);
  assert.equal(train.isActive, true);
  const trainId = String(train._id);
  const dupTrain = await api("/admin/trains", {
    method: "POST",
    token: adminToken,
    body: { trainNumber: "QA-101", name: "Other" },
  });
  assert.equal(dupTrain.status, 409);
  const patchTrain = await api(`/admin/trains/${trainId}`, {
    method: "PATCH",
    token: adminToken,
    body: { name: "QA Express Updated" },
  });
  assert.equal(patchTrain.status, 200);
  assert.equal(dataOf<Rec>(patchTrain.json).name, "QA Express Updated");
  assert.equal(
    (await api(`/admin/trains/${trainId}`, { token: adminToken })).status,
    200,
  );
  assert.equal((await api("/admin/trains/bad-id", { token: adminToken })).status, 400);
  assert.equal(
    (await api("/admin/trains/507f1f77bcf86cd799439011", { token: adminToken })).status,
    404,
  );
  const wildcardTrains = await api(`/admin/trains?q=${encodeURIComponent(".*")}`, {
    token: adminToken,
  });
  assert.equal(wildcardTrains.status, 200);
  assert.equal(dataOf<Rec[]>(wildcardTrains.json).length, 0);
  assert.equal(
    dataOf<Rec[]>(
      (await api(`/admin/trains?q=${encodeURIComponent("QA-101")}`, { token: adminToken }))
        .json,
    ).length,
    1,
  );

  // Route validation + station existence checks.
  const routeBody = {
    code: "qa-route-1",
    name: "QA Route",
    stops: [
      { stationId: station1Id, stopOrder: 1, departureOffsetMinutes: 0 },
      { stationId: station2Id, stopOrder: 2, arrivalOffsetMinutes: 60 },
    ],
  };
  const badStopsNoDestination = await api("/admin/routes", {
    method: "POST",
    token: adminToken,
    body: {
      code: "bad-route",
      name: "Bad Route",
      stops: [{ stationId: station1Id, stopOrder: 1, departureOffsetMinutes: 0 }],
    },
  });
  assert.equal(badStopsNoDestination.status, 400);
  const badStopsFirstArrival = await api("/admin/routes", {
    method: "POST",
    token: adminToken,
    body: {
      code: "bad-route-2",
      name: "Bad Route 2",
      stops: [
        {
          stationId: station1Id,
          stopOrder: 1,
          arrivalOffsetMinutes: 0,
          departureOffsetMinutes: 0,
        },
        { stationId: station2Id, stopOrder: 2, arrivalOffsetMinutes: 60 },
      ],
    },
  });
  assert.equal(badStopsFirstArrival.status, 400);
  const missingStationRoute = await api("/admin/routes", {
    method: "POST",
    token: adminToken,
    body: {
      code: "bad-route-3",
      name: "Bad Route 3",
      stops: [
        { stationId: "507f1f77bcf86cd799439011", stopOrder: 1, departureOffsetMinutes: 0 },
        { stationId: station2Id, stopOrder: 2, arrivalOffsetMinutes: 60 },
      ],
    },
  });
  assert.equal(missingStationRoute.status, 400);
  assert.equal(errorCode(missingStationRoute.json), "VALIDATION_ERROR");

  const routeRes = await api("/admin/routes", {
    method: "POST",
    token: adminToken,
    body: routeBody,
  });
  assert.equal(routeRes.status, 201);
  const route = dataOf<Rec>(routeRes.json);
  assert.equal(route.code, "QA-ROUTE-1");
  const routeId = String(route._id);
  const dupRoute = await api("/admin/routes", {
    method: "POST",
    token: adminToken,
    body: routeBody,
  });
  assert.equal(dupRoute.status, 409);
  assert.equal(errorCode(dupRoute.json), "CONFLICT");

  const routeGet = await api(`/admin/routes/${routeId}`, { token: adminToken });
  assert.equal(routeGet.status, 200);
  assert.equal(dataOf<Rec>(routeGet.json).code, "QA-ROUTE-1");
  assert.equal((await api("/admin/routes/bad-id", { token: adminToken })).status, 400);
  assert.equal(
    (await api("/admin/routes/507f1f77bcf86cd799439011", { token: adminToken })).status,
    404,
  );
  const wildcardRoutes = await api(`/admin/routes?q=${encodeURIComponent("(")}`, {
    token: adminToken,
  });
  assert.equal(wildcardRoutes.status, 200);
  assert.equal(dataOf<Rec[]>(wildcardRoutes.json).length, 0);
  assert.equal(
    dataOf<Rec[]>(
      (await api(`/admin/routes?q=${encodeURIComponent("QA-ROUTE")}`, { token: adminToken }))
        .json,
    ).length,
    1,
  );
  const routePatch = await api(`/admin/routes/${routeId}`, {
    method: "PATCH",
    token: adminToken,
    body: { name: "QA Route Renamed" },
  });
  assert.equal(routePatch.status, 200);
  assert.equal(dataOf<Rec>(routePatch.json).name, "QA Route Renamed");
  const routePatchEmpty = await api(`/admin/routes/${routeId}`, {
    method: "PATCH",
    token: adminToken,
    body: {},
  });
  assert.equal(routePatchEmpty.status, 400);

  // Referenced station delete deactivates instead of deleting.
  const deleteStation = await api(`/admin/stations/${station1Id}`, {
    method: "DELETE",
    token: adminToken,
  });
  assert.equal(deleteStation.status, 200);
  const deleteStationData = dataOf<Rec>(deleteStation.json);
  assert.equal(deleteStationData.success, true);
  assert.ok(deleteStationData.note);
  assert.equal(store.stations.find((s) => String(s._id) === station1Id)?.isActive, false);
  assert.equal(store.stations.some((s) => String(s._id) === station1Id), true);

  // Unused station is hard deleted.
  const deleteUnused = await api(`/admin/stations/${unusedStationId}`, {
    method: "DELETE",
    token: adminToken,
  });
  assert.equal(deleteUnused.status, 200);
  assert.equal(store.stations.some((s) => String(s._id) === unusedStationId), false);
  assert.equal(
    (await api("/admin/stations/507f1f77bcf86cd799439011", { method: "DELETE", token: adminToken }))
      .status,
    404,
  );

  // Referenced train/route deactivate instead of deleting.
  const journeyDate = futureJourneyDate();
  const scheduleRes = await createSchedule({
    trainId,
    routeId,
    scheduleCode: "QA-SCH-1",
    departureTime: "09:00",
    arrivalTime: "10:00",
    operatingDays: [weekdayOf(journeyDate)],
  });
  assert.equal(scheduleRes.status, 201);
  const deleteTrain = await api(`/admin/trains/${trainId}`, {
    method: "DELETE",
    token: adminToken,
  });
  assert.equal(deleteTrain.status, 200);
  assert.ok((dataOf<Rec>(deleteTrain.json) as Rec).note);
  assert.equal(store.trains.find((t) => String(t._id) === trainId)?.isActive, false);
  assert.equal(store.trains.some((t) => String(t._id) === trainId), true);

  const deleteRoute = await api(`/admin/routes/${routeId}`, {
    method: "DELETE",
    token: adminToken,
  });
  assert.equal(deleteRoute.status, 200);
  assert.ok((dataOf<Rec>(deleteRoute.json) as Rec).note);
  assert.equal(store.routes.find((r) => String(r._id) === routeId)?.isActive, false);
  assert.equal(store.routes.some((r) => String(r._id) === routeId), true);
  assert.equal(
    (await api("/admin/trains/507f1f77bcf86cd799439011", { method: "DELETE", token: adminToken }))
      .status,
    404,
  );
  assert.equal(
    (await api("/admin/routes/507f1f77bcf86cd799439011", { method: "DELETE", token: adminToken }))
      .status,
    404,
  );
});

test("admin schedule/occurrence generation validates conflicts, active refs, operating days, idempotency and query filters", async () => {
  const adminToken = ids.tokens.admin;
  const journeyDate = futureJourneyDate();
  const weekday = weekdayOf(journeyDate);
  const otherDay = (weekday + 1) % 7;

  const station1 = await createStation(adminToken, "QAA", "QA Origin");
  const station2 = await createStation(adminToken, "QAB", "QA Mid");
  const station3 = await createStation(adminToken, "QAC", "QA Destination");
  const stops = [
    { stationId: String(station1._id), stopOrder: 1, departureOffsetMinutes: 0 },
    {
      stationId: String(station2._id),
      stopOrder: 2,
      arrivalOffsetMinutes: 60,
      departureOffsetMinutes: 70,
    },
    { stationId: String(station3._id), stopOrder: 3, arrivalOffsetMinutes: 180 },
  ];

  const trainRes = await api("/admin/trains", {
    method: "POST",
    token: adminToken,
    body: { trainNumber: "QA-201", name: "QA Schedule Train" },
  });
  const trainId = String(dataOf<Rec>(trainRes.json)._id);
  const routeRes = await api("/admin/routes", {
    method: "POST",
    token: adminToken,
    body: { code: "qa-sched-route", name: "QA Sched Route", stops },
  });
  const routeId = String(dataOf<Rec>(routeRes.json)._id);

  // Validation/nonexistent refs.
  const invalidScheduleBody = await api("/admin/schedules", {
    method: "POST",
    token: adminToken,
    body: {
      trainId: "not-an-id",
      routeId,
      scheduleCode: "QA-SCH-1",
      departureTime: "08:00",
      arrivalTime: "12:00",
      operatingDays: [weekday],
    },
  });
  assert.equal(invalidScheduleBody.status, 400);
  const missingTrain = await createSchedule({
    trainId: "507f1f77bcf86cd799439011",
    routeId,
    scheduleCode: "QA-MISSING-TRAIN",
    departureTime: "08:00",
    arrivalTime: "12:00",
    operatingDays: [weekday],
  });
  assert.equal(missingTrain.status, 404);
  const missingRoute = await createSchedule({
    trainId,
    routeId: "507f1f77bcf86cd799439011",
    scheduleCode: "QA-MISSING-ROUTE",
    departureTime: "08:00",
    arrivalTime: "12:00",
    operatingDays: [weekday],
  });
  assert.equal(missingRoute.status, 404);
  const badTimes = await createSchedule({
    trainId,
    routeId,
    scheduleCode: "QA-BAD-TIMES",
    departureTime: "25:00",
    arrivalTime: "12:00",
    operatingDays: [weekday],
  });
  assert.equal(badTimes.status, 400);

  const inactiveTrainRes = await api("/admin/trains", {
    method: "POST",
    token: adminToken,
    body: { trainNumber: "QA-INACTIVE-T", name: "Inactive Train", isActive: false },
  });
  const inactiveTrainId = String(dataOf<Rec>(inactiveTrainRes.json)._id);
  const inactiveTrainSchedule = await createSchedule({
    trainId: inactiveTrainId,
    routeId,
    scheduleCode: "QA-INACTIVE-T-SCH",
    departureTime: "08:00",
    arrivalTime: "12:00",
    operatingDays: [weekday],
  });
  assert.equal(inactiveTrainSchedule.status, 422);
  assert.equal(errorCode(inactiveTrainSchedule.json), "BUSINESS_RULE_VIOLATION");

  const inactiveRouteRes = await api("/admin/routes", {
    method: "POST",
    token: adminToken,
    body: {
      code: "qa-inactive-route",
      name: "Inactive Route",
      stops,
      isActive: false,
    },
  });
  const inactiveRouteId = String(dataOf<Rec>(inactiveRouteRes.json)._id);
  const inactiveRouteSchedule = await createSchedule({
    trainId,
    routeId: inactiveRouteId,
    scheduleCode: "QA-INACTIVE-R-SCH",
    departureTime: "08:00",
    arrivalTime: "12:00",
    operatingDays: [weekday],
  });
  assert.equal(inactiveRouteSchedule.status, 422);

  // Main active schedule.
  const scheduleRes = await createSchedule({
    trainId,
    routeId,
    scheduleCode: "qa-sch-1",
    departureTime: "08:00",
    arrivalTime: "12:00",
    operatingDays: [weekday],
  });
  assert.equal(scheduleRes.status, 201);
  const schedule = dataOf<Rec>(scheduleRes.json);
  assert.equal(schedule.scheduleCode, "QA-SCH-1");
  assert.equal(schedule.status, "active");
  const scheduleId = String(schedule._id);

  // Same train/day/time conflict rejected.
  const conflictRes = await createSchedule({
    trainId,
    routeId,
    scheduleCode: "qa-sch-conflict",
    departureTime: "11:00",
    arrivalTime: "13:00",
    operatingDays: [weekday],
  });
  assert.equal(conflictRes.status, 409);
  assert.equal(errorCode(conflictRes.json), "CONFLICT");

  // Same code on non-overlapping window rejected by unique scheduleCode.
  const duplicateCode = await createSchedule({
    trainId,
    routeId,
    scheduleCode: "qa-sch-1",
    departureTime: "14:00",
    arrivalTime: "15:00",
    operatingDays: [weekday],
  });
  assert.equal(duplicateCode.status, 409);
  assert.equal(errorCode(duplicateCode.json), "CONFLICT");

  // Adjacent non-overlapping window on same day allowed.
  const adjacentRes = await createSchedule({
    trainId,
    routeId,
    scheduleCode: "qa-sch-2",
    departureTime: "12:00",
    arrivalTime: "14:00",
    operatingDays: [weekday],
  });
  assert.equal(adjacentRes.status, 201);
  const adjacentId = String(dataOf<Rec>(adjacentRes.json)._id);

  // Different operating day with overlapping time allowed.
  const otherDayRes = await createSchedule({
    trainId,
    routeId,
    scheduleCode: "qa-sch-3",
    departureTime: "08:00",
    arrivalTime: "12:00",
    operatingDays: [otherDay],
  });
  assert.equal(otherDayRes.status, 201);

  // Inactive schedules do not conflict and cannot generate occurrences.
  const inactiveRes = await createSchedule({
    trainId,
    routeId,
    scheduleCode: "qa-sch-inactive",
    departureTime: "08:00",
    arrivalTime: "12:00",
    operatingDays: [weekday],
    status: "inactive",
  });
  assert.equal(inactiveRes.status, 201);
  const inactiveScheduleId = String(dataOf<Rec>(inactiveRes.json)._id);
  const inactiveOccurrence = await api(`/admin/schedules/${inactiveScheduleId}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate },
  });
  assert.equal(inactiveOccurrence.status, 422);
  assert.equal(errorCode(inactiveOccurrence.json), "BUSINESS_RULE_VIOLATION");

  // Occurrence validation and wrong operating day.
  const invalidDate = await api(`/admin/schedules/${scheduleId}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate: "not-a-date" },
  });
  assert.equal(invalidDate.status, 400);
  const badScheduleId = await api("/admin/schedules/bad-id/occurrences", {
    method: "POST",
    token: adminToken,
    body: { journeyDate },
  });
  assert.equal(badScheduleId.status, 400);
  const missingSchedule = await api("/admin/schedules/507f1f77bcf86cd799439011/occurrences", {
    method: "POST",
    token: adminToken,
    body: { journeyDate },
  });
  assert.equal(missingSchedule.status, 404);
  const wrongDay = await api(`/admin/schedules/${scheduleId}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate: futureJourneyDate(8) },
  });
  // Ensure the different date truly falls on a non-operating weekday; if not,
  // use the day after tomorrow sequence until mismatch (deterministic).
  if (weekdayOf(futureJourneyDate(8)) !== weekday) {
    assert.equal(wrongDay.status, 422);
    assert.equal(errorCode(wrongDay.json), "BUSINESS_RULE_VIOLATION");
  }

  // Occurrence generation + idempotent replay.
  const occRes = await api(`/admin/schedules/${scheduleId}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate },
  });
  assert.equal(occRes.status, 201);
  const occData = dataOf<{ occurrence: Rec; seatsGenerated: number }>(occRes.json);
  assert.equal(occData.seatsGenerated, 3);
  assert.equal(occData.occurrence.status, "scheduled");
  assert.equal(occData.occurrence.journeyDate, journeyDate);
  assert.equal(
    new Date(occData.occurrence.departureAt as string).toISOString(),
    `${journeyDate}T08:00:00.000Z`,
  );
  assert.equal(
    new Date(occData.occurrence.arrivalAt as string).toISOString(),
    `${journeyDate}T12:00:00.000Z`,
  );
  const occurrenceId = String(occData.occurrence._id);

  const replay = await api(`/admin/schedules/${scheduleId}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate },
  });
  assert.equal(replay.status, 200);
  const replayData = dataOf<{
    occurrence: Rec;
    seatsGenerated: number;
    idempotent: boolean;
  }>(replay.json);
  assert.equal(replayData.idempotent, true);
  assert.equal(String(replayData.occurrence._id), occurrenceId);
  assert.equal(replayData.seatsGenerated, 3);
  assert.equal(store.occurrences.length, 1);
  assert.equal(store.seats.length, 3);
  assert.equal(store.coaches.length, 2);

  // Admin list filters + details.
  const scheduleList = await api(`/admin/schedules?trainId=${trainId}&status=active`, {
    token: adminToken,
  });
  assert.equal(scheduleList.status, 200);
  const scheduleRows = dataOf<Rec[]>(scheduleList.json);
  assert.equal(scheduleRows.length, 3);
  assert.ok(scheduleRows.every((row) => row.status === "active"));
  const inactiveList = await api("/admin/schedules?status=inactive", { token: adminToken });
  assert.equal(dataOf<Rec[]>(inactiveList.json).length, 1);

  const scheduleDetail = await api(`/admin/schedules/${scheduleId}`, { token: adminToken });
  assert.equal(scheduleDetail.status, 200);
  assert.equal(dataOf<Rec>(scheduleDetail.json).scheduleCode, "QA-SCH-1");
  assert.equal((await api("/admin/schedules/bad", { token: adminToken })).status, 400);
  assert.equal(
    (await api("/admin/schedules/507f1f77bcf86cd799439011", { token: adminToken })).status,
    404,
  );

  const scheduleOccurrences = await api(`/admin/schedules/${scheduleId}/occurrences`, {
    token: adminToken,
  });
  assert.equal(scheduleOccurrences.status, 200);
  assert.equal(dataOf<Rec[]>(scheduleOccurrences.json).length, 1);
  assert.equal(
    (await api("/admin/schedules/bad/occurrences", { token: adminToken })).status,
    400,
  );

  // Schedule patch validation/conflict/code uniqueness.
  const patchConflict = await api(`/admin/schedules/${adjacentId}`, {
    method: "PATCH",
    token: adminToken,
    body: { departureTime: "10:00", arrivalTime: "11:00" },
  });
  assert.equal(patchConflict.status, 409);
  assert.equal(errorCode(patchConflict.json), "CONFLICT");
  const patchDupCode = await api(`/admin/schedules/${adjacentId}`, {
    method: "PATCH",
    token: adminToken,
    body: { scheduleCode: "QA-SCH-1" },
  });
  assert.equal(patchDupCode.status, 409);
  const patchEmpty = await api(`/admin/schedules/${scheduleId}`, {
    method: "PATCH",
    token: adminToken,
    body: {},
  });
  assert.equal(patchEmpty.status, 400);
  const patchInactive = await api(`/admin/schedules/${adjacentId}`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "inactive" },
  });
  assert.equal(patchInactive.status, 200);
  assert.equal(dataOf<Rec>(patchInactive.json).status, "inactive");
  // Inactive schedule allows a previously conflicting time edit.
  const patchNowAllowed = await api(`/admin/schedules/${adjacentId}`, {
    method: "PATCH",
    token: adminToken,
    body: { departureTime: "09:30", arrivalTime: "10:30" },
  });
  assert.equal(patchNowAllowed.status, 200);

  // Admin occurrence endpoints.
  const occDetail = await api(`/admin/occurrences/${occurrenceId}`, { token: adminToken });
  assert.equal(occDetail.status, 200);
  assert.equal(String(dataOf<Rec>(occDetail.json)._id), occurrenceId);
  assert.equal((await api("/admin/occurrences/bad", { token: adminToken })).status, 400);
  assert.equal(
    (await api("/admin/occurrences/507f1f77bcf86cd799439011", { token: adminToken })).status,
    404,
  );

  const coachesRes = await api(`/admin/occurrences/${occurrenceId}/coaches`, {
    token: adminToken,
  });
  assert.equal(coachesRes.status, 200);
  const coaches = dataOf<Rec[]>(coachesRes.json);
  assert.equal(coaches.length, 2);
  assert.deepEqual(
    coaches.map((c) => c.coachCode),
    ["C1", "S1"],
  );
  assert.equal((await api("/admin/occurrences/bad/coaches", { token: adminToken })).status, 400);

  const seatsRes = await api(
    `/admin/occurrences/${occurrenceId}/seats?coachCode=S1&classCode=SNIGDHA&limit=1`,
    { token: adminToken },
  );
  assert.equal(seatsRes.status, 200);
  const seatsData = dataOf<Rec[]>(seatsRes.json);
  assert.equal(seatsData.length, 1);
  assert.equal(seatsData[0].coachCode, "S1");
  assert.equal(seatsData[0].classCode, "SNIGDHA");
  const seatsMeta = seatsRes.json.meta as Rec;
  assert.equal(seatsMeta.total, 2);
  assert.equal(seatsMeta.limit, 1);
  assert.equal(
    (await api("/admin/occurrences/bad/seats", { token: adminToken })).status,
    400,
  );

  // Search integrates second train/schedule and supports sorting.
  const train2Res = await api("/admin/trains", {
    method: "POST",
    token: adminToken,
    body: { trainNumber: "QA-202", name: "QA Late Train" },
  });
  const train2Id = String(dataOf<Rec>(train2Res.json)._id);
  const schedule2Res = await createSchedule({
    trainId: train2Id,
    routeId,
    scheduleCode: "qa-sch-late",
    departureTime: "10:00",
    arrivalTime: "14:00",
    operatingDays: [weekday],
  });
  assert.equal(schedule2Res.status, 201);
  const schedule2Id = String(dataOf<Rec>(schedule2Res.json)._id);
  const occ2Res = await api(`/admin/schedules/${schedule2Id}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate },
  });
  assert.equal(occ2Res.status, 201);

  const fromId = String(station1._id);
  const toId = String(station3._id);
  const searchAsc = await api(
    `/search/trains?fromStationId=${fromId}&toStationId=${toId}&journeyDate=${journeyDate}&sort=departure&order=asc`,
  );
  assert.equal(searchAsc.status, 200);
  const ascRows = dataOf<Rec[]>(searchAsc.json);
  assert.equal(ascRows.length, 2);
  assert.deepEqual(
    ascRows.map((r) => (r.train as Rec).trainNumber),
    ["QA-201", "QA-202"],
  );
  const searchDesc = await api(
    `/search/trains?fromStationId=${fromId}&toStationId=${toId}&journeyDate=${journeyDate}&sort=departure&order=desc&limit=1`,
  );
  const descRows = dataOf<Rec[]>(searchDesc.json);
  assert.equal(descRows.length, 1);
  assert.equal((descRows[0].train as Rec).trainNumber, "QA-202");
  assert.equal((searchDesc.json.meta as Rec).total, 2);
  const searchDuration = await api(
    `/search/trains?fromStationId=${fromId}&toStationId=${toId}&journeyDate=${journeyDate}&sort=duration&order=asc`,
  );
  assert.equal((dataOf<Rec[]>(searchDuration.json)[0].durationMinutes as number), 180);

  // Public details remain safe / validate ids.
  const publicTrain = await api(`/search/trains/${trainId}`);
  assert.equal(publicTrain.status, 200);
  const publicTrainData = dataOf<Rec>(publicTrain.json);
  assert.equal(publicTrainData.trainNumber, "QA-201");
  assert.equal("createdAt" in publicTrainData, false);
  assert.equal((await api("/search/trains/bad")).status, 400);
  assert.equal((await api("/search/trains/507f1f77bcf86cd799439011")).status, 404);
  const publicSchedule = await api(`/search/schedules/${scheduleId}`);
  assert.equal(publicSchedule.status, 200);
  assert.equal(dataOf<Rec>(publicSchedule.json).scheduleCode, "QA-SCH-1");
  assert.equal((await api("/search/schedules/bad")).status, 400);
  assert.equal((await api("/search/schedules/507f1f77bcf86cd799439011")).status, 404);
});

test("super-admin account lifecycle, role changes, last-active protection, settings and audit logs", async () => {
  const adminToken = ids.tokens.admin;
  const superToken = ids.tokens.superAdmin;
  const superId = ids.superAdminId;

  // ------------------------------------------------ create admin account
  const adminCreateAttempt = await api("/admin/users/admins", {
    method: "POST",
    token: adminToken,
    body: {
      name: "Should Fail",
      email: "fail-admin@example.com",
      password: "AdminPass123!",
    },
  });
  assert.equal(adminCreateAttempt.status, 403);
  assert.equal(errorCode(adminCreateAttempt.json), "FORBIDDEN");

  const badAdminCreate = await api("/admin/users/admins", {
    method: "POST",
    token: superToken,
    body: { name: "Bad", email: "bad@example.com", password: "short" },
  });
  assert.equal(badAdminCreate.status, 400);
  const extraAdminCreate = await api("/admin/users/admins", {
    method: "POST",
    token: superToken,
    body: {
      name: "Extra Field",
      email: "extra@example.com",
      password: "AdminPass123!",
      role: "super_admin",
    },
  });
  assert.equal(extraAdminCreate.status, 400);
  const duplicateAdmin = await api("/admin/users/admins", {
    method: "POST",
    token: superToken,
    body: {
      name: "Duplicate Admin",
      email: "admin@example.com",
      password: "AdminPass123!",
    },
  });
  assert.equal(duplicateAdmin.status, 409);
  assert.equal(errorCode(duplicateAdmin.json), "CONFLICT");

  const createAdminRes = await api("/admin/users/admins", {
    method: "POST",
    token: superToken,
    body: {
      name: "New Admin",
      email: "NewAdmin@Example.com",
      phone: "01755555555",
      password: "AdminPass123!",
    },
  });
  assert.equal(createAdminRes.status, 201);
  const newAdmin = dataOf<{ user: Rec }>(createAdminRes.json).user;
  assert.equal(newAdmin.role, "admin");
  assert.equal(newAdmin.status, "active");
  assert.equal(newAdmin.email, "newadmin@example.com");
  assert.equal("passwordHash" in newAdmin, false);
  assert.equal(JSON.stringify(createAdminRes.json).includes("passwordHash"), false);
  const newAdminId = String(newAdmin.id);

  // New admin can log in and use admin permissions.
  const adminLogin = await api("/auth/login", {
    method: "POST",
    body: { email: "newadmin@example.com", password: "AdminPass123!" },
  });
  assert.equal(adminLogin.status, 200);
  const newAdminToken = cookieValue(adminLogin);
  const newAdminMe = await api("/auth/me", { token: newAdminToken });
  assert.equal(newAdminMe.status, 200);
  assert.equal(dataOf<{ user: Rec }>(newAdminMe.json).user.role, "admin");

  // ------------------------------------------------ listing / viewing users
  const adminUserList = await api("/admin/users", { token: adminToken });
  assert.equal(adminUserList.status, 200);
  const adminVisibleUsers = dataOf<Rec[]>(adminUserList.json);
  assert.ok(adminVisibleUsers.length >= 2);
  assert.ok(adminVisibleUsers.every((u) => u.role === "passenger"));
  const adminRoleFilter = await api("/admin/users?role=admin", { token: adminToken });
  assert.equal(adminRoleFilter.status, 403);
  assert.equal(errorCode(adminRoleFilter.json), "FORBIDDEN");

  const superUserList = await api("/admin/users?role=admin", { token: superToken });
  assert.equal(superUserList.status, 200);
  const adminRoleRows = dataOf<Rec[]>(superUserList.json);
  assert.ok(adminRoleRows.some((u) => u.id === newAdminId));
  assert.ok(adminRoleRows.every((u) => u.role === "admin"));

  const userWildcardSearch = await api(`/admin/users?q=${encodeURIComponent(".*")}`, {
    token: superToken,
  });
  assert.equal(userWildcardSearch.status, 200);
  assert.equal(dataOf<Rec[]>(userWildcardSearch.json).length, 0);
  const bracketUserSearch = await api(`/admin/users?q=${encodeURIComponent("[")}`, {
    token: superToken,
  });
  assert.equal(bracketUserSearch.status, 200);
  assert.equal(dataOf<Rec[]>(bracketUserSearch.json).length, 0);
  const userEmailSearch = await api("/admin/users?q=newadmin", { token: superToken });
  assert.equal(dataOf<Rec[]>(userEmailSearch.json).length, 1);

  assert.equal((await api("/admin/users/bad-id", { token: superToken })).status, 400);
  assert.equal(
    (await api("/admin/users/507f1f77bcf86cd799439011", { token: superToken })).status,
    404,
  );
  const adminViewSuper = await api(`/admin/users/${superId}`, { token: adminToken });
  assert.equal(adminViewSuper.status, 403);
  const superViewAdmin = await api(`/admin/users/${newAdminId}`, { token: superToken });
  assert.equal(superViewAdmin.status, 200);
  assert.equal(dataOf<{ user: Rec }>(superViewAdmin.json).user.role, "admin");

  // Admin can update a passenger but not another admin.
  const passengerUpdateByAdmin = await api(`/admin/users/${ids.otherId}`, {
    method: "PATCH",
    token: adminToken,
    body: { phone: "01799999999" },
  });
  assert.equal(passengerUpdateByAdmin.status, 200);
  assert.equal(
    dataOf<{ user: Rec }>(passengerUpdateByAdmin.json).user.phone,
    "01799999999",
  );
  const adminUpdateAdmin = await api(`/admin/users/${newAdminId}`, {
    method: "PATCH",
    token: adminToken,
    body: { name: "Hacked" },
  });
  assert.equal(adminUpdateAdmin.status, 403);
  assert.equal(errorCode(adminUpdateAdmin.json), "FORBIDDEN");

  // Super updates admin status -> sessions revoked, login blocked.
  const deactivateNewAdmin = await api(`/admin/users/${newAdminId}`, {
    method: "PATCH",
    token: superToken,
    body: { status: "inactive" },
  });
  assert.equal(deactivateNewAdmin.status, 200);
  assert.equal(dataOf<{ user: Rec }>(deactivateNewAdmin.json).user.status, "inactive");
  assert.equal((await api("/auth/me", { token: newAdminToken })).status, 401);
  const inactiveLogin = await api("/auth/login", {
    method: "POST",
    body: { email: "newadmin@example.com", password: "AdminPass123!" },
  });
  assert.equal(inactiveLogin.status, 403);
  assert.equal(errorCode(inactiveLogin.json), "FORBIDDEN");
  const reactivateNewAdmin = await api(`/admin/users/${newAdminId}`, {
    method: "PATCH",
    token: superToken,
    body: { status: "active" },
  });
  assert.equal(reactivateNewAdmin.status, 200);
  const reactivatedLogin = await api("/auth/login", {
    method: "POST",
    body: { email: "newadmin@example.com", password: "AdminPass123!" },
  });
  assert.equal(reactivatedLogin.status, 200);

  // PATCH validation.
  const emptyUserPatch = await api(`/admin/users/${ids.otherId}`, {
    method: "PATCH",
    token: adminToken,
    body: {},
  });
  assert.equal(emptyUserPatch.status, 400);
  const invalidUserPatch = await api("/admin/users/bad-id", {
    method: "PATCH",
    token: adminToken,
    body: { name: "Valid Name" },
  });
  assert.equal(invalidUserPatch.status, 400);

  // ------------------------------------------------ role changes + revocation
  const registered = await registerPassenger("role-target@example.com");
  const promoteRes = await api(`/admin/users/${registered.userId}/role`, {
    method: "PATCH",
    token: superToken,
    body: { role: "admin" },
  });
  assert.equal(promoteRes.status, 200);
  const promoted = dataOf<{ user: Rec }>(promoteRes.json).user;
  assert.equal(promoted.role, "admin");
  assert.equal((await api("/auth/me", { token: registered.token })).status, 401);
  const promotedLogin = await api("/auth/login", {
    method: "POST",
    body: { email: "role-target@example.com", password: "Passenger123!" },
  });
  assert.equal(promotedLogin.status, 200);
  assert.equal(dataOf<{ user: Rec }>(promotedLogin.json).user.role, "admin");
  const promotedToken = cookieValue(promotedLogin);

  // No-op same-role change does not audit.
  const noopRole = await api(`/admin/users/${registered.userId}/role`, {
    method: "PATCH",
    token: superToken,
    body: { role: "admin" },
  });
  assert.equal(noopRole.status, 200);
  assert.equal(
    store.auditLogs.filter((a) => a.action === "ADMIN_ROLE_CHANGED").length,
    1,
  );

  // Demotion revokes the current admin session and restores passenger state.
  const demoteRes = await api(`/admin/users/${registered.userId}/role`, {
    method: "PATCH",
    token: superToken,
    body: { role: "passenger" },
  });
  assert.equal(demoteRes.status, 200);
  assert.equal(dataOf<{ user: Rec }>(demoteRes.json).user.role, "passenger");
  assert.equal((await api("/auth/me", { token: promotedToken })).status, 401);
  assert.equal(
    store.auditLogs.filter((a) => a.action === "ADMIN_ROLE_CHANGED").length,
    2,
  );
  const roleAudit = store.auditLogs.find((a) => a.action === "ADMIN_ROLE_CHANGED")!;
  assert.deepEqual((roleAudit.metadata as Rec).previousRole, "passenger");
  assert.deepEqual((roleAudit.metadata as Rec).newRole, "admin");

  // Invalid role values / non-super actors.
  const invalidRoleValue = await api(`/admin/users/${registered.userId}/role`, {
    method: "PATCH",
    token: superToken,
    body: { role: "super_admin" },
  });
  assert.equal(invalidRoleValue.status, 400);
  const adminRoleChange = await api(`/admin/users/${registered.userId}/role`, {
    method: "PATCH",
    token: adminToken,
    body: { role: "admin" },
  });
  assert.equal(adminRoleChange.status, 403);
  const invalidRoleTarget = await api("/admin/users/bad-id/role", {
    method: "PATCH",
    token: superToken,
    body: { role: "admin" },
  });
  assert.equal(invalidRoleTarget.status, 400);
  const missingRoleTarget = await api("/admin/users/507f1f77bcf86cd799439011/role", {
    method: "PATCH",
    token: superToken,
    body: { role: "admin" },
  });
  assert.equal(missingRoleTarget.status, 404);

  // ------------------------------------------------ last active super_admin
  const deactivateLastSuper = await api(`/admin/users/${superId}`, {
    method: "PATCH",
    token: superToken,
    body: { status: "inactive" },
  });
  assert.equal(deactivateLastSuper.status, 409);
  assert.equal(errorCode(deactivateLastSuper.json), "CONFLICT");
  assert.equal(
    store.auditLogs.filter((a) => a.action === "ADMIN_ACCOUNT_STATUS_CHANGE_BLOCKED").length,
    1,
  );
  const statusBlockedAudit = store.auditLogs.find(
    (a) => a.action === "ADMIN_ACCOUNT_STATUS_CHANGE_BLOCKED",
  )!;
  assert.equal((statusBlockedAudit.metadata as Rec).reason, "LAST_ACTIVE_SUPER_ADMIN");
  assert.equal(store.users.find((u) => String(u._id) === superId)?.status, "active");

  const demoteLastSuper = await api(`/admin/users/${superId}/role`, {
    method: "PATCH",
    token: superToken,
    body: { role: "admin" },
  });
  assert.equal(demoteLastSuper.status, 409);
  assert.equal(errorCode(demoteLastSuper.json), "CONFLICT");
  const lastSuperBlockedAudit = store.auditLogs.find(
    (a) =>
      a.action === "ADMIN_ROLE_CHANGE_BLOCKED" &&
      (a.metadata as Rec).reason === "LAST_ACTIVE_SUPER_ADMIN",
  );
  assert.ok(lastSuperBlockedAudit);
  assert.equal((await api("/auth/me", { token: superToken })).status, 200);

  // Seed a second active super_admin so self role change is evaluated after the
  // last-super guard and produces the specific self-change block.
  const secondSuperId = new mongoose.Types.ObjectId();
  const now = new Date();
  store.users.push({
    _id: secondSuperId,
    name: "Second Super",
    email: "second-super@example.com",
    phone: "01766666666",
    passwordHash: "$2b$12$fakehashfakehashfakehashfakehashfakehashfakehashfakeha",
    role: "super_admin",
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  const selfRoleChange = await api(`/admin/users/${superId}/role`, {
    method: "PATCH",
    token: superToken,
    body: { role: "admin" },
  });
  assert.equal(selfRoleChange.status, 422);
  assert.equal(errorCode(selfRoleChange.json), "BUSINESS_RULE_VIOLATION");
  const selfBlocked = store.auditLogs.find(
    (a) =>
      a.action === "ADMIN_ROLE_CHANGE_BLOCKED" &&
      (a.metadata as Rec).reason === "SELF_ROLE_CHANGE_NOT_ALLOWED",
  );
  assert.ok(selfBlocked);
  assert.equal(store.users.find((u) => String(u._id) === superId)?.role, "super_admin");

  // With two active supers, deactivating the other super is allowed.
  const deactivateSecondSuper = await api(`/admin/users/${String(secondSuperId)}`, {
    method: "PATCH",
    token: superToken,
    body: { status: "inactive" },
  });
  assert.equal(deactivateSecondSuper.status, 200);
  assert.equal(
    store.users.find((u) => String(u._id) === String(secondSuperId))?.status,
    "inactive",
  );
  // Only one active super remains again -> self deactivate blocked.
  const selfStatusAfter = await api(`/admin/users/${superId}`, {
    method: "PATCH",
    token: superToken,
    body: { status: "locked" },
  });
  assert.equal(selfStatusAfter.status, 409);

  // Self status change while not last-active: add another active super first,
  // then self status change is rejected as a business rule.
  store.users.push({
    _id: new mongoose.Types.ObjectId(),
    name: "Third Super",
    email: "third-super@example.com",
    passwordHash: "$2b$12$fakehashfakehashfakehashfakehashfakehashfakehashfakeha",
    role: "super_admin",
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  const selfStatusBlocked = await api(`/admin/users/${superId}`, {
    method: "PATCH",
    token: superToken,
    body: { status: "inactive" },
  });
  assert.equal(selfStatusBlocked.status, 422);
  assert.equal(errorCode(selfStatusBlocked.json), "BUSINESS_RULE_VIOLATION");

  // ------------------------------------------------ approved settings
  const settingsGet = await api("/admin/settings", { token: superToken });
  assert.equal(settingsGet.status, 200);
  const defaults = dataOf<{ settings: Rec[] }>(settingsGet.json).settings;
  assert.equal(defaults.length, 2);
  const holdDefault = defaults.find((s) => s.key === "booking.holdMinutes")!;
  const cancelDefault = defaults.find((s) => s.key === "cancellation.windowHours")!;
  assert.equal(holdDefault.value, 10);
  assert.equal(cancelDefault.value, 2);
  assert.equal(holdDefault.min, 1);
  assert.equal(holdDefault.max, 60);
  assert.equal((await api("/admin/settings", { token: adminToken })).status, 403);
  assert.equal((await api("/admin/settings", { token: ids.tokens.owner })).status, 403);
  assert.equal(
    (
      await api("/admin/settings", {
        method: "PATCH",
        token: adminToken,
        body: { settings: { "booking.holdMinutes": 15 } },
      })
    ).status,
    403,
  );

  const badSettingUnknown = await api("/admin/settings", {
    method: "PATCH",
    token: superToken,
    body: { settings: { "some.unknown": 5 } },
  });
  assert.equal(badSettingUnknown.status, 400);
  const badSettingRange = await api("/admin/settings", {
    method: "PATCH",
    token: superToken,
    body: { settings: { "booking.holdMinutes": 61 } },
  });
  assert.equal(badSettingRange.status, 400);
  const badSettingFloat = await api("/admin/settings", {
    method: "PATCH",
    token: superToken,
    body: { settings: { "booking.holdMinutes": 12.5 } },
  });
  assert.equal(badSettingFloat.status, 400);
  const emptySettings = await api("/admin/settings", {
    method: "PATCH",
    token: superToken,
    body: { settings: {} },
  });
  assert.equal(emptySettings.status, 400);

  const updateSettings = await api("/admin/settings", {
    method: "PATCH",
    token: superToken,
    body: { settings: { "booking.holdMinutes": 15, "cancellation.windowHours": 4 } },
  });
  assert.equal(updateSettings.status, 200);
  const updatedSettings = dataOf<{
    settings: Rec[];
    updatedKeys: string[];
  }>(updateSettings.json);
  assert.deepEqual(updatedSettings.updatedKeys.sort(), [
    "booking.holdMinutes",
    "cancellation.windowHours",
  ]);
  assert.equal(
    updatedSettings.settings.find((s) => s.key === "booking.holdMinutes")?.value,
    15,
  );
  assert.equal(
    updatedSettings.settings.find((s) => s.key === "cancellation.windowHours")?.value,
    4,
  );
  assert.equal(
    store.auditLogs.filter((a) => a.action === "SYSTEM_SETTING_UPDATED").length,
    2,
  );

  const noopSettings = await api("/admin/settings", {
    method: "PATCH",
    token: superToken,
    body: { settings: { "booking.holdMinutes": 15 } },
  });
  assert.equal(noopSettings.status, 200);
  assert.deepEqual((dataOf<{ updatedKeys: string[] }>(noopSettings.json)).updatedKeys, []);
  assert.equal(
    store.auditLogs.filter((a) => a.action === "SYSTEM_SETTING_UPDATED").length,
    2,
  );

  // ------------------------------------------------ audit logs filters/redaction
  await writeAuditLog({
    actor: { id: superId, role: "super_admin" },
    action: "QA_AUDIT_REDACTION_TEST",
    entityType: "user",
    entityId: superId,
    before: { email: "a@example.com", passwordHash: "hash-leak", nested: { token: "tok" } },
    after: { email: "b@example.com", qrTokenHash: "qr-hash-leak" },
    metadata: {
      password: "SuperSecretValue",
      secret: "hidden",
      authorization: "Bearer leak",
      cookie: "rt_session=leak",
      providerEventId: "evt",
      idempotencyKey: "key",
      safe: "visible",
      nested: [{ token: "nested-token", safeNested: "ok" }],
    },
  });

  const auditList = await api("/admin/audit-logs?action=QA_AUDIT_REDACTION_TEST", {
    token: superToken,
  });
  assert.equal(auditList.status, 200);
  const auditRows = dataOf<Rec[]>(auditList.json);
  assert.equal(auditRows.length, 1);
  const auditEntry = auditRows[0];
  const auditJson = JSON.stringify(auditEntry);
  for (const secret of [
    "SuperSecretValue",
    "hash-leak",
    "qr-hash-leak",
    "tok",
    "nested-token",
    "hidden",
    "Bearer leak",
    "rt_session=leak",
    "providerEventId",
    "idempotencyKey",
    "passwordHash",
    "qrTokenHash",
    "password",
    "secret",
    "authorization",
    "cookie",
    "token",
  ]) {
    assert.equal(auditJson.includes(secret), false, `audit leaked ${secret}`);
  }
  assert.equal((auditEntry.metadata as Rec).safe, "visible");
  assert.equal(((auditEntry.metadata as Rec).nested as Rec[])[0].safeNested, "ok");

  const actionFiltered = await api(
    "/admin/audit-logs?action=ADMIN_ACCOUNT_CREATED&entityType=user&actorRole=super_admin",
    { token: superToken },
  );
  assert.equal(actionFiltered.status, 200);
  const actionRows = dataOf<Rec[]>(actionFiltered.json);
  assert.ok(actionRows.length >= 1);
  assert.ok(actionRows.every((row) => row.action === "ADMIN_ACCOUNT_CREATED"));
  const actorFiltered = await api(`/admin/audit-logs?actorUserId=${superId}`, {
    token: superToken,
  });
  assert.equal(actorFiltered.status, 200);
  assert.ok(dataOf<Rec[]>(actorFiltered.json).length >= 1);
  assert.equal(
    (await api("/admin/audit-logs?actorUserId=not-an-id", { token: superToken })).status,
    400,
  );
  assert.equal(
    (await api("/admin/audit-logs?actorRole=invalid", { token: superToken })).status,
    400,
  );
  assert.equal((await api("/admin/audit-logs", { token: adminToken })).status, 403);
  assert.equal((await api("/admin/audit-logs", { token: ids.tokens.owner })).status, 403);
});

test("passenger support, admin bookings/payments filters, operational cancellation inside cutoff, refunds and dashboard summary", async () => {
  const adminToken = ids.tokens.admin;
  const superToken = ids.tokens.superAdmin;
  const passenger = await registerPassenger("admin-qa@example.com");
  const passengerId = passenger.userId;

  // Catalog + booking + confirmed payment.
  const catalog = await createBasicCatalog();
  const stations = catalog.stations;
  const scheduleRes = await createSchedule({
    trainId: catalog.trainId,
    routeId: catalog.routeId,
    scheduleCode: "qa-cancel-schedule",
    departureTime: "08:00",
    arrivalTime: "12:00",
    operatingDays: [catalog.weekday],
  });
  assert.equal(scheduleRes.status, 201);
  const scheduleId = String(dataOf<Rec>(scheduleRes.json)._id);
  const occRes = await api(`/admin/schedules/${scheduleId}/occurrences`, {
    method: "POST",
    token: adminToken,
    body: { journeyDate: catalog.journeyDate },
  });
  assert.equal(occRes.status, 201);
  const occData = dataOf<{ occurrence: Rec }>(occRes.json);
  const occurrenceId = String(occData.occurrence._id);

  const seatsRes = await api(`/admin/occurrences/${occurrenceId}/seats?limit=100`, {
    token: adminToken,
  });
  const seats = dataOf<Rec[]>(seatsRes.json);
  const targetSeat = seats.find((s) => s.coachCode === "S1" && s.seatNumber === "1")!;
  assert.ok(targetSeat);

  const bookingRes = await api("/bookings", {
    method: "POST",
    token: passenger.token,
    headers: { "Idempotency-Key": "admin-flow-book-1" },
    body: {
      occurrenceId,
      fromStationId: stations[0],
      toStationId: stations[2],
      seats: [{ seatId: String(targetSeat._id) }],
      passenger: {
        fullName: "Admin QA Passenger",
        phone: "01712345678",
        age: 29,
        gender: "female",
      },
    },
  });
  assert.equal(bookingRes.status, 201);
  const booking = dataOf<{ booking: Rec }>(bookingRes.json).booking;
  const bookingId = String(booking._id);
  assert.equal(booking.totalAmountMinor, 180);

  const initiateRes = await api("/payments/initiate", {
    method: "POST",
    token: passenger.token,
    headers: { "Idempotency-Key": "admin-flow-pay-1" },
    body: { bookingId },
  });
  assert.equal(initiateRes.status, 201);
  const payment = dataOf<{ payment: Rec }>(initiateRes.json).payment;
  const paymentId = String(payment._id);
  const simulate = await api(`/payments/${paymentId}/simulate`, {
    method: "POST",
    token: passenger.token,
    body: { outcome: "success" },
  });
  assert.equal(simulate.status, 200);
  assert.equal(dataOf<{ outcome: string }>(simulate.json).outcome, "confirmed");

  // ------------------------------------------------ passenger support
  const passengerList = await api(
    `/admin/passengers?q=${encodeURIComponent("admin-qa@example.com")}`,
    { token: adminToken },
  );
  assert.equal(passengerList.status, 200);
  const passengerRows = dataOf<Rec[]>(passengerList.json);
  assert.equal(passengerRows.length, 1);
  assert.equal(passengerRows[0].id, passengerId);
  assert.equal(passengerRows[0].role, "passenger");
  assert.equal("passwordHash" in passengerRows[0], false);
  const wildcardPassengers = await api(`/admin/passengers?q=${encodeURIComponent(".*")}`, {
    token: adminToken,
  });
  assert.equal(wildcardPassengers.status, 200);
  assert.equal(dataOf<Rec[]>(wildcardPassengers.json).length, 0);
  const bracketPassengers = await api(`/admin/passengers?q=${encodeURIComponent("(")}`, {
    token: adminToken,
  });
  assert.equal(bracketPassengers.status, 200);
  assert.equal(dataOf<Rec[]>(bracketPassengers.json).length, 0);
  const activePassengers = await api("/admin/passengers?status=active", { token: adminToken });
  assert.ok(dataOf<Rec[]>(activePassengers.json).length >= 3);
  assert.ok(
    dataOf<Rec[]>(activePassengers.json).every((u) => u.status === "active"),
  );

  const supportDetail = await api(`/admin/passengers/${passengerId}`, { token: adminToken });
  assert.equal(supportDetail.status, 200);
  const supportData = dataOf<{ passenger: Rec; bookings: Rec[] }>(supportDetail.json);
  assert.equal(supportData.passenger.email, "admin-qa@example.com");
  assert.equal(supportData.bookings.length, 1);
  assert.equal(supportData.bookings[0].id, bookingId);
  assert.equal(supportData.bookings[0].status, "confirmed");
  assert.equal(supportData.bookings[0].paymentStatus, "paid");
  assert.equal("passwordHash" in supportData.passenger, false);

  // Passenger support endpoints reject non-passenger ids and invalid ids.
  assert.equal(
    (await api(`/admin/passengers/${ids.adminId}`, { token: superToken })).status,
    403,
  );
  assert.equal(
    (await api(`/admin/passengers/bad-id`, { token: superToken })).status,
    400,
  );
  assert.equal(
    (await api(`/admin/passengers/507f1f77bcf86cd799439011`, { token: superToken })).status,
    404,
  );
  assert.equal(
    (
      await api(`/admin/passengers/${ids.adminId}`, {
        method: "PATCH",
        token: superToken,
        body: { name: "Not Allowed" },
      })
    ).status,
    403,
  );

  // Support update and status/session lifecycle.
  const supportUpdate = await api(`/admin/passengers/${passengerId}`, {
    method: "PATCH",
    token: adminToken,
    body: { name: "Admin Updated Name", phone: "01788888888" },
  });
  assert.equal(supportUpdate.status, 200);
  const updatedPassenger = dataOf<{ passenger: Rec }>(supportUpdate.json).passenger;
  assert.equal(updatedPassenger.name, "Admin Updated Name");
  assert.equal(updatedPassenger.phone, "01788888888");
  assert.ok(
    store.auditLogs.some(
      (a) =>
        a.action === "PASSENGER_ACCOUNT_UPDATED" &&
        String(a.entityId) === passengerId,
    ),
  );
  const extraPassengerField = await api(`/admin/passengers/${passengerId}`, {
    method: "PATCH",
    token: adminToken,
    body: { role: "admin" },
  });
  assert.equal(extraPassengerField.status, 400);
  const emptyPassengerPatch = await api(`/admin/passengers/${passengerId}`, {
    method: "PATCH",
    token: adminToken,
    body: {},
  });
  assert.equal(emptyPassengerPatch.status, 400);

  const lockPassenger = await api(`/admin/passengers/${passengerId}`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "locked" },
  });
  assert.equal(lockPassenger.status, 200);
  assert.equal(dataOf<{ passenger: Rec }>(lockPassenger.json).passenger.status, "locked");
  assert.equal((await api("/auth/me", { token: passenger.token })).status, 401);
  const lockedLogin = await api("/auth/login", {
    method: "POST",
    body: { email: "admin-qa@example.com", password: "Passenger123!" },
  });
  assert.equal(lockedLogin.status, 403);
  // Restore active and obtain a fresh session for later steps.
  const unlockPassenger = await api(`/admin/passengers/${passengerId}`, {
    method: "PATCH",
    token: adminToken,
    body: { status: "active" },
  });
  assert.equal(unlockPassenger.status, 200);
  const relogin = await api("/auth/login", {
    method: "POST",
    body: { email: "admin-qa@example.com", password: "Passenger123!" },
  });
  assert.equal(relogin.status, 200);
  const freshToken = cookieValue(relogin);
  assert.equal(dataOf<{ user: Rec }>(relogin.json).user.name, "Admin Updated Name");

  // ------------------------------------------------ admin bookings/payments filters
  const adminBookingsByFilters = await api(
    `/admin/bookings?status=confirmed&journeyDate=${catalog.journeyDate}&trainId=${catalog.trainId}&occurrenceId=${occurrenceId}&userId=${passengerId}&q=${encodeURIComponent(String(booking.bookingRef))}`,
    { token: adminToken },
  );
  assert.equal(adminBookingsByFilters.status, 200);
  const filteredBookings = dataOf<Rec[]>(adminBookingsByFilters.json);
  assert.equal(filteredBookings.length, 1);
  assert.equal(String(filteredBookings[0]._id), bookingId);
  assert.equal((filteredBookings[0].customer as Rec).email, "admin-qa@example.com");
  assert.ok(filteredBookings[0].journey);
  const bookingsByEmail = await api("/admin/bookings?q=admin-qa@example.com", {
    token: adminToken,
  });
  assert.equal(dataOf<Rec[]>(bookingsByEmail.json).length, 1);
  const bookingsWildcard = await api(`/admin/bookings?q=${encodeURIComponent(".*")}`, {
    token: adminToken,
  });
  assert.equal(bookingsWildcard.status, 200);
  assert.deepEqual(dataOf<Rec[]>(bookingsWildcard.json), []);
  const bookingsUnknownTrain = await api(
    `/admin/bookings?trainId=507f1f77bcf86cd799439011&occurrenceId=${occurrenceId}`,
    { token: adminToken },
  );
  assert.equal(bookingsUnknownTrain.status, 200);
  assert.deepEqual(dataOf<Rec[]>(bookingsUnknownTrain.json), []);
  const bookingsBadFilter = await api("/admin/bookings?status=bogus", { token: adminToken });
  assert.equal(bookingsBadFilter.status, 400);

  const adminBookingDetail = await api(`/admin/bookings/${bookingId}`, {
    token: adminToken,
  });
  assert.equal(adminBookingDetail.status, 200);
  const adminDetail = dataOf<{
    booking: Rec;
    customer: Rec;
    ticket: Rec;
    seats: Rec[];
    passengers: Rec[];
  }>(adminBookingDetail.json);
  assert.equal(adminDetail.booking.status, "confirmed");
  assert.equal(adminDetail.customer.email, "admin-qa@example.com");
  assert.ok(adminDetail.ticket.ticketRef);
  assert.equal(adminDetail.seats.length, 1);
  assert.equal(adminDetail.passengers.length, 1);
  assert.equal(JSON.stringify(adminBookingDetail.json).includes("qrTokenHash"), false);
  assert.equal((await api("/admin/bookings/bad-id", { token: adminToken })).status, 400);
  assert.equal(
    (await api("/admin/bookings/507f1f77bcf86cd799439011", { token: adminToken })).status,
    404,
  );

  const adminPayments = await api(
    `/admin/payments?status=paid&userId=${passengerId}&bookingId=${bookingId}`,
    { token: adminToken },
  );
  assert.equal(adminPayments.status, 200);
  const adminPaymentRows = dataOf<Rec[]>(adminPayments.json);
  assert.equal(adminPaymentRows.length, 1);
  assert.equal(adminPaymentRows[0]._id, paymentId);
  assert.equal((adminPaymentRows[0].customer as Rec).email, "admin-qa@example.com");
  assert.equal("idempotencyKey" in adminPaymentRows[0], false);
  assert.equal("providerEventId" in adminPaymentRows[0], false);
  const paymentTransactionRef = adminPaymentRows[0].transactionRef;
  assert.ok(typeof paymentTransactionRef === "string" && paymentTransactionRef.length > 0);

  const adminPaymentsByQ = await api(
    `/admin/payments?q=${encodeURIComponent(String(payment.providerOrderId).slice(0, 8))}`,
    { token: adminToken },
  );
  assert.equal(adminPaymentsByQ.status, 200);
  assert.equal(dataOf<Rec[]>(adminPaymentsByQ.json).length, 1);
  const paymentsWildcard = await api(`/admin/payments?q=${encodeURIComponent(".*")}`, {
    token: adminToken,
  });
  assert.equal(paymentsWildcard.status, 200);
  assert.deepEqual(dataOf<Rec[]>(paymentsWildcard.json), []);
  assert.equal((await api("/admin/payments?status=bogus", { token: adminToken })).status, 400);

  // ------------------------------------------------ dashboard summaries
  const adminDashboard = await api("/admin/dashboard/summary", { token: adminToken });
  assert.equal(adminDashboard.status, 200);
  const adminDashData = dataOf<Rec>(adminDashboard.json);
  assert.equal((adminDashData.revenue as Rec).grossCollectedMinor, 180);
  assert.equal((adminDashData.revenue as Rec).refundedAmountMinor, 0);
  assert.equal((adminDashData.revenue as Rec).netRevenueMinor, 180);
  assert.equal((adminDashData.revenue as Rec).paidPaymentsCount, 1);
  assert.equal((adminDashData.revenue as Rec).pendingRefundRequests, 0);
  assert.equal((adminDashData.totals as Rec).bookings, 1);
  assert.equal(adminDashData.system, undefined);
  assert.equal((adminDashData.recentBookings as Rec[]).length, 1);

  const superDashboard = await api("/admin/dashboard/summary", { token: superToken });
  assert.equal(superDashboard.status, 200);
  assert.ok(dataOf<Rec>(superDashboard.json).system);
  assert.equal(
    (await api("/admin/dashboard/summary", { token: freshToken })).status,
    403,
  );
  assert.equal((await api("/admin/dashboard/summary")).status, 401);

  // ------------------------------------------------ settings affect owner cutoff
  const setWindow = await api("/admin/settings", {
    method: "PATCH",
    token: superToken,
    body: { settings: { "cancellation.windowHours": 4 } },
  });
  assert.equal(setWindow.status, 200);
  const occRow = store.occurrences.find((o) => String(o._id) === occurrenceId)!;
  occRow.departureAt = new Date(Date.now() + 3 * 60 * 60 * 1000);
  occRow.arrivalAt = new Date(Date.now() + 7 * 60 * 60 * 1000);

  const ownerCancelCutoff = await api(`/bookings/${bookingId}/cancel`, {
    method: "POST",
    token: freshToken,
    body: {},
  });
  assert.equal(ownerCancelCutoff.status, 422);
  assert.equal(errorCode(ownerCancelCutoff.json), "BUSINESS_RULE_VIOLATION");
  assert.match(
    String((ownerCancelCutoff.json.error as Rec).message),
    /4 hours/,
  );
  assert.equal(store.bookings.find((b) => String(b._id) === bookingId)?.status, "confirmed");

  // ------------------------------------------------ admin operational cancellation
  const passengerOperational = await api(`/admin/bookings/${bookingId}/cancel`, {
    method: "PATCH",
    token: freshToken,
    body: { reason: "Not allowed" },
  });
  assert.equal(passengerOperational.status, 403);
  const badCancelBody = await api(`/admin/bookings/${bookingId}/cancel`, {
    method: "PATCH",
    token: adminToken,
    body: {},
  });
  assert.equal(badCancelBody.status, 400);
  const shortReason = await api(`/admin/bookings/${bookingId}/cancel`, {
    method: "PATCH",
    token: adminToken,
    body: { reason: "x" },
  });
  assert.equal(shortReason.status, 400);
  const invalidBookingId = await api("/admin/bookings/bad-id/cancel", {
    method: "PATCH",
    token: adminToken,
    body: { reason: "Valid reason" },
  });
  assert.equal(invalidBookingId.status, 400);
  const missingBookingId = await api(
    "/admin/bookings/507f1f77bcf86cd799439011/cancel",
    {
      method: "PATCH",
      token: adminToken,
      body: { reason: "Valid reason" },
    },
  );
  assert.equal(missingBookingId.status, 404);

  const adminCancel = await api(`/admin/bookings/${bookingId}/cancel`, {
    method: "PATCH",
    token: adminToken,
    body: { reason: "Operational cancellation due to disruption" },
  });
  assert.equal(adminCancel.status, 200);
  const cancelData = dataOf<{ booking: Rec; refund: Rec }>(adminCancel.json);
  assert.equal(cancelData.booking.status, "cancelled");
  assert.equal(cancelData.booking.refundStatus, "requested");
  assert.equal(cancelData.booking.cancelReason, "Operational cancellation due to disruption");
  assert.equal(cancelData.refund.status, "requested");
  assert.equal(cancelData.refund.amount, 180);
  assert.equal(cancelData.refund.currency, "BDT");
  assert.equal(cancelData.refund.paymentId, paymentId);
  const refundId = String(cancelData.refund._id);

  const cancelAudit = store.auditLogs.find(
    (a) => a.action === "BOOKING_CANCELLED_BY_ADMIN",
  );
  assert.ok(cancelAudit);
  assert.equal(cancelAudit.actorRole, "admin");
  assert.equal(String(cancelAudit.entityId), bookingId);
  assert.equal(
    (cancelAudit.metadata as Rec).reason,
    "Operational cancellation due to disruption",
  );
  assert.equal((cancelAudit.metadata as Rec).refundId, refundId);

  // Store consistency after operational cancellation.
  const cancelledBookingRow = store.bookings.find((b) => String(b._id) === bookingId)!;
  assert.equal(cancelledBookingRow.status, "cancelled");
  assert.equal(cancelledBookingRow.refundStatus, "requested");
  assert.ok(cancelledBookingRow.cancelledAt);
  assert.equal(store.allocations.find((a) => String(a.bookingId) === bookingId)?.status, "released");
  assert.equal(store.tickets.find((t) => String(t.bookingId) === bookingId)?.status, "cancelled");
  assert.equal(store.payments.find((p) => String(p._id) === paymentId)?.status, "paid");

  const cancelAgain = await api(`/admin/bookings/${bookingId}/cancel`, {
    method: "PATCH",
    token: adminToken,
    body: { reason: "Duplicate cancel attempt" },
  });
  assert.equal(cancelAgain.status, 422);
  assert.equal(errorCode(cancelAgain.json), "BUSINESS_RULE_VIOLATION");
  assert.equal(store.refunds.length, 1);

  // Admin refunds list/detail/filters and status transitions + dashboard update.
  const refundList = await api("/admin/refunds?status=requested", { token: adminToken });
  assert.equal(refundList.status, 200);
  const refundRows = dataOf<Rec[]>(refundList.json);
  assert.equal(refundRows.length, 1);
  assert.equal(String(refundRows[0]._id), refundId);
  assert.equal((refundRows[0].booking as Rec).bookingRef, booking.bookingRef);
  assert.equal((refundRows[0].payment as Rec).id, paymentId);
  const refundDetail = await api(`/admin/refunds/${refundId}`, { token: superToken });
  assert.equal(refundDetail.status, 200);
  assert.equal(dataOf<Rec>(refundDetail.json).status, "requested");

  const dashboardPending = dataOf<Rec>(
    (await api("/admin/dashboard/summary", { token: adminToken })).json,
  );
  assert.equal((dashboardPending.revenue as Rec).pendingRefundRequests, 1);
  assert.equal((dashboardPending.pendingCancellations as Rec[]).length, 1);
  assert.equal((dashboardPending.pendingCancellations as Rec[])[0].status, "cancelled");

  const processRefund = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: adminToken,
    headers: { "Idempotency-Key": "admin-refund-process-1" },
    body: { status: "processing", note: "Queued with gateway" },
  });
  assert.equal(processRefund.status, 200);
  assert.equal(dataOf<{ refund: Rec }>(processRefund.json).refund.status, "processing");

  const completeRefund = await api(`/admin/refunds/${refundId}`, {
    method: "PATCH",
    token: adminToken,
    headers: { "Idempotency-Key": "admin-refund-complete-1" },
    body: { status: "refunded", providerRefundId: "GW-ADMIN-REF-1" },
  });
  assert.equal(completeRefund.status, 200);
  const completeData = dataOf<{
    refund: Rec;
    bookingRefundStatus: string;
    paymentStatus: string;
  }>(completeRefund.json);
  assert.equal(completeData.refund.status, "refunded");
  assert.equal(completeData.refund.providerRefundId, "GW-ADMIN-REF-1");
  assert.equal(completeData.bookingRefundStatus, "refunded");
  assert.equal(completeData.paymentStatus, "refunded");
  assert.equal(
    store.payments.find((p) => String(p._id) === paymentId)?.status,
    "refunded",
  );
  assert.equal(
    store.auditLogs.filter((a) => a.action === "REFUND_STATUS_UPDATED").length,
    2,
  );

  const dashboardRefunded = dataOf<Rec>(
    (await api("/admin/dashboard/summary", { token: adminToken })).json,
  );
  assert.equal((dashboardRefunded.revenue as Rec).grossCollectedMinor, 180);
  assert.equal((dashboardRefunded.revenue as Rec).refundedAmountMinor, 180);
  assert.equal((dashboardRefunded.revenue as Rec).netRevenueMinor, 0);
  assert.equal((dashboardRefunded.revenue as Rec).pendingRefundRequests, 0);
});
