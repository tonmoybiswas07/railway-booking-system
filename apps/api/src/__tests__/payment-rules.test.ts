import test from "node:test";
import assert from "node:assert/strict";
import { AppError } from "../lib/errors";
import { env } from "../config/env";
import {
  createSslCommerzCheckout,
  validateSslCommerzPayment,
  type ProviderCheckoutInput,
} from "../modules/payments/payment.providers";
import {
  decideWebhookTransition,
  formatProviderAmount,
  isTestSimulationAllowed,
  makeProviderOrderId,
  mapSslCommerzStatus,
  signWebhookPayload,
  validateVerifiedPayment,
  verifyWebhookSignature,
} from "../modules/payments/payment.rules";
import { webhookEventPayloadSchema } from "../modules/payments/payment.schema";
import {
  canTransitionRefundStatus,
  isRefundRecordStatus,
} from "../modules/refunds/refund.rules";
import {
  expectedTicketSignature,
  hashQrPayload,
  makeTicketRef,
  parseQrPayload,
  qrPayloadForTicket,
  verifyQrPayloadForTicket,
  verifyTicketQrHash,
} from "../modules/tickets/ticket.service";

const NOW = new Date("2026-12-20T10:00:00.000Z");
const BOOKING_ID = "507f1f77bcf86cd799439011";

test("webhook signatures require the exact raw body and a valid HMAC", () => {
  const raw = JSON.stringify({ eventId: "evt_1", type: "payment.succeeded", amount: 400, currency: "BDT" });
  const secret = "test-webhook-secret-123456";
  const sig = signWebhookPayload(raw, secret);
  assert.match(sig, /^[a-f0-9]{64}$/);
  assert.equal(verifyWebhookSignature(raw, sig, secret), true);
  assert.equal(verifyWebhookSignature(raw, `sha256=${sig}`, secret), true);
  assert.equal(verifyWebhookSignature(raw, sig.toUpperCase(), secret), true);

  // Tampered payload, wrong secret, truncated/garbage/missing signatures fail.
  assert.equal(verifyWebhookSignature(`${raw} `, sig, secret), false);
  assert.equal(verifyWebhookSignature(raw, sig, `${secret}-other`), false);
  assert.equal(verifyWebhookSignature(raw, sig.slice(0, 32), secret), false);
  assert.equal(verifyWebhookSignature(raw, "not-a-signature", secret), false);
  assert.equal(verifyWebhookSignature(raw, undefined, secret), false);
  assert.equal(verifyWebhookSignature(raw, null, secret), false);
});

test("webhook payload schema validates strict signed events", () => {
  const parsed = webhookEventPayloadSchema.parse({
    eventId: "evt_1",
    type: "payment.succeeded",
    paymentId: BOOKING_ID,
    amount: 400,
    currency: "BDT",
  });
  assert.equal(parsed.eventId, "evt_1");
  assert.throws(() =>
    webhookEventPayloadSchema.parse({
      eventId: "evt_1",
      type: "payment.succeeded",
      amount: 400,
      currency: "BDT",
    }),
  );
  assert.throws(() =>
    webhookEventPayloadSchema.parse({
      eventId: "evt_1",
      type: "payment.succeeded",
      paymentId: BOOKING_ID,
      amount: 400,
      currency: "BDT",
      extra: true,
    }),
  );
});

test("paid amount, currency, reference and store must match local payment", () => {
  assert.equal(
    validateVerifiedPayment({
      expectedAmount: 400,
      expectedCurrency: "BDT",
      verifiedAmount: "400.00",
      verifiedCurrency: "bdt",
      expectedOrderId: "PAY-1",
      verifiedOrderId: "PAY-1",
      expectedStoreId: "store",
      verifiedStoreId: "store",
    }).ok,
    true,
  );
  const amount = validateVerifiedPayment({
    expectedAmount: 400,
    expectedCurrency: "BDT",
    verifiedAmount: "399.00",
    verifiedCurrency: "BDT",
  });
  assert.equal(amount.ok, false);
  const currency = validateVerifiedPayment({
    expectedAmount: 400,
    expectedCurrency: "BDT",
    verifiedAmount: 400,
    verifiedCurrency: "USD",
  });
  assert.equal(currency.ok, false);
  const order = validateVerifiedPayment({
    expectedAmount: 400,
    expectedCurrency: "BDT",
    verifiedAmount: 400,
    verifiedCurrency: "BDT",
    expectedOrderId: "PAY-1",
    verifiedOrderId: "PAY-2",
  });
  assert.equal(order.ok, false);
  const missingOrder = validateVerifiedPayment({
    expectedAmount: 400,
    expectedCurrency: "BDT",
    verifiedAmount: 400,
    verifiedCurrency: "BDT",
    expectedOrderId: "PAY-1",
    verifiedOrderId: undefined,
  });
  assert.equal(missingOrder.ok, false);
  const emptyOrder = validateVerifiedPayment({
    expectedAmount: 400,
    expectedCurrency: "BDT",
    verifiedAmount: 400,
    verifiedCurrency: "BDT",
    expectedOrderId: "PAY-1",
    verifiedOrderId: "   ",
  });
  assert.equal(emptyOrder.ok, false);
  const store = validateVerifiedPayment({
    expectedAmount: 400,
    expectedCurrency: "BDT",
    verifiedAmount: 400,
    verifiedCurrency: "BDT",
    expectedStoreId: "store-a",
    verifiedStoreId: "store-b",
  });
  assert.equal(store.ok, false);
  const missingStore = validateVerifiedPayment({
    expectedAmount: 400,
    expectedCurrency: "BDT",
    verifiedAmount: 400,
    verifiedCurrency: "BDT",
    expectedStoreId: "store-a",
    verifiedStoreId: undefined,
  });
  assert.equal(missingStore.ok, false);
  const missingAmount = validateVerifiedPayment({
    expectedAmount: 400,
    expectedCurrency: "BDT",
    verifiedAmount: Number.NaN,
    verifiedCurrency: "BDT",
  });
  assert.equal(missingAmount.ok, false);
});

test("SSLCommerz statuses map to normalized events and pending unknown state", () => {
  assert.equal(mapSslCommerzStatus("VALID"), "payment.succeeded");
  assert.equal(mapSslCommerzStatus("validated"), "payment.succeeded");
  assert.equal(mapSslCommerzStatus("FAILED"), "payment.failed");
  assert.equal(mapSslCommerzStatus("CANCELLED"), "payment.cancelled");
  assert.equal(mapSslCommerzStatus("UNKNOWN"), "pending");
  assert.equal(mapSslCommerzStatus(undefined), "pending");
});

test("webhook state machine confirms only verified in-window success", () => {
  const payment = { status: "initiated", amount: 400, currency: "BDT" };
  const booking = { status: "pending_payment", holdExpiresAt: new Date(NOW.getTime() + 5 * 60 * 1000) };

  const confirm = decideWebhookTransition({
    eventType: "payment.succeeded",
    eventAmount: 400,
    eventCurrency: "BDT",
    payment,
    booking,
    now: NOW,
  });
  assert.deepEqual(confirm, { action: "confirm" });

  // Amount/currency/forced mismatch -> pending_verification, never confirm.
  const amountMismatch = decideWebhookTransition({
    eventType: "payment.succeeded",
    eventAmount: 399,
    eventCurrency: "BDT",
    payment,
    booking,
    now: NOW,
  });
  assert.equal(amountMismatch.action, "mark_pending_verification");
  const currencyMismatch = decideWebhookTransition({
    eventType: "payment.succeeded",
    eventAmount: 400,
    eventCurrency: "USD",
    payment,
    booking,
    now: NOW,
  });
  assert.equal(currencyMismatch.action, "mark_pending_verification");
  const forcedMismatch = decideWebhookTransition({
    eventType: "payment.succeeded",
    eventAmount: 400,
    eventCurrency: "BDT",
    payment,
    booking,
    mismatchReason: "Provider transaction reference mismatch",
    now: NOW,
  });
  assert.equal(forcedMismatch.action, "mark_pending_verification");

  // Delayed success after hold expiry -> pending_verification + expire booking.
  const delayed = decideWebhookTransition({
    eventType: "payment.succeeded",
    eventAmount: 400,
    eventCurrency: "BDT",
    payment,
    booking: { status: "pending_payment", holdExpiresAt: new Date(NOW.getTime() - 1000) },
    now: NOW,
  });
  assert.equal(delayed.action, "mark_pending_verification");
  assert.equal(delayed.action === "mark_pending_verification" && delayed.expireBooking, true);

  // Delayed success after booking already cancelled/expired/confirmed.
  for (const status of ["cancelled", "expired", "confirmed"]) {
    const decision = decideWebhookTransition({
      eventType: "payment.succeeded",
      eventAmount: 400,
      eventCurrency: "BDT",
      payment,
      booking: { status, holdExpiresAt: booking.holdExpiresAt },
      now: NOW,
    });
    assert.equal(decision.action, "mark_pending_verification");
  }

  // Already paid/refunded payment: duplicate success and late failure are no-ops.
  for (const status of ["paid", "refunded"]) {
    for (const eventType of ["payment.succeeded", "payment.failed", "payment.cancelled"] as const) {
      const decision = decideWebhookTransition({
        eventType,
        eventAmount: eventType === "payment.succeeded" ? 400 : 999,
        eventCurrency: "BDT",
        payment: { ...payment, status },
        booking: { status: "confirmed", holdExpiresAt: booking.holdExpiresAt },
        now: NOW,
      });
      assert.equal(decision.action, "noop");
    }
  }

  // Failed/cancelled attempt closed: late failure is noop, late success needs reconciliation.
  const closedFailure = decideWebhookTransition({
    eventType: "payment.failed",
    eventAmount: 400,
    eventCurrency: "BDT",
    payment: { ...payment, status: "failed" },
    booking,
    now: NOW,
  });
  assert.equal(closedFailure.action, "noop");
  const lateSuccess = decideWebhookTransition({
    eventType: "payment.succeeded",
    eventAmount: 400,
    eventCurrency: "BDT",
    payment: { ...payment, status: "cancelled" },
    booking,
    now: NOW,
  });
  assert.equal(lateSuccess.action, "mark_pending_verification");

  // Unknown provider state -> pending_verification.
  const unknown = decideWebhookTransition({
    eventType: "payment.pending",
    eventAmount: 400,
    eventCurrency: "BDT",
    payment,
    booking,
    now: NOW,
  });
  assert.equal(unknown.action, "mark_pending_verification");
});

test("webhook state machine handles failures without confirming or releasing early", () => {
  const payment = { status: "initiated", amount: 400, currency: "BDT" };
  const booking = { status: "pending_payment", holdExpiresAt: new Date(NOW.getTime() + 5 * 60 * 1000) };

  const failed = decideWebhookTransition({
    eventType: "payment.failed",
    eventAmount: 400,
    eventCurrency: "BDT",
    payment,
    booking,
    now: NOW,
  });
  assert.equal(failed.action, "fail");
  assert.equal(failed.action === "fail" && failed.paymentStatus, "failed");
  assert.equal(failed.action === "fail" && failed.expireBooking, false);

  const cancelled = decideWebhookTransition({
    eventType: "payment.cancelled",
    eventAmount: 400,
    eventCurrency: "BDT",
    payment,
    booking,
    now: NOW,
  });
  assert.equal(cancelled.action === "fail" && cancelled.paymentStatus, "cancelled");

  // Failure arriving after hold expiry expires the booking safely.
  const expiredFailure = decideWebhookTransition({
    eventType: "payment.failed",
    eventAmount: 400,
    eventCurrency: "BDT",
    payment,
    booking: { status: "pending_payment", holdExpiresAt: new Date(NOW.getTime() - 1) },
    now: NOW,
  });
  assert.equal(expiredFailure.action === "fail" && expiredFailure.expireBooking, true);
});

test("SSLCommerz adapter creates sessions and validates server-side", async () => {
  const prevId = env.SSLCOMMERZ_STORE_ID;
  const prevPassword = env.SSLCOMMERZ_STORE_PASSWORD;
  const prevSandbox = env.SSLCOMMERZ_SANDBOX;
  env.SSLCOMMERZ_STORE_ID = "store_test";
  env.SSLCOMMERZ_STORE_PASSWORD = "secret_store_password";
  env.SSLCOMMERZ_SANDBOX = true;

  try {
    const input: ProviderCheckoutInput = {
      paymentId: BOOKING_ID,
      providerOrderId: "PAY-20261220-ABCDEF1234",
      amount: 400.5,
      currency: "BDT",
      customer: { name: "Amina Rahman", email: "amina@example.com", phone: "01700000000" },
      successUrl: "http://localhost:3000/dashboard/payments/success?paymentId=x",
      failUrl: "http://localhost:3000/dashboard/payments/failure?paymentId=x",
      cancelUrl: "http://localhost:3000/dashboard/payments/failure?paymentId=x&cancelled=1",
      ipnUrl: "http://localhost:4000/api/v1/payments/webhook/sslcommerz",
    };

    let capturedUrl = "";
    let capturedBody = "";
    let capturedMethod = "";
    const createFetch: typeof fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      capturedUrl = String(url);
      capturedMethod = init?.method ?? "GET";
      capturedBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({ status: "SUCCESS", GatewayPageURL: "https://sandbox.sslcommerz.com/gwprocess/v4/redirect/xyz" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const gatewayUrl = await createSslCommerzCheckout(input, createFetch);
    assert.equal(gatewayUrl, "https://sandbox.sslcommerz.com/gwprocess/v4/redirect/xyz");
    assert.equal(capturedUrl, "https://sandbox.sslcommerz.com/gwprocess/v4/api.php");
    assert.equal(capturedMethod, "POST");
    const params = new URLSearchParams(capturedBody);
    assert.equal(params.get("store_id"), "store_test");
    assert.equal(params.get("store_passwd"), "secret_store_password");
    assert.equal(params.get("total_amount"), "400.50");
    assert.equal(params.get("currency"), "BDT");
    assert.equal(params.get("tran_id"), input.providerOrderId);
    assert.equal(params.get("ipn_url"), input.ipnUrl);

    const failingFetch: typeof fetch = (async () =>
      new Response(JSON.stringify({ status: "FAILED", failedreason: "invalid store" }), { status: 200 })) as typeof fetch;
    await assert.rejects(
      () => createSslCommerzCheckout(input, failingFetch),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.statusCode, 502);
        assert.equal(err.code, "PAYMENT_PROVIDER_ERROR");
        assert.equal(err.message.includes("secret_store_password"), false);
        return true;
      },
    );

    let validationUrl = "";
    const validationFetch: typeof fetch = (async (url: string | URL | Request) => {
      validationUrl = String(url);
      return new Response(
        JSON.stringify({
          status: "VALID",
          val_id: "VAL123",
          tran_id: input.providerOrderId,
          amount: "400.50",
          currency: "BDT",
          store_id: "store_test",
          bank_tran_id: "BANK123",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const verified = await validateSslCommerzPayment("VAL123", validationFetch);
    assert.equal(verified.status, "payment.succeeded");
    assert.equal(verified.valId, "VAL123");
    assert.equal(verified.providerOrderId, input.providerOrderId);
    assert.equal(verified.amount, 400.5);
    assert.equal(verified.currency, "BDT");
    assert.equal(verified.storeId, "store_test");
    assert.equal(verified.providerPaymentId, "BANK123");
    assert.match(validationUrl, /^https:\/\/sandbox\.sslcommerz\.com\/validator\/api\/validationserverAPI\.php\?/);
    assert.match(validationUrl, /val_id=VAL123/);
    assert.match(validationUrl, /format=json/);
  } finally {
    env.SSLCOMMERZ_STORE_ID = prevId;
    env.SSLCOMMERZ_STORE_PASSWORD = prevPassword;
    env.SSLCOMMERZ_SANDBOX = prevSandbox;
  }
});

test("SSLCommerz adapter requires credentials without leaking them", async () => {
  const prevId = env.SSLCOMMERZ_STORE_ID;
  const prevPassword = env.SSLCOMMERZ_STORE_PASSWORD;
  env.SSLCOMMERZ_STORE_ID = undefined;
  env.SSLCOMMERZ_STORE_PASSWORD = undefined;
  try {
    await assert.rejects(
      () => validateSslCommerzPayment("VAL123", fetch),
      (err: unknown) => {
        assert.ok(err instanceof AppError);
        assert.equal(err.code, "PAYMENT_CONFIGURATION_ERROR");
        return true;
      },
    );
  } finally {
    env.SSLCOMMERZ_STORE_ID = prevId;
    env.SSLCOMMERZ_STORE_PASSWORD = prevPassword;
  }
});

test("ticket QR payloads are signed, parseable and bound to ticket + booking", () => {
  const ref = makeTicketRef(new Date("2026-12-20T00:00:00.000Z"));
  assert.match(ref, /^TKT-20261220-[A-F0-9]{8}$/);
  const payload = qrPayloadForTicket(ref, BOOKING_ID);
  assert.equal(payload, `RLT1:${ref}:${expectedTicketSignature(ref, BOOKING_ID)}`);

  const parsed = parseQrPayload(payload);
  assert.deepEqual(parsed, { ticketRef: ref, signature: expectedTicketSignature(ref, BOOKING_ID) });
  assert.equal(parseQrPayload("not-a-qr"), null);
  assert.equal(parseQrPayload(`RLT1:${ref}:short`), null);
  assert.equal(parseQrPayload(payload.replace("RLT1", "RLT2")), null);

  assert.equal(verifyQrPayloadForTicket(payload, ref, BOOKING_ID), true);
  assert.equal(verifyQrPayloadForTicket(payload, ref, "507f1f77bcf86cd799439012"), false);
  assert.equal(verifyQrPayloadForTicket(payload, "TKT-20261220-DEADBEEF", BOOKING_ID), false);
  const tampered = payload.slice(0, -1) + (payload.endsWith("0") ? "1" : "0");
  assert.equal(verifyQrPayloadForTicket(tampered, ref, BOOKING_ID), false);

  const storedHash = hashQrPayload(payload);
  assert.notEqual(storedHash, payload);
  assert.equal(verifyTicketQrHash(payload, storedHash), true);
  assert.equal(verifyTicketQrHash(tampered, storedHash), false);
  assert.equal(verifyTicketQrHash(payload, "other-hash"), false);
});

test("refund transitions allow forward progress and reject duplicate/backward updates", () => {
  assert.equal(isRefundRecordStatus("requested"), true);
  assert.equal(isRefundRecordStatus("not_requested"), false);
  assert.equal(canTransitionRefundStatus("requested", "processing"), true);
  assert.equal(canTransitionRefundStatus("requested", "refunded"), true);
  assert.equal(canTransitionRefundStatus("requested", "failed"), true);
  assert.equal(canTransitionRefundStatus("processing", "refunded"), true);
  assert.equal(canTransitionRefundStatus("processing", "failed"), true);
  assert.equal(canTransitionRefundStatus("processing", "requested"), false);
  assert.equal(canTransitionRefundStatus("refunded", "processing"), false);
  assert.equal(canTransitionRefundStatus("refunded", "failed"), false);
  assert.equal(canTransitionRefundStatus("failed", "refunded"), false);
  // Same status is idempotent (no-op) for every state, including terminal ones.
  for (const status of ["requested", "processing", "refunded", "failed"]) {
    assert.equal(canTransitionRefundStatus(status, status), true);
  }
  assert.equal(canTransitionRefundStatus("unknown", "refunded"), false);
  assert.equal(canTransitionRefundStatus("requested", "unknown"), false);
});

test("provider helpers format amounts and gate test simulation", () => {
  assert.equal(formatProviderAmount(400), "400.00");
  assert.equal(formatProviderAmount(400.5), "400.50");
  assert.equal(formatProviderAmount(0.1 + 0.2), "0.30");
  assert.match(makeProviderOrderId(new Date("2026-12-20T00:00:00.000Z")), /^PAY-20261220-[A-F0-9]{10}$/);
  assert.equal(isTestSimulationAllowed("test", "test"), true);
  assert.equal(isTestSimulationAllowed("test", "development"), true);
  assert.equal(isTestSimulationAllowed("test", "production"), false);
  assert.equal(isTestSimulationAllowed("sslcommerz", "test"), false);
});
