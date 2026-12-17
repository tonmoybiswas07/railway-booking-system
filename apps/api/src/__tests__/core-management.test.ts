import test from "node:test";
import assert from "node:assert/strict";
import { stationBodySchema } from "../modules/stations/station.schema";
import { trainBodySchema } from "../modules/trains/train.schema";
import { routeBodySchema } from "../modules/routes/route.schema";
import { scheduleBodySchema } from "../modules/schedules/schedule.schema";

test("station schema normalizes code and validates payload", () => {
  const parsed = stationBodySchema.parse({ code: "dha", name: "Dhaka", city: "Dhaka", isActive: true });
  assert.equal(parsed.code, "DHA");
});

test("station schema rejects short code", () => {
  assert.throws(() => stationBodySchema.parse({ code: "D", name: "Dhaka" }));
});

test("train schema requires trainNumber and name", () => {
  const parsed = trainBodySchema.parse({ trainNumber: "701", name: "Suborno Express" });
  assert.equal(parsed.trainNumber, "701");
  assert.throws(() => trainBodySchema.parse({ trainNumber: "", name: "X" }));
});

test("route schema accepts valid ordered stops", () => {
  const parsed = routeBodySchema.parse({
    code: "dha-ctg",
    name: "Dhaka to Chattogram",
    stops: [
      { stationId: "507f1f77bcf86cd799439011", stopOrder: 1, arrivalOffsetMinutes: null, departureOffsetMinutes: 0, dayOffset: 0 },
      { stationId: "507f1f77bcf86cd799439012", stopOrder: 2, arrivalOffsetMinutes: 120, departureOffsetMinutes: 130, dayOffset: 0 },
      { stationId: "507f1f77bcf86cd799439013", stopOrder: 3, arrivalOffsetMinutes: 300, departureOffsetMinutes: null, dayOffset: 0 },
    ],
  });
  assert.equal(parsed.code, "DHA-CTG");
  assert.equal(parsed.stops.length, 3);
});

test("route schema rejects duplicate stopOrder", () => {
  assert.throws(() => routeBodySchema.parse({
    code: "R1",
    name: "Bad",
    stops: [
      { stationId: "507f1f77bcf86cd799439011", stopOrder: 1, departureOffsetMinutes: 0, dayOffset: 0 },
      { stationId: "507f1f77bcf86cd799439012", stopOrder: 1, arrivalOffsetMinutes: 60, departureOffsetMinutes: null, dayOffset: 0 },
    ],
  }));
});

test("route schema rejects invalid first/last stop times and non-monotonic times", () => {
  assert.throws(() => routeBodySchema.parse({
    code: "R2",
    name: "Bad first",
    stops: [
      { stationId: "507f1f77bcf86cd799439011", stopOrder: 1, arrivalOffsetMinutes: 0, departureOffsetMinutes: 10, dayOffset: 0 },
      { stationId: "507f1f77bcf86cd799439012", stopOrder: 2, arrivalOffsetMinutes: 20, departureOffsetMinutes: null, dayOffset: 0 },
    ],
  }));
  assert.throws(() => routeBodySchema.parse({
    code: "R3",
    name: "Non monotonic",
    stops: [
      { stationId: "507f1f77bcf86cd799439011", stopOrder: 1, arrivalOffsetMinutes: null, departureOffsetMinutes: 100, dayOffset: 0 },
      { stationId: "507f1f77bcf86cd799439012", stopOrder: 2, arrivalOffsetMinutes: 90, departureOffsetMinutes: null, dayOffset: 0 },
    ],
  }));
});

test("schedule schema validates times, operating days, and coach template uniqueness", () => {
  const parsed = scheduleBodySchema.parse({
    trainId: "507f1f77bcf86cd799439011",
    routeId: "507f1f77bcf86cd799439012",
    scheduleCode: "sc-701",
    departureTime: "08:00",
    arrivalTime: "13:30",
    operatingDays: [0, 1, 2],
    coachTemplate: [
      { coachCode: "A1", classCode: "AC", seatCount: 40 },
      { coachCode: "S1", classCode: "SLEEPER", seatCount: 60 },
    ],
  });
  assert.equal(parsed.scheduleCode, "SC-701");
  assert.equal(parsed.coachTemplate.length, 2);

  assert.throws(() => scheduleBodySchema.parse({
    trainId: "507f1f77bcf86cd799439011",
    routeId: "507f1f77bcf86cd799439012",
    scheduleCode: "SC-702",
    departureTime: "8:00",
    arrivalTime: "13:30",
    operatingDays: [1],
  }));

  assert.throws(() => scheduleBodySchema.parse({
    trainId: "507f1f77bcf86cd799439011",
    routeId: "507f1f77bcf86cd799439012",
    scheduleCode: "SC-703",
    departureTime: "08:00",
    arrivalTime: "13:30",
    operatingDays: [1, 1],
  }));

  assert.throws(() => scheduleBodySchema.parse({
    trainId: "507f1f77bcf86cd799439011",
    routeId: "507f1f77bcf86cd799439012",
    scheduleCode: "SC-704",
    departureTime: "08:00",
    arrivalTime: "13:30",
    operatingDays: [1],
    coachTemplate: [
      { coachCode: "A1", classCode: "AC", seatCount: 40 },
      { coachCode: "a1", classCode: "AC", seatCount: 20 },
    ],
  }));
});
