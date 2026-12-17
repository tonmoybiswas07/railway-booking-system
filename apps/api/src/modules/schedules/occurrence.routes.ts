import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { AppError } from "../../lib/errors";
import { ServiceOccurrenceModel } from "../../models/service-occurrence.model";
import { CoachModel } from "../../models/coach.model";
import { SeatModel } from "../../models/seat.model";

export const adminOccurrencesRouter = Router();
adminOccurrencesRouter.use(requireAuth, requireRole("admin", "super_admin"));

adminOccurrencesRouter.get("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid occurrence id" });
  const occurrence = await ServiceOccurrenceModel.findById(req.params.id).populate("trainId", "trainNumber name").populate("routeId", "code name");
  if (!occurrence) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Service occurrence not found" });
  res.json({ data: occurrence });
}));

adminOccurrencesRouter.get("/:id/coaches", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid occurrence id" });
  const coaches = await CoachModel.find({ occurrenceId: req.params.id }).sort({ coachCode: 1 });
  res.json({ data: coaches });
}));

adminOccurrencesRouter.get("/:id/seats", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid occurrence id" });
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 50) || 50));
  const filter: Record<string, unknown> = { occurrenceId: req.params.id };
  if (typeof req.query.coachCode === "string" && req.query.coachCode) filter.coachCode = req.query.coachCode;
  if (typeof req.query.classCode === "string" && req.query.classCode) filter.classCode = req.query.classCode;
  const total = await SeatModel.countDocuments(filter);
  const data = await SeatModel.find(filter).sort({ coachCode: 1, seatNumber: 1 }).skip((page - 1) * limit).limit(limit);
  res.json({ data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } });
}));
