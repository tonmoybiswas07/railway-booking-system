import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { escapeRegex } from "../../lib/regex";
import { RouteModel } from "../../models/route.model";
import { StationModel } from "../../models/station.model";
import { ScheduleModel } from "../../models/schedule.model";
import { routeBodySchema, routeQuerySchema, routeUpdateSchema } from "./route.schema";

export const adminRoutesRouter = Router();
adminRoutesRouter.use(requireAuth, requireRole("admin", "super_admin"));

async function ensureStationsExist(stationIds: string[]) {
  const unique = [...new Set(stationIds)];
  const count = await StationModel.countDocuments({ _id: { $in: unique } });
  if (count !== unique.length) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "One or more stationIds are invalid" });
  }
}

adminRoutesRouter.post("/", validateBody(routeBodySchema), asyncHandler(async (req, res) => {
  await ensureStationsExist(req.body.stops.map((s: { stationId: string }) => s.stationId));
  try {
    const route = await RouteModel.create(req.body);
    res.status(201).json({ data: route });
  } catch (e: unknown) {
    const err = e as { code?: number };
    if (err.code === 11000) throw new AppError({ statusCode: 409, code: "CONFLICT", message: "Route code already exists" });
    throw e;
  }
}));

adminRoutesRouter.get("/", validateQuery(routeQuerySchema), asyncHandler(async (req, res) => {
  const { page, limit, q, isActive } = req.query as unknown as { page: number; limit: number; q?: string; isActive?: string };
  const filter: Record<string, unknown> = {};
  if (q) {
    const pattern = escapeRegex(q);
    filter.$or = [
      { name: { $regex: pattern, $options: "i" } },
      { code: { $regex: pattern, $options: "i" } },
    ];
  }
  if (isActive !== undefined) filter.isActive = isActive === "true";
  const total = await RouteModel.countDocuments(filter);
  const data = await RouteModel.find(filter).sort({ code: 1 }).skip((page - 1) * limit).limit(limit).populate("stops.stationId", "code name city");
  res.json({ data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } });
}));

adminRoutesRouter.get("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid route id" });
  const route = await RouteModel.findById(req.params.id).populate("stops.stationId", "code name city");
  if (!route) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Route not found" });
  res.json({ data: route });
}));

adminRoutesRouter.patch("/:id", validateBody(routeUpdateSchema), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid route id" });
  if (req.body.stops) await ensureStationsExist(req.body.stops.map((s: { stationId: string }) => s.stationId));
  try {
    const route = await RouteModel.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true, runValidators: true });
    if (!route) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Route not found" });
    res.json({ data: route });
  } catch (e: unknown) {
    const err = e as { code?: number };
    if (err.code === 11000) throw new AppError({ statusCode: 409, code: "CONFLICT", message: "Route code already exists" });
    throw e;
  }
}));

adminRoutesRouter.delete("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid route id" });
  const used = await ScheduleModel.exists({ routeId: req.params.id });
  if (used) {
    const route = await RouteModel.findByIdAndUpdate(req.params.id, { $set: { isActive: false } }, { new: true });
    if (!route) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Route not found" });
    res.json({ data: { success: true, route, note: "Route is referenced by schedules and was deactivated instead of deleted." } });
    return;
  }
  const route = await RouteModel.findByIdAndDelete(req.params.id);
  if (!route) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Route not found" });
  res.json({ data: { success: true } });
}));
