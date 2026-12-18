import crypto from "crypto";
import mongoose from "mongoose";
import { env } from "../../config/env";
import { AppError } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { BookingModel } from "../../models/booking.model";
import { PaymentModel } from "../../models/payment.model";
import { SeatAllocationModel } from "../../models/seat-allocation.model";
import { WebhookEventModel } from "../../models/webhook-event.model";
import { isTransientTxError } from "../bookings/booking.rules";
import { issueTicketForBooking } from "../tickets/ticket.service";
import {
  createProviderCheckout,
  validateSslCommerzPayment,
} from "./payment.providers";
import {
  decideWebhookTransition,
  isTestSimulationAllowed,
  makeProviderOrderId,
  makeTestWebhookEventId,
  signWebhookPayload,
  validateVerifiedPayment,
  verifyWebhookSignature,
  type NormalizedWebhookEventType,
} from "./payment.rules";
import { webhookEventPayloadSchema } from "./payment.schema";

export type PaymentLike = {
  _id: mongoose.Types.ObjectId;
  bookingId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  provider: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  providerEventId?: string;
  providerCheckoutUrl?: string;
  amount: number;
  currency: string;
  status: string;
  idempotencyKey?: string;
  verifiedAt?: Date;
  failureReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

export function serializePayment(payment: PaymentLike) {
  return {
    _id: payment._id.toString(),
    bookingId: payment.bookingId.toString(),
    userId: payment.userId.toString(),
    provider: payment.provider,
    providerOrderId: payment.providerOrderId,
    providerPaymentId: payment.providerPaymentId,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    checkoutUrl: payment.providerCheckoutUrl ?? null,
    verifiedAt: payment.verifiedAt ?? null,
    failureReason: payment.failureReason,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
    transactionRef: payment.providerPaymentId ?? payment.providerOrderId ?? payment._id.toString(),
  };
}

export function isCheckoutUrlSafeForClient(url: string | undefined | null): boolean {
  return Boolean(url && /^https?:\/\//i.test(url));
}

async function bookingSummaryForPayment(payment: PaymentLike) {
  const booking = await BookingModel.findById(payment.bookingId)
    .select("_id bookingRef status paymentStatus refundStatus journeyDate")
    .lean<{
      _id: mongoose.Types.ObjectId;
      bookingRef: string;
      status: string;
      paymentStatus: string;
      refundStatus?: string;
      journeyDate: string;
    }>();
  if (!booking) return null;
  return {
    id: booking._id.toString(),
    bookingRef: booking.bookingRef,
    status: booking.status,
    paymentStatus: booking.paymentStatus,
    refundStatus: booking.refundStatus ?? "not_requested",
    journeyDate: booking.journeyDate,
  };
}

async function expireBookingAndAllocationsInSession(
  booking: {
    _id: mongoose.Types.ObjectId;
    status: string;
    paymentStatus?: string;
    save: (options?: { session?: mongoose.ClientSession }) => Promise<unknown>;
  },
  session: mongoose.ClientSession,
  now: Date,
) {
  await SeatAllocationModel.updateMany(
    { bookingId: booking._id, status: "held" },
    { $set: { status: "expired", releasedAt: now } },
    { session },
  );
  booking.status = "expired";
  booking.paymentStatus = "unpaid";
  await booking.save({ session });
}

async function expireBookingAndAllocationsLazy(booking: {
  _id: mongoose.Types.ObjectId;
  status: string;
}, now: Date) {
  await SeatAllocationModel.updateMany(
    { bookingId: booking._id, status: "held" },
    { $set: { status: "expired", releasedAt: now } },
  );
  await BookingModel.updateOne(
    { _id: booking._id, status: "pending_payment" },
    { $set: { status: "expired", paymentStatus: "unpaid" } },
  );
}

export type InitiatePaymentInput = {
  bookingId: string;
  userId: string;
  idempotencyKey: string;
  customer: { name: string; email: string; phone?: string };
};

/**
 * Creates a payment attempt for a pending booking. Idempotent by
 * (userId, Idempotency-Key), requires ownership, and only stores safe provider
 * checkout data. Booking status is never changed to confirmed here.
 */
export async function initiatePayment(input: InitiatePaymentInput) {
  if (!mongoose.isValidObjectId(input.bookingId)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid booking id" });
  }

  const existing = await PaymentModel.findOne({
    userId: input.userId,
    idempotencyKey: input.idempotencyKey,
  }).lean<PaymentLike>();
  if (existing) {
    if (existing.bookingId.toString() !== input.bookingId) {
      throw new AppError({
        statusCode: 409,
        code: "IDEMPOTENCY_CONFLICT",
        message: "Idempotency-Key was already used for a different booking",
      });
    }
    return {
      payment: serializePayment(existing),
      checkoutUrl:
        existing.status === "initiated" && isCheckoutUrlSafeForClient(existing.providerCheckoutUrl)
          ? existing.providerCheckoutUrl ?? null
          : null,
      idempotent: true,
    };
  }

  const booking = await BookingModel.findById(input.bookingId);
  if (!booking) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Booking not found" });
  }
  if (booking.userId.toString() !== input.userId) {
    throw new AppError({
      statusCode: 403,
      code: "FORBIDDEN",
      message: "You do not have access to this booking",
    });
  }

  const now = new Date();
  if (booking.status === "pending_payment" && new Date(booking.holdExpiresAt).getTime() <= now.getTime()) {
    await expireBookingAndAllocationsLazy(booking, now);
    throw new AppError({
      statusCode: 422,
      code: "BUSINESS_RULE_VIOLATION",
      message: "Booking hold has expired; please create a new booking",
    });
  }
  if (booking.status !== "pending_payment") {
    throw new AppError({
      statusCode: 422,
      code: "BUSINESS_RULE_VIOLATION",
      message: `Booking cannot be paid in status "${booking.status}"`,
    });
  }
  if (booking.paymentStatus === "paid") {
    throw new AppError({
      statusCode: 422,
      code: "BUSINESS_RULE_VIOLATION",
      message: "Booking is already paid",
    });
  }

  const providerOrderId = makeProviderOrderId(now);
  let paymentDoc: (PaymentLike & { save: (options?: unknown) => Promise<unknown> }) | null;
  try {
    paymentDoc = await PaymentModel.create({
      bookingId: booking._id,
      userId: booking.userId,
      provider: env.PAYMENT_PROVIDER,
      providerOrderId,
      amount: booking.totalAmountMinor,
      currency: booking.currency,
      status: "initiated",
      idempotencyKey: input.idempotencyKey,
    });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      const raced = await PaymentModel.findOne({
        userId: input.userId,
        idempotencyKey: input.idempotencyKey,
      }).lean<PaymentLike>();
      if (raced) {
        if (raced.bookingId.toString() !== input.bookingId) {
          throw new AppError({
            statusCode: 409,
            code: "IDEMPOTENCY_CONFLICT",
            message: "Idempotency-Key was already used for a different booking",
          });
        }
        return {
          payment: serializePayment(raced),
          checkoutUrl:
            raced.status === "initiated" && isCheckoutUrlSafeForClient(raced.providerCheckoutUrl)
              ? raced.providerCheckoutUrl ?? null
              : null,
          idempotent: true,
        };
      }
    }
    throw error;
  }
  if (!paymentDoc) throw new Error("Unable to create payment attempt");

  // Retries are allowed while hold is active; supersede older initiated attempts.
  await PaymentModel.updateMany(
    { bookingId: booking._id, _id: { $ne: paymentDoc._id }, status: "initiated" },
    { $set: { status: "cancelled", failureReason: "Superseded by a newer payment attempt" } },
  );

  const appUrl = env.APP_URL.replace(/\/+$/, "");
  const apiBase = env.API_BASE_URL.replace(/\/+$/, "");
  try {
    const checkoutUrl = await createProviderCheckout({
      paymentId: paymentDoc._id.toString(),
      providerOrderId,
      amount: paymentDoc.amount,
      currency: paymentDoc.currency,
      customer: input.customer,
      successUrl: `${appUrl}/dashboard/payments/success?paymentId=${paymentDoc._id.toString()}`,
      failUrl: `${appUrl}/dashboard/payments/failure?paymentId=${paymentDoc._id.toString()}`,
      cancelUrl: `${appUrl}/dashboard/payments/failure?paymentId=${paymentDoc._id.toString()}&cancelled=1`,
      ipnUrl: `${apiBase}/payments/webhook/${paymentDoc.provider}`,
    });
    paymentDoc.providerCheckoutUrl = checkoutUrl;
    await paymentDoc.save();
    await BookingModel.updateOne(
      { _id: booking._id, status: "pending_payment" },
      { $set: { paymentStatus: "pending" } },
    );
    return {
      payment: serializePayment(paymentDoc),
      checkoutUrl,
      idempotent: false,
    };
  } catch (error) {
    await PaymentModel.updateOne(
      { _id: paymentDoc._id, status: "initiated" },
      {
        $set: {
          status: "failed",
          failureReason: "Payment provider checkout session could not be created",
        },
      },
    );
    if (error instanceof AppError) throw error;
    throw new AppError({
      statusCode: 502,
      code: "PAYMENT_PROVIDER_ERROR",
      message: "Unable to start payment with provider",
    });
  }
}

type NormalizedPaymentEvent = {
  eventId: string;
  eventType: NormalizedWebhookEventType;
  paymentId?: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  amount: number;
  currency: string;
  mismatchReason?: string;
};

export type WebhookProcessingResult = {
  received: true;
  idempotent: boolean;
  outcome: string | null;
  payment: ReturnType<typeof serializePayment> | null;
  bookingStatus: string | null;
  ticketId: string | null;
};

async function recordWebhookEvent(
  session: mongoose.ClientSession,
  provider: string,
  event: NormalizedPaymentEvent,
  paymentId: mongoose.Types.ObjectId,
  outcome: string,
) {
  await WebhookEventModel.create(
    [
      {
        provider,
        eventId: event.eventId,
        eventType: event.eventType,
        paymentId,
        status: "processed",
        outcome,
      },
    ],
    { session },
  );
}

async function processProviderEvent(input: {
  provider: string;
  event: NormalizedPaymentEvent;
}): Promise<WebhookProcessingResult> {
  const { provider, event } = input;
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt++) {
    const session = await mongoose.startSession();
    try {
      let result: WebhookProcessingResult | undefined;

      await session.withTransaction(async () => {
        const existingEvent = await WebhookEventModel.findOne({
          provider,
          eventId: event.eventId,
        })
          .session(session)
          .lean<{ outcome?: string }>();
        if (existingEvent) {
          result = {
            received: true,
            idempotent: true,
            outcome: existingEvent.outcome ?? "duplicate",
            payment: null,
            bookingStatus: null,
            ticketId: null,
          };
          return;
        }

        const paymentDoc = event.paymentId
          ? await PaymentModel.findById(event.paymentId).session(session)
          : await PaymentModel.findOne({
              provider,
              providerOrderId: event.providerOrderId,
            }).session(session);
        if (!paymentDoc) {
          throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Payment not found" });
        }
        if (paymentDoc.provider !== provider) {
          throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Payment not found" });
        }

        const bookingDoc = await BookingModel.findById(paymentDoc.bookingId).session(session);
        const mismatchReason =
          event.mismatchReason ??
          (event.providerOrderId &&
          paymentDoc.providerOrderId &&
          event.providerOrderId !== paymentDoc.providerOrderId
            ? "Provider transaction reference mismatch"
            : undefined);

        const decision = decideWebhookTransition({
          eventType: event.eventType,
          eventAmount: event.amount,
          eventCurrency: event.currency,
          payment: {
            status: paymentDoc.status,
            amount: paymentDoc.amount,
            currency: paymentDoc.currency,
          },
          booking: bookingDoc
            ? { status: bookingDoc.status, holdExpiresAt: bookingDoc.holdExpiresAt }
            : null,
          mismatchReason,
        });

        const now = new Date();

        if (decision.action === "noop") {
          await recordWebhookEvent(session, provider, event, paymentDoc._id, "noop");
          result = {
            received: true,
            idempotent: false,
            outcome: "noop",
            payment: serializePayment(paymentDoc.toObject() as PaymentLike),
            bookingStatus: bookingDoc ? bookingDoc.status : null,
            ticketId: null,
          };
          return;
        }

        if (decision.action === "confirm") {
          if (!bookingDoc) {
            paymentDoc.status = "pending_verification";
            paymentDoc.failureReason = "Booking not found for payment; manual reconciliation required";
            paymentDoc.providerEventId = event.eventId;
            await paymentDoc.save({ session });
            await recordWebhookEvent(session, provider, event, paymentDoc._id, "pending_verification");
            result = {
              received: true,
              idempotent: false,
              outcome: "pending_verification",
              payment: serializePayment(paymentDoc.toObject() as PaymentLike),
              bookingStatus: null,
              ticketId: null,
            };
            return;
          }

          const allocations = await SeatAllocationModel.find({
            bookingId: bookingDoc._id,
          }).session(session);
          const seatIds = (bookingDoc.seatIds ?? []).map((id: mongoose.Types.ObjectId) =>
            id.toString(),
          );
          const allocationSeatIds = new Set(
            allocations.map((a: { seatId: mongoose.Types.ObjectId }) => a.seatId.toString()),
          );
          const allocationsConsistent =
            allocations.length === seatIds.length &&
            new Set(seatIds).size === seatIds.length &&
            seatIds.every((id: string) => allocationSeatIds.has(id)) &&
            allocations.every((a: { status: string }) => a.status === "held");

          const conflicts = allocationsConsistent
            ? await SeatAllocationModel.find({
                occurrenceId: bookingDoc.occurrenceId,
                status: "confirmed",
                bookingId: { $ne: bookingDoc._id },
                seatId: { $in: bookingDoc.seatIds },
                fromStopOrder: { $lt: bookingDoc.toStopOrder },
                toStopOrder: { $gt: bookingDoc.fromStopOrder },
              }).session(session)
            : [];

          if (!allocationsConsistent || conflicts.length > 0) {
            paymentDoc.status = "pending_verification";
            paymentDoc.failureReason = !allocationsConsistent
              ? "Seat allocation state is inconsistent; manual reconciliation required"
              : "Seat inventory conflict detected; manual reconciliation required";
            paymentDoc.providerEventId = event.eventId;
            if (event.providerPaymentId && !paymentDoc.providerPaymentId) {
              paymentDoc.providerPaymentId = event.providerPaymentId;
            }
            await paymentDoc.save({ session });
            await recordWebhookEvent(session, provider, event, paymentDoc._id, "pending_verification");
            result = {
              received: true,
              idempotent: false,
              outcome: "pending_verification",
              payment: serializePayment(paymentDoc.toObject() as PaymentLike),
              bookingStatus: bookingDoc.status,
              ticketId: null,
            };
            return;
          }

          const allocationUpdate = await SeatAllocationModel.updateMany(
            { bookingId: bookingDoc._id, status: "held" },
            { $set: { status: "confirmed" } },
            { session },
          );
          if (
            allocationUpdate &&
            typeof allocationUpdate.modifiedCount === "number" &&
            allocationUpdate.modifiedCount !== allocations.length
          ) {
            throw new AppError({
              statusCode: 500,
              code: "SEAT_ALLOCATION_ERROR",
              message: "Unable to confirm seat allocation",
            });
          }

          bookingDoc.status = "confirmed";
          bookingDoc.paymentStatus = "paid";
          bookingDoc.confirmedAt = now;
          await bookingDoc.save({ session });

          paymentDoc.status = "paid";
          paymentDoc.verifiedAt = now;
          paymentDoc.failureReason = undefined;
          if (event.providerPaymentId) paymentDoc.providerPaymentId = event.providerPaymentId;
          paymentDoc.providerEventId = event.eventId;
          await paymentDoc.save({ session });

          const ticket = await issueTicketForBooking(
            {
              _id: bookingDoc._id,
              userId: bookingDoc.userId,
              occurrenceId: bookingDoc.occurrenceId,
              status: "confirmed",
              confirmedAt: now,
              createdAt: bookingDoc.createdAt,
            },
            { session },
          );

          await recordWebhookEvent(session, provider, event, paymentDoc._id, "confirmed");

          result = {
            received: true,
            idempotent: false,
            outcome: "confirmed",
            payment: serializePayment(paymentDoc.toObject() as PaymentLike),
            bookingStatus: "confirmed",
            ticketId: ticket?._id ? ticket._id.toString() : null,
          };
          return;
        }

        if (decision.action === "mark_pending_verification") {
          paymentDoc.status = "pending_verification";
          paymentDoc.failureReason = decision.reason;
          paymentDoc.providerEventId = event.eventId;
          if (event.providerPaymentId && !paymentDoc.providerPaymentId) {
            paymentDoc.providerPaymentId = event.providerPaymentId;
          }
          await paymentDoc.save({ session });

          if (
            decision.expireBooking &&
            bookingDoc &&
            bookingDoc.status === "pending_payment"
          ) {
            await expireBookingAndAllocationsInSession(bookingDoc, session, now);
          }

          await recordWebhookEvent(session, provider, event, paymentDoc._id, "pending_verification");
          result = {
            received: true,
            idempotent: false,
            outcome: "pending_verification",
            payment: serializePayment(paymentDoc.toObject() as PaymentLike),
            bookingStatus: bookingDoc ? bookingDoc.status : null,
            ticketId: null,
          };
          return;
        }

        // decision.action === "fail"
        paymentDoc.status = decision.paymentStatus;
        paymentDoc.failureReason = decision.reason;
        paymentDoc.providerEventId = event.eventId;
        await paymentDoc.save({ session });

        if (bookingDoc && bookingDoc.status === "pending_payment") {
          if (decision.expireBooking) {
            await expireBookingAndAllocationsInSession(bookingDoc, session, now);
          } else {
            bookingDoc.paymentStatus = "failed";
            await bookingDoc.save({ session });
          }
        }

        await recordWebhookEvent(
          session,
          provider,
          event,
          paymentDoc._id,
          decision.paymentStatus,
        );
        result = {
          received: true,
          idempotent: false,
          outcome: decision.paymentStatus,
          payment: serializePayment(paymentDoc.toObject() as PaymentLike),
          bookingStatus: bookingDoc ? bookingDoc.status : null,
          ticketId: null,
        };
      });

      if (!result) throw new Error("Webhook processing did not complete");
      return result;
    } catch (error) {
      lastError = error;
      if ((error as { code?: number }).code === 11000) {
        const existing = await WebhookEventModel.findOne({
          provider,
          eventId: event.eventId,
        }).lean<{ outcome?: string }>();
        if (existing) {
          return {
            received: true,
            idempotent: true,
            outcome: existing.outcome ?? "duplicate",
            payment: null,
            bookingStatus: null,
            ticketId: null,
          };
        }
      }
      if (error instanceof AppError) throw error;
      if (isTransientTxError(error) && attempt < 2) continue;
      throw error;
    } finally {
      await session.endSession();
    }
  }
  throw lastError;
}

export type HandleWebhookInput = {
  provider: string;
  rawBody: string;
  signature?: string;
  parsedBody?: unknown;
  fetchImpl?: typeof fetch;
};

/**
 * Provider-agnostic webhook entry point:
 * - `test` provider requires a valid HMAC-SHA256 signature over the raw body.
 * - `sslcommerz` callbacks are verified through the server-side validation API
 *   (optionally also checking HMAC when a signature header is present).
 */
export async function handlePaymentWebhook(
  input: HandleWebhookInput,
): Promise<WebhookProcessingResult> {
  if (input.provider !== env.PAYMENT_PROVIDER) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Unknown payment provider" });
  }

  if (input.provider === "test") {
    if (!verifyWebhookSignature(input.rawBody, input.signature, env.PAYMENT_WEBHOOK_SECRET)) {
      throw new AppError({
        statusCode: 401,
        code: "INVALID_WEBHOOK_SIGNATURE",
        message: "Webhook signature verification failed",
      });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(input.rawBody);
    } catch {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Webhook body must be valid JSON",
      });
    }
    const event = webhookEventPayloadSchema.parse(parsed);
    return processProviderEvent({
      provider: "test",
      event: {
        eventId: event.eventId,
        eventType: event.type,
        paymentId: event.paymentId,
        providerOrderId: event.providerOrderId,
        providerPaymentId: event.providerPaymentId,
        amount: event.amount,
        currency: event.currency,
      },
    });
  }

  // SSLCommerz IPN / callback: verify via server-side validation API.
  if (input.signature) {
    if (!verifyWebhookSignature(input.rawBody, input.signature, env.PAYMENT_WEBHOOK_SECRET)) {
      throw new AppError({
        statusCode: 401,
        code: "INVALID_WEBHOOK_SIGNATURE",
        message: "Webhook signature verification failed",
      });
    }
  }

  const body = (input.parsedBody ?? {}) as Record<string, unknown>;
  const valId = typeof body.val_id === "string" ? body.val_id.trim() : "";
  const tranId = typeof body.tran_id === "string" ? body.tran_id.trim() : "";
  if (!tranId || !valId) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "SSLCommerz webhook requires val_id and tran_id",
    });
  }

  const payment = await PaymentModel.findOne({
    provider: "sslcommerz",
    providerOrderId: tranId,
  }).lean<PaymentLike>();
  if (!payment) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Payment not found" });
  }

  const verified = await validateSslCommerzPayment(valId, input.fetchImpl);
  const check = validateVerifiedPayment({
    expectedAmount: payment.amount,
    expectedCurrency: payment.currency,
    verifiedAmount: verified.amount,
    verifiedCurrency: verified.currency,
    expectedOrderId: payment.providerOrderId ?? tranId,
    verifiedOrderId: verified.providerOrderId,
    expectedStoreId: env.SSLCOMMERZ_STORE_ID,
    verifiedStoreId: verified.storeId,
  });

  const eventType: NormalizedWebhookEventType =
    verified.status === "pending" ? "payment.pending" : verified.status;

  return processProviderEvent({
    provider: "sslcommerz",
    event: {
      eventId: `sslcommerz:${verified.valId || valId}`,
      eventType,
      paymentId: payment._id.toString(),
      providerOrderId: payment.providerOrderId ?? tranId,
      providerPaymentId: verified.providerPaymentId,
      amount: verified.amount,
      currency: verified.currency,
      mismatchReason: check.ok ? undefined : check.reason,
    },
  });
}

/**
 * Test-only payment simulation. Builds a server-signed webhook payload and
 * runs it through the same signature-verified webhook pipeline. Disabled in
 * production and for non-test providers.
 */
export async function simulateTestPayment(input: {
  paymentId: string;
  userId: string;
  outcome: "success" | "failed" | "cancelled" | "amount_mismatch";
}): Promise<WebhookProcessingResult> {
  if (!isTestSimulationAllowed(env.PAYMENT_PROVIDER, env.NODE_ENV)) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Not found" });
  }
  if (!mongoose.isValidObjectId(input.paymentId)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid payment id" });
  }
  const payment = await PaymentModel.findById(input.paymentId).lean<PaymentLike>();
  if (!payment) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Payment not found" });
  }
  if (payment.userId.toString() !== input.userId) {
    throw new AppError({
      statusCode: 403,
      code: "FORBIDDEN",
      message: "You do not have access to this payment",
    });
  }
  if (payment.provider !== "test" || env.PAYMENT_PROVIDER !== "test") {
    throw new AppError({
      statusCode: 422,
      code: "BUSINESS_RULE_VIOLATION",
      message: "Simulation is only available for test payments",
    });
  }
  if (payment.status !== "initiated" && payment.status !== "pending_verification") {
    throw new AppError({
      statusCode: 422,
      code: "BUSINESS_RULE_VIOLATION",
      message: `Payment cannot be simulated in status "${payment.status}"`,
    });
  }

  const eventType =
    input.outcome === "success" || input.outcome === "amount_mismatch"
      ? "payment.succeeded"
      : input.outcome === "failed"
        ? "payment.failed"
        : "payment.cancelled";
  const amount =
    input.outcome === "amount_mismatch" ? payment.amount + 1 : payment.amount;
  const payload = {
    eventId: makeTestWebhookEventId(payment._id.toString()),
    type: eventType,
    paymentId: payment._id.toString(),
    providerOrderId: payment.providerOrderId,
    providerPaymentId:
      input.outcome === "success" || input.outcome === "amount_mismatch"
        ? `TESTPAY-${crypto.randomBytes(4).toString("hex").toUpperCase()}`
        : undefined,
    amount,
    currency: payment.currency,
  };
  const rawBody = JSON.stringify(payload);
  const signature = signWebhookPayload(rawBody, env.PAYMENT_WEBHOOK_SECRET);
  return handlePaymentWebhook({
    provider: "test",
    rawBody,
    signature,
    parsedBody: payload,
  });
}

/**
 * Server-side payment verification for the owner. Never confirms from client
 * data: test payments require the signed webhook pipeline, while SSLCommerz
 * payments are validated against the provider's validation API.
 */
export async function verifyPaymentForOwner(input: {
  paymentId: string;
  userId: string;
  valId?: string;
}) {
  if (!mongoose.isValidObjectId(input.paymentId)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid payment id" });
  }
  const payment = await PaymentModel.findById(input.paymentId).lean<PaymentLike>();
  if (!payment) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Payment not found" });
  }
  if (payment.userId.toString() !== input.userId) {
    throw new AppError({
      statusCode: 403,
      code: "FORBIDDEN",
      message: "You do not have access to this payment",
    });
  }

  const finalized = ["paid", "refunded", "failed", "cancelled"].includes(payment.status);
  if (finalized || payment.provider === "test") {
    return {
      verified: payment.status === "paid",
      payment: serializePayment(payment),
      booking: await bookingSummaryForPayment(payment),
    };
  }

  if (payment.provider !== "sslcommerz") {
    throw new AppError({
      statusCode: 422,
      code: "BUSINESS_RULE_VIOLATION",
      message: "Unsupported payment provider for verification",
    });
  }

  if (!input.valId) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "valId is required to verify SSLCommerz payment",
    });
  }

  const verifiedProvider = await validateSslCommerzPayment(input.valId);
  const check = validateVerifiedPayment({
    expectedAmount: payment.amount,
    expectedCurrency: payment.currency,
    verifiedAmount: verifiedProvider.amount,
    verifiedCurrency: verifiedProvider.currency,
    expectedOrderId: payment.providerOrderId,
    verifiedOrderId: verifiedProvider.providerOrderId,
    expectedStoreId: env.SSLCOMMERZ_STORE_ID,
    verifiedStoreId: verifiedProvider.storeId,
  });
  const eventType: NormalizedWebhookEventType =
    verifiedProvider.status === "pending" ? "payment.pending" : verifiedProvider.status;

  await processProviderEvent({
    provider: "sslcommerz",
    event: {
      eventId: `sslcommerz:${verifiedProvider.valId || input.valId}`,
      eventType,
      paymentId: payment._id.toString(),
      providerOrderId: payment.providerOrderId,
      providerPaymentId: verifiedProvider.providerPaymentId,
      amount: verifiedProvider.amount,
      currency: verifiedProvider.currency,
      mismatchReason: check.ok ? undefined : check.reason,
    },
  });

  const updated = await PaymentModel.findById(input.paymentId).lean<PaymentLike>();
  if (!updated) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Payment not found" });
  }
  logger.info("Payment verification completed", {
    paymentId: updated._id.toString(),
    status: updated.status,
    provider: updated.provider,
  });
  return {
    verified: updated.status === "paid",
    payment: serializePayment(updated),
    booking: await bookingSummaryForPayment(updated),
  };
}
