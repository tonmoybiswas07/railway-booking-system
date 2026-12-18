import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { canAccessOwnedResource } from "../../lib/access";
import { requireIdempotencyKey } from "../../lib/idempotency";
import { paginationMeta, paginationSkip } from "../../lib/pagination";
import { PaymentModel } from "../../models/payment.model";
import { enrichPayments, type LeanPayment } from "./payment.enrich";
import {
  handlePaymentWebhook,
  initiatePayment,
  simulateTestPayment,
  verifyPaymentForOwner,
} from "./payment.service";
import {
  initiatePaymentSchema,
  myPaymentsQuerySchema,
  simulatePaymentSchema,
  verifyPaymentSchema,
} from "./payment.schema";

export const paymentsRouter = Router();

// Public provider webhook endpoint: authenticated by provider signature /
// server-side validation, never by passenger session.
paymentsRouter.post(
  "/webhook/:provider",
  asyncHandler(async (req, res) => {
    const rawBody = req.rawBody
      ? req.rawBody.toString("utf8")
      : typeof req.body === "string"
        ? req.body
        : JSON.stringify(req.body ?? {});
    const result = await handlePaymentWebhook({
      provider: String(req.params.provider),
      rawBody,
      signature: req.header("x-payment-signature") ?? undefined,
      parsedBody: req.body,
    });
    res.status(200).json({ data: result });
  }),
);

paymentsRouter.use(requireAuth);

paymentsRouter.post(
  "/initiate",
  requireRole("passenger"),
  validateBody(initiatePaymentSchema),
  asyncHandler(async (req, res) => {
    const idempotencyKey = requireIdempotencyKey(req);
    const { bookingId } = req.body as { bookingId: string };
    const user = req.authUser!;
    const result = await initiatePayment({
      bookingId,
      userId: user.id,
      idempotencyKey,
      customer: { name: user.name, email: user.email, phone: user.phone },
    });
    res.status(result.idempotent ? 200 : 201).json({ data: result });
  }),
);

paymentsRouter.post(
  "/:id/verify",
  validateBody(verifyPaymentSchema),
  asyncHandler(async (req, res) => {
    const { valId } = req.body as { valId?: string };
    const result = await verifyPaymentForOwner({
      paymentId: req.params.id,
      userId: req.authUser!.id,
      valId,
    });
    res.status(200).json({ data: result });
  }),
);

paymentsRouter.post(
  "/:id/simulate",
  validateBody(simulatePaymentSchema),
  asyncHandler(async (req, res) => {
    const { outcome } = req.body as {
      outcome: "success" | "failed" | "cancelled" | "amount_mismatch";
    };
    const result = await simulateTestPayment({
      paymentId: req.params.id,
      userId: req.authUser!.id,
      outcome,
    });
    res.status(200).json({ data: result });
  }),
);

paymentsRouter.get(
  "/me",
  validateQuery(myPaymentsQuerySchema),
  asyncHandler(async (req, res) => {
    const { page, limit, status } = req.query as unknown as {
      page: number;
      limit: number;
      status?: string;
    };
    const filter: Record<string, unknown> = {
      userId: new mongoose.Types.ObjectId(req.authUser!.id),
    };
    if (status) filter.status = status;

    const [total, payments] = await Promise.all([
      PaymentModel.countDocuments(filter),
      PaymentModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(paginationSkip(page, limit))
        .limit(limit)
        .lean<LeanPayment[]>(),
    ]);

    const data = await enrichPayments(payments);
    res.status(200).json({ data, meta: paginationMeta(total, page, limit) });
  }),
);

paymentsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
      throw new AppError({
        statusCode: 400,
        code: "VALIDATION_ERROR",
        message: "Invalid payment id",
      });
    }
    const payment = await PaymentModel.findById(req.params.id).lean<LeanPayment>();
    if (!payment) {
      throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Payment not found" });
    }
    if (!canAccessOwnedResource(req.authUser!, payment, { allowAdmin: false })) {
      throw new AppError({
        statusCode: 403,
        code: "FORBIDDEN",
        message: "You do not have access to this payment",
      });
    }
    const [data] = await enrichPayments([payment]);
    res.status(200).json({ data });
  }),
);
