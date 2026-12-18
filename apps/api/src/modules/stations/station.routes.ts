import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { escapeRegex } from "../../lib/regex";
import { StationModel } from "../../models/station.model";
import { RouteModel } from "../../models/route.model";
import { stationBodySchema, stationQuerySchema, stationUpdateSchema } from "./station.schema";

export const stationsRouter = Router();
export const adminStationsRouter = Router();

stationsRouter.get("/", validateQuery(stationQuerySchema), asyncHandler(async (req, res) => {
  const { page, limit, q, isActive } = req.query as unknown as { page: number; limit: number; q?: string; isActive?: string };
  const filter: Record<string, unknown> = {};
  if (q) {
    const pattern = escapeRegex(q);
    filter.$or = [
      { name: { $regex: pattern, $options: "i" } },
      { code: { $regex: pattern, $options: "i" } },
      { city: { $regex: pattern, $options: "i" } },
    ];
  }
  if (isActive !== undefined) filter.isActive = isActive === "true";
  const total = await StationModel.countDocuments(filter);
  const data = await StationModel.find(filter).sort({ name: 1 }).skip((page - 1) * limit).limit(limit);
  res.json({ data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } });
}));

stationsRouter.get("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid station id" });
  const station = await StationModel.findById(req.params.id);
  if (!station) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Station not found" });
  res.json({ data: station });
}));

adminStationsRouter.use(requireAuth, requireRole("admin", "super_admin"));

adminStationsRouter.post("/", validateBody(stationBodySchema), asyncHandler(async (req, res) => {
  try {
    const station = await StationModel.create(req.body);
    res.status(201).json({ data: station });
  } catch (e: unknown) {
    const err = e as { code?: number };
    if (err.code === 11000) throw new AppError({ statusCode: 409, code: "CONFLICT", message: "Station code already exists" });
    throw e;
  }
}));

adminStationsRouter.patch("/:id", validateBody(stationUpdateSchema), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid station id" });
  try {
    const station = await StationModel.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true, runValidators: true });
    if (!station) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Station not found" });
    res.json({ data: station });
  } catch (e: unknown) {
    const err = e as { code?: number };
    if (err.code === 11000) throw new AppError({ statusCode: 409, code: "CONFLICT", message: "Station code already exists" });
    throw e;
  }
}));

adminStationsRouter.delete("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid station id" });
  const used = await RouteModel.exists({ "stops.stationId": req.params.id });
  if (used) {
    const station = await StationModel.findByIdAndUpdate(req.params.id, { $set: { isActive: false } }, { new: true });
    if (!station) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Station not found" });
    res.json({ data: { success: true, station, note: "Station is referenced by routes and was deactivated instead of deleted." } });
    return;
  }
  const station = await StationModel.findByIdAndDelete(req.params.id);
  if (!station) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Station not found" });
  res.json({ data: { success: true } });
}));
