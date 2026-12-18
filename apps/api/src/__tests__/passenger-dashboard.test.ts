import test from "node:test";
import assert from "node:assert/strict";
import { canAccessOwnedResource, isOwner } from "../lib/access";
import { paginationMeta, paginationSkip } from "../lib/pagination";
import { myBookingsQuerySchema } from "../modules/bookings/booking.schema";
import { evaluateCancellation, refundStatusAfterCancel } from "../modules/bookings/booking.rules";
import { myTicketsQuerySchema } from "../modules/tickets/ticket.schema";
import { myPaymentsQuerySchema } from "../modules/payments/payment.schema";
import { changePasswordSchema, updateProfileSchema } from "../modules/users/user.schema";
import {
  hashQrPayload,
  makeTicketRef,
  qrPayloadForTicket,
} from "../modules/tickets/ticket.service";

const NOW = new Date("2026-12-20T10:00:00.000Z");
const OWNER_ID = "507f1f77bcf86cd799439011";
const OTHER_ID = "507f1f77bcf86cd799439012";

test("booking history query supports status/date filters and pagination validation", () => {
  const parsed = myBookingsQuerySchema.parse({
    page: "2",
    limit: "5",
    status: "confirmed",
    journeyDate: "2026-12-25",
  });
  assert.equal(parsed.page, 2);
  assert.equal(parsed.limit, 5);
  assert.equal(parsed.status, "confirmed");
  assert.equal(parsed.journeyDate, "2026-12-25");

  const defaults = myBookingsQuerySchema.parse({});
  assert.equal(defaults.page, 1);
  assert.equal(defaults.limit, 20);

  assert.throws(() => myBookingsQuerySchema.parse({ status: "unknown" }));
  assert.throws(() => myBookingsQuerySchema.parse({ journeyDate: "25-12-2026" }));
  assert.throws(() => myBookingsQuerySchema.parse({ page: "0" }));
  // Unknown ownership-override parameters are rejected instead of ignored.
  assert.throws(() => myBookingsQuerySchema.parse({ userId: OTHER_ID }));
});

test("pagination metadata and offsets stay consistent", () => {
  assert.deepEqual(paginationMeta(23, 2, 10), { page: 2, limit: 10, total: 23, totalPages: 3 });
  assert.deepEqual(paginationMeta(0, 1, 10), { page: 1, limit: 10, total: 0, totalPages: 1 });
  assert.deepEqual(paginationMeta(10, 1, 10), { page: 1, limit: 10, total: 10, totalPages: 1 });
  assert.equal(paginationSkip(1, 10), 0);
  assert.equal(paginationSkip(3, 10), 20);
});

test("ownership helper enforces passenger ownership and explicit admin allowance", () => {
  const resource = { userId: OWNER_ID };
  assert.equal(isOwner(OWNER_ID, OWNER_ID), true);
  assert.equal(isOwner(OTHER_ID, OWNER_ID), false);

  assert.equal(
    canAccessOwnedResource({ id: OWNER_ID, role: "passenger" }, resource),
    true,
  );
  assert.equal(
    canAccessOwnedResource({ id: OTHER_ID, role: "passenger" }, resource),
    false,
  );
  // Admin access is denied unless the resource explicitly allows it (bookings ops).
  assert.equal(
    canAccessOwnedResource({ id: OTHER_ID, role: "admin" }, resource),
    false,
  );
  assert.equal(
    canAccessOwnedResource({ id: OTHER_ID, role: "admin" }, resource, { allowAdmin: true }),
    true,
  );
  assert.equal(
    canAccessOwnedResource({ id: OTHER_ID, role: "super_admin" }, resource, { allowAdmin: true }),
    true,
  );
  // Tickets/payments remain owner-only even for admins on passenger endpoints.
  assert.equal(
    canAccessOwnedResource({ id: OTHER_ID, role: "super_admin" }, resource, { allowAdmin: false }),
    false,
  );
});

test("cancellation eligibility follows approved pending and confirmed policies", () => {
  // Pending payment hold still active -> eligible.
  const activeHold = evaluateCancellation({
    status: "pending_payment",
    paymentStatus: "unpaid",
    holdExpiresAt: new Date(NOW.getTime() + 5 * 60 * 1000),
    now: NOW,
  });
  assert.equal(activeHold.eligible, true);
  assert.equal(activeHold.code, "ELIGIBLE");
  assert.equal(activeHold.refundEligible, false);
  assert.equal(
    refundStatusAfterCancel({ status: "pending_payment", paymentStatus: "unpaid" }),
    "not_eligible",
  );

  // Pending hold expired -> not eligible.
  const expiredHold = evaluateCancellation({
    status: "pending_payment",
    paymentStatus: "unpaid",
    holdExpiresAt: new Date(NOW.getTime() - 60 * 1000),
    now: NOW,
  });
  assert.equal(expiredHold.eligible, false);
  assert.equal(expiredHold.code, "HOLD_EXPIRED");

  // Confirmed >2h before departure, paid -> eligible with refund request.
  const paidEligible = evaluateCancellation({
    status: "confirmed",
    paymentStatus: "paid",
    departureAt: new Date(NOW.getTime() + 3 * 60 * 60 * 1000),
    now: NOW,
  });
  assert.equal(paidEligible.eligible, true);
  assert.equal(paidEligible.code, "ELIGIBLE");
  assert.equal(paidEligible.refundEligible, true);
  assert.equal(paidEligible.refundPolicy, "refund_requested");
  assert.equal(paidEligible.hoursBeforeDeparture, 3);
  assert.equal(
    refundStatusAfterCancel({ status: "confirmed", paymentStatus: "paid" }),
    "requested",
  );

  // Confirmed >2h before departure, unpaid legacy booking -> eligible, no refund.
  const unpaidEligible = evaluateCancellation({
    status: "confirmed",
    paymentStatus: "unpaid",
    departureAt: new Date(NOW.getTime() + 3 * 60 * 60 * 1000),
    now: NOW,
  });
  assert.equal(unpaidEligible.eligible, true);
  assert.equal(unpaidEligible.refundEligible, false);
  assert.equal(
    refundStatusAfterCancel({ status: "confirmed", paymentStatus: "unpaid" }),
    "not_eligible",
  );

  // Confirmed exactly at the 2-hour cutoff -> rejected.
  const cutoff = evaluateCancellation({
    status: "confirmed",
    paymentStatus: "paid",
    departureAt: new Date(NOW.getTime() + 2 * 60 * 60 * 1000),
    now: NOW,
  });
  assert.equal(cutoff.eligible, false);
  assert.equal(cutoff.code, "WITHIN_CUTOFF");

  // Confirmed journey already departed -> rejected.
  const departed = evaluateCancellation({
    status: "confirmed",
    paymentStatus: "paid",
    departureAt: new Date(NOW.getTime() - 60 * 1000),
    now: NOW,
  });
  assert.equal(departed.eligible, false);
  assert.equal(departed.code, "DEPARTURE_PASSED");

  // Terminal statuses -> rejected.
  for (const status of ["cancelled", "expired"] as const) {
    const res = evaluateCancellation({
      status,
      paymentStatus: "unpaid",
      departureAt: new Date(NOW.getTime() + 5 * 60 * 60 * 1000),
      now: NOW,
    });
    assert.equal(res.eligible, false);
  }
});

test("ticket references and QR payloads are unique, deterministic and non-plain", () => {
  const ref = makeTicketRef(new Date("2026-12-20T00:00:00.000Z"));
  assert.match(ref, /^TKT-20261220-[A-F0-9]{8}$/);
  assert.notEqual(ref, makeTicketRef(new Date("2026-12-20T00:00:00.000Z")));

  const payload = qrPayloadForTicket("TKT-20261220-ABCDEF12", OWNER_ID);
  assert.match(payload, /^RLT1:TKT-20261220-ABCDEF12:[a-f0-9]{32}$/);
  assert.equal(payload, qrPayloadForTicket("TKT-20261220-ABCDEF12", OWNER_ID));
  assert.notEqual(payload, qrPayloadForTicket("TKT-20261220-ABCDEF12", OTHER_ID));
  assert.notEqual(payload, qrPayloadForTicket("TKT-20261220-12345678", OWNER_ID));

  const hash = hashQrPayload(payload);
  assert.notEqual(hash, payload);
  assert.equal(hash, hashQrPayload(payload));
  assert.equal(hash.includes("RLT1"), false);
});

test("profile and password update schemas validate safe self-service fields", () => {
  assert.deepEqual(updateProfileSchema.parse({ name: "Amina Rahman" }), { name: "Amina Rahman" });
  assert.deepEqual(updateProfileSchema.parse({ phone: "01700000000" }), { phone: "01700000000" });
  assert.throws(() => updateProfileSchema.parse({}));
  assert.throws(() => updateProfileSchema.parse({ email: "new@example.com" } as never));
  assert.throws(() => updateProfileSchema.parse({ role: "admin" } as never));
  assert.throws(() => updateProfileSchema.parse({ status: "inactive" } as never));
  assert.throws(() => updateProfileSchema.parse({ name: "A" }));

  assert.deepEqual(
    changePasswordSchema.parse({ currentPassword: "oldpass123", newPassword: "newpass123" }),
    { currentPassword: "oldpass123", newPassword: "newpass123" },
  );
  assert.throws(() => changePasswordSchema.parse({ currentPassword: "oldpass123", newPassword: "short" }));
  assert.throws(() =>
    changePasswordSchema.parse({ currentPassword: "samepass123", newPassword: "samepass123" }),
  );
  assert.throws(() =>
    changePasswordSchema.parse({
      currentPassword: "oldpass123",
      newPassword: "newpass123",
      confirmPassword: "newpass123",
    } as never),
  );
});

test("ticket and payment list queries validate pagination and status filters", () => {
  assert.deepEqual(myTicketsQuerySchema.parse({ page: "2", limit: "6" }), { page: 2, limit: 6 });
  assert.throws(() => myTicketsQuerySchema.parse({ limit: "500" }));
  assert.throws(() => myTicketsQuerySchema.parse({ userId: OTHER_ID }));

  const payments = myPaymentsQuerySchema.parse({ page: "1", status: "paid" });
  assert.equal(payments.status, "paid");
  assert.throws(() => myPaymentsQuerySchema.parse({ status: "unknown" }));
  assert.throws(() => myPaymentsQuerySchema.parse({ userId: OTHER_ID }));
});
