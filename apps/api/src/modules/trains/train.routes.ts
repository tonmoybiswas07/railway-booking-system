import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { escapeRegex } from "../../lib/regex";
import { TrainModel } from "../../models/train.model";
import { ScheduleModel } from "../../models/schedule.model";
import { trainBodySchema, trainQuerySchema, trainUpdateSchema } from "./train.schema";

export const adminTrainsRouter = Router();
adminTrainsRouter.use(requireAuth, requireRole("admin", "super_admin"));

adminTrainsRouter.post("/", validateBody(trainBodySchema), asyncHandler(async (req, res) => {
  try {
    const train = await TrainModel.create(req.body);
    res.status(201).json({ data: train });
  } catch (e: unknown) {
    const err = e as { code?: number };
    if (err.code === 11000) throw new AppError({ statusCode: 409, code: "CONFLICT", message: "Train number already exists" });
    throw e;
  }
}));

adminTrainsRouter.get("/", validateQuery(trainQuerySchema), asyncHandler(async (req, res) => {
  const { page, limit, q, isActive } = req.query as unknown as { page: number; limit: number; q?: string; isActive?: string };
  const filter: Record<string, unknown> = {};
  if (q) {
    const pattern = escapeRegex(q);
    filter.$or = [
      { name: { $regex: pattern, $options: "i" } },
      { trainNumber: { $regex: pattern, $options: "i" } },
    ];
  }
  if (isActive !== undefined) filter.isActive = isActive === "true";
  const total = await TrainModel.countDocuments(filter);
  const data = await TrainModel.find(filter).sort({ trainNumber: 1 }).skip((page - 1) * limit).limit(limit);
  res.json({ data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } });
}));

adminTrainsRouter.get("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid train id" });
  const train = await TrainModel.findById(req.params.id);
  if (!train) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Train not found" });
  res.json({ data: train });
}));

adminTrainsRouter.patch("/:id", validateBody(trainUpdateSchema), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid train id" });
  try {
    const train = await TrainModel.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true, runValidators: true });
    if (!train) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Train not found" });
    res.json({ data: train });
  } catch (e: unknown) {
    const err = e as { code?: number };
    if (err.code === 11000) throw new AppError({ statusCode: 409, code: "CONFLICT", message: "Train number already exists" });
    throw e;
  }
}));

adminTrainsRouter.delete("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid train id" });
  const used = await ScheduleModel.exists({ trainId: req.params.id });
  if (used) {
    const train = await TrainModel.findByIdAndUpdate(req.params.id, { $set: { isActive: false } }, { new: true });
    if (!train) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Train not found" });
    res.json({ data: { success: true, train, note: "Train is referenced by schedules and was deactivated instead of deleted." } });
    return;
  }
  const train = await TrainModel.findByIdAndDelete(req.params.id);
  if (!train) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Train not found" });
  res.json({ data: { success: true } });
}));
