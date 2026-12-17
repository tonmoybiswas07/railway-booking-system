import test from "node:test";
import assert from "node:assert/strict";
import { createBookingSchema, cancelBookingSchema, myBookingsQuerySchema } from "../modules/bookings/booking.schema";
import { fareForSeat, isTransientTxError, makeBookingRef } from "../modules/bookings/booking.routes";

test("createBookingSchema accepts valid booking payload and rejects duplicates/bad ids", () => {
  const parsed = createBookingSchema.parse({
    occurrenceId: "507f1f77bcf86cd799439011",
    fromStationId: "507f1f77bcf86cd799439012",
    toStationId: "507f1f77bcf86cd799439013",
    seats: [{ seatId: "507f1f77bcf86cd799439014" }],
    passenger: { fullName: "Amina Rahman", phone: "01700000000", age: 30, gender: "female" },
  });
  assert.equal(parsed.seats.length, 1);

  assert.throws(() => createBookingSchema.parse({
    occurrenceId: "507f1f77bcf86cd799439011",
    fromStationId: "507f1f77bcf86cd799439012",
    toStationId: "507f1f77bcf86cd799439012", // same
    seats: [{ seatId: "507f1f77bcf86cd799439014" }],
    passenger: { fullName: "Amina Rahman" },
  }));

  assert.throws(() => createBookingSchema.parse({
    occurrenceId: "507f1f77bcf86cd799439011",
    fromStationId: "507f1f77bcf86cd799439012",
    toStationId: "507f1f77bcf86cd799439013",
    seats: [],
    passenger: { fullName: "Amina Rahman" },
  }));
});

test("createBookingSchema enforces max 6 seats", () => {
  const seats = Array.from({ length: 7 }, (_, i) => ({ seatId: `507f1f77bcf86cd79943901${i}` }));
  assert.throws(() => createBookingSchema.parse({
    occurrenceId: "507f1f77bcf86cd799439011",
    fromStationId: "507f1f77bcf86cd799439012",
    toStationId: "507f1f77bcf86cd799439013",
    seats,
    passenger: { fullName: "Amina Rahman" },
  }));
});

test("cancelBookingSchema and myBookingsQuerySchema validate input", () => {
  assert.deepEqual(cancelBookingSchema.parse({ reason: "Changed plans" }), { reason: "Changed plans" });
  assert.deepEqual(cancelBookingSchema.parse({}), {});
  const q = myBookingsQuerySchema.parse({ page: "2", limit: "5", status: "pending_payment" });
  assert.equal(q.page, 2);
  assert.equal(q.status, "pending_payment");
  assert.throws(() => myBookingsQuerySchema.parse({ status: "unknown" }));
});

test("fareForSeat uses backend class multiplier and minimum", () => {
  // distance 2 stops
  assert.equal(fareForSeat("AC_B", 2), 200); // 2*50*2.0
  assert.equal(fareForSeat("SNIGDHA", 2), 180); // 2*50*1.8
  assert.equal(fareForSeat("S_CHAIR", 2), 120); // 2*50*1.2
  assert.equal(fareForSeat("SHOVAN", 1), 100); // min 100
});

test("makeBookingRef generates unique-looking refs", () => {
  const a = makeBookingRef();
  const b = makeBookingRef();
  assert.match(a, /^RL-\d{8}-[A-F0-9]{6}$/);
  assert.notEqual(a, b);
});

test("isTransientTxError detects retryable transaction errors", () => {
  assert.equal(isTransientTxError({ errorLabels: ["TransientTransactionError"] }), true);
  assert.equal(isTransientTxError({ codeName: "WriteConflict" }), true);
  assert.equal(isTransientTxError({ errorLabels: ["UnknownTransactionCommitResult"] }), true);
  assert.equal(isTransientTxError({ message: "other" }), false);
});

// Segment overlap rule (same rule used by booking/availability): overlap when existing.from < requested.to && existing.to > requested.from
test("segment overlap rule blocks only overlapping segments", () => {
  const overlaps = (aFrom: number, aTo: number, bFrom: number, bTo: number) => aFrom < bTo && aTo > bFrom;
  // same segment
  assert.equal(overlaps(1, 3, 1, 3), true);
  // overlapping
  assert.equal(overlaps(1, 3, 2, 4), true);
  // non-overlapping adjacent (1-2 and 2-3) - allowed
  assert.equal(overlaps(1, 2, 2, 3), false);
  // contained
  assert.equal(overlaps(1, 4, 2, 3), true);
  // different journey segments, no overlap
  assert.equal(overlaps(3, 5, 1, 2), false);
});
