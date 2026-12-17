import test from "node:test";
import assert from "node:assert/strict";
import { trainSearchQuerySchema, availabilityQuerySchema } from "../modules/search/search.schema";
import { computeSegmentTimes, getStop } from "../modules/search/search.routes";

test("train search schema accepts valid query", () => {
  const parsed = trainSearchQuerySchema.parse({
    fromStationId: "507f1f77bcf86cd799439011",
    toStationId: "507f1f77bcf86cd799439012",
    journeyDate: "2026-12-20",
    page: "1",
    limit: "10",
    sort: "departure",
    order: "asc",
  });
  assert.equal(parsed.page, 1);
  assert.equal(parsed.sort, "departure");
});

test("train search schema rejects same origin/destination and bad date", () => {
  assert.throws(() => trainSearchQuerySchema.parse({
    fromStationId: "507f1f77bcf86cd799439011",
    toStationId: "507f1f77bcf86cd799439011",
    journeyDate: "2026-12-20",
  }));
  assert.throws(() => trainSearchQuerySchema.parse({
    fromStationId: "507f1f77bcf86cd799439011",
    toStationId: "507f1f77bcf86cd799439012",
    journeyDate: "20-12-2026",
  }));
});

test("availability schema rejects same origin/destination", () => {
  assert.throws(() => availabilityQuerySchema.parse({
    fromStationId: "507f1f77bcf86cd799439011",
    toStationId: "507f1f77bcf86cd799439011",
  }));
  const ok = availabilityQuerySchema.parse({
    fromStationId: "507f1f77bcf86cd799439011",
    toStationId: "507f1f77bcf86cd799439012",
  });
  assert.equal(ok.fromStationId, "507f1f77bcf86cd799439011");
});

test("segment time computation respects stop offsets and order", () => {
  const route = {
    _id: undefined as never,
    code: "R1",
    name: "Route",
    isActive: true,
    stops: [
      { stationId: "507f1f77bcf86cd799439011", stopOrder: 1, arrivalOffsetMinutes: null, departureOffsetMinutes: 0, dayOffset: 0 },
      { stationId: "507f1f77bcf86cd799439012", stopOrder: 2, arrivalOffsetMinutes: 120, departureOffsetMinutes: 130, dayOffset: 0 },
      { stationId: "507f1f77bcf86cd799439013", stopOrder: 3, arrivalOffsetMinutes: 300, departureOffsetMinutes: null, dayOffset: 0 },
    ],
  };
  const dep = new Date("2026-12-20T03:00:00.000Z");
  const seg = computeSegmentTimes(dep, route as never, "507f1f77bcf86cd799439011", "507f1f77bcf86cd799439013");
  assert.ok(seg);
  assert.equal(seg!.durationMinutes, 300);
  assert.equal(seg!.fromStop.stopOrder, 1);
  assert.equal(seg!.toStop.stopOrder, 3);
  assert.equal(seg!.departureAt.toISOString(), "2026-12-20T03:00:00.000Z");
  assert.equal(seg!.arrivalAt.toISOString(), "2026-12-20T08:00:00.000Z");

  const middle = computeSegmentTimes(dep, route as never, "507f1f77bcf86cd799439012", "507f1f77bcf86cd799439013");
  assert.ok(middle);
  assert.equal(middle!.departureAt.toISOString(), "2026-12-20T05:10:00.000Z"); // 130 min

  assert.equal(getStop(route as never, "507f1f77bcf86cd799439099"), undefined);
});
