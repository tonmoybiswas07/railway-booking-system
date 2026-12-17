import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { requireAuth } from "../../middlewares/auth";
import { requireRole } from "../../middlewares/rbac";
import { validateBody, validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { ScheduleModel } from "../../models/schedule.model";
import { TrainModel } from "../../models/train.model";
import { RouteModel } from "../../models/route.model";
import { ServiceOccurrenceModel } from "../../models/service-occurrence.model";
import { CoachModel } from "../../models/coach.model";
import { SeatModel } from "../../models/seat.model";
import { occurrenceBodySchema, scheduleBodySchema, scheduleQuerySchema, scheduleUpdateSchema } from "./schedule.schema";

export const adminSchedulesRouter = Router();
adminSchedulesRouter.use(requireAuth, requireRole("admin", "super_admin"));

function toDateTime(journeyDate: string, hhmm: string, dayOffset = 0): Date {
  const [y, m, d] = journeyDate.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dayOffset, hh, mm, 0));
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return aStart < bEnd && bStart < aEnd;
}

async function ensureNoScheduleConflict(input: {
  trainId: string;
  operatingDays: number[];
  departureTime: string;
  arrivalTime: string;
  excludeId?: string;
  status?: string;
}) {
  if ((input.status ?? "active") !== "active") return;
  const candidates = await ScheduleModel.find({
    trainId: input.trainId,
    status: "active",
    ...(input.excludeId ? { _id: { $ne: input.excludeId } } : {}),
  }).select("operatingDays departureTime arrivalTime scheduleCode");
  const dep = toMinutes(input.departureTime);
  let arr = toMinutes(input.arrivalTime);
  if (arr <= dep) arr += 1440; // overnight
  for (const c of candidates as Array<{ operatingDays: number[]; departureTime: string; arrivalTime: string; scheduleCode: string }>) {
    const dayOverlap = c.operatingDays.some((d: number) => input.operatingDays.includes(d));
    if (!dayOverlap) continue;
    const cDep = toMinutes(c.departureTime);
    let cArr = toMinutes(c.arrivalTime);
    if (cArr <= cDep) cArr += 1440;
    if (rangesOverlap(dep, arr, cDep, cArr)) {
      throw new AppError({
        statusCode: 409,
        code: "CONFLICT",
        message: `Schedule conflicts with existing active schedule (${c.scheduleCode}) for the same train/time window`,
      });
    }
  }
}

async function ensureRefs(trainId: string, routeId: string) {
  const [train, route] = await Promise.all([TrainModel.findById(trainId), RouteModel.findById(routeId)]);
  if (!train) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Train not found" });
  if (!route) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Route not found" });
  if (!train.isActive) throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Train is inactive" });
  if (!route.isActive) throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Route is inactive" });
}

adminSchedulesRouter.post("/", validateBody(scheduleBodySchema), asyncHandler(async (req, res) => {
  await ensureRefs(req.body.trainId, req.body.routeId);
  await ensureNoScheduleConflict({
    trainId: req.body.trainId,
    operatingDays: req.body.operatingDays,
    departureTime: req.body.departureTime,
    arrivalTime: req.body.arrivalTime,
    status: req.body.status ?? "active",
  });
  try {
    const schedule = await ScheduleModel.create({ ...req.body, createdBy: req.authUser!.id });
    res.status(201).json({ data: schedule });
  } catch (e: unknown) {
    const err = e as { code?: number; message?: string };
    if (err.code === 11000) throw new AppError({ statusCode: 409, code: "CONFLICT", message: "Schedule code already exists" });
    throw e;
  }
}));

adminSchedulesRouter.get("/", validateQuery(scheduleQuerySchema), asyncHandler(async (req, res) => {
  const { page, limit, trainId, routeId, status } = req.query as unknown as { page: number; limit: number; trainId?: string; routeId?: string; status?: string };
  const filter: Record<string, unknown> = {};
  if (trainId) filter.trainId = trainId;
  if (routeId) filter.routeId = routeId;
  if (status) filter.status = status;
  const total = await ScheduleModel.countDocuments(filter);
  const data = await ScheduleModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
    .populate("trainId", "trainNumber name").populate("routeId", "code name");
  res.json({ data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } });
}));

adminSchedulesRouter.get("/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid schedule id" });
  const schedule = await ScheduleModel.findById(req.params.id).populate("trainId", "trainNumber name").populate("routeId", "code name stops");
  if (!schedule) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Schedule not found" });
  res.json({ data: schedule });
}));

adminSchedulesRouter.get("/:id/occurrences", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid schedule id" });
  const occurrences = await ServiceOccurrenceModel.find({ scheduleId: req.params.id }).sort({ journeyDate: -1 }).limit(100);
  res.json({ data: occurrences });
}));

adminSchedulesRouter.patch("/:id", validateBody(scheduleUpdateSchema), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid schedule id" });
  const existing = await ScheduleModel.findById(req.params.id);
  if (!existing) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Schedule not found" });
  const trainId = req.body.trainId ?? existing.trainId.toString();
  const routeId = req.body.routeId ?? existing.routeId.toString();
  await ensureRefs(trainId, routeId);
  await ensureNoScheduleConflict({
    trainId,
    operatingDays: (req.body.operatingDays ?? existing.operatingDays) as number[],
    departureTime: (req.body.departureTime ?? existing.departureTime) as string,
    arrivalTime: (req.body.arrivalTime ?? existing.arrivalTime) as string,
    excludeId: existing._id.toString(),
    status: (req.body.status ?? existing.status) as string,
  });
  try {
    const schedule = await ScheduleModel.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true, runValidators: true });
    res.json({ data: schedule });
  } catch (e: unknown) {
    const err = e as { code?: number; message?: string };
    if (err.code === 11000) throw new AppError({ statusCode: 409, code: "CONFLICT", message: "Schedule code already exists" });
    throw e;
  }
}));

adminSchedulesRouter.post("/:id/occurrences", validateBody(occurrenceBodySchema), asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid schedule id" });
  const schedule = await ScheduleModel.findById(req.params.id);
  if (!schedule) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Schedule not found" });
  if (schedule.status !== "active") throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Schedule is inactive" });

  const journeyDate = req.body.journeyDate as string;
  const journeyDay = new Date(journeyDate + "T00:00:00Z").getUTCDay();
  if (!schedule.operatingDays.includes(journeyDay)) {
    throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Schedule does not operate on this journey date" });
  }

  const existing = await ServiceOccurrenceModel.findOne({ scheduleId: schedule._id, journeyDate });
  if (existing) {
    const seatsGenerated = await SeatModel.countDocuments({ occurrenceId: existing._id });
    res.status(200).json({ data: { occurrence: existing, seatsGenerated, idempotent: true } });
    return;
  }

  // Best-effort transactional creation; falls back to non-transaction for local non-replica setups.
  const session = await mongoose.startSession();
  let occurrence: { _id: mongoose.Types.ObjectId } | undefined;
  let seatsGenerated = 0;
  try {
    await session.withTransaction(async () => {
      const dep = toDateTime(journeyDate, schedule.departureTime, 0);
      const arr = toDateTime(journeyDate, schedule.arrivalTime, 0);
      const created = await ServiceOccurrenceModel.create([{ scheduleId: schedule._id, trainId: schedule.trainId, routeId: schedule.routeId, journeyDate, status: "scheduled", departureAt: dep, arrivalAt: arr }], { session });
      occurrence = created[0];
      for (const c of ((schedule as unknown as { coachTemplate?: Array<{ coachCode: string; classCode: string; seatCount: number }> }).coachTemplate || [])) {
        const coach = await CoachModel.create([{ scheduleId: schedule._id, occurrenceId: occurrence!._id, coachCode: c.coachCode, classCode: c.classCode, seatCount: c.seatCount, isActive: true }], { session });
        const coachDoc = coach[0];
        const seats = Array.from({ length: c.seatCount }).map((_, i) => {
          const seatNumber = String(i + 1);
          return {
            occurrenceId: occurrence!._id,
            coachId: coachDoc._id,
            coachCode: c.coachCode,
            seatNumber,
            classCode: c.classCode,
            seatKey: `${occurrence!._id.toString()}:${c.coachCode}:${seatNumber}`,
            isActive: true,
          };
        });
        if (seats.length) {
          await SeatModel.insertMany(seats, { session });
          seatsGenerated += seats.length;
        }
      }
    });
  } catch (e: unknown) {
    const err = e as { code?: number; message?: string };
    // Fallback for standalone MongoDB (no transactions support)
    if (String(err.message || "").toLowerCase().includes("transaction")) {
      const dep = toDateTime(journeyDate, schedule.departureTime, 0);
      const arr = toDateTime(journeyDate, schedule.arrivalTime, 0);
      occurrence = await ServiceOccurrenceModel.create({ scheduleId: schedule._id, trainId: schedule.trainId, routeId: schedule.routeId, journeyDate, status: "scheduled", departureAt: dep, arrivalAt: arr });
      for (const c of ((schedule as unknown as { coachTemplate?: Array<{ coachCode: string; classCode: string; seatCount: number }> }).coachTemplate || [])) {
        const coachDoc = await CoachModel.create({ scheduleId: schedule._id, occurrenceId: occurrence!._id, coachCode: c.coachCode, classCode: c.classCode, seatCount: c.seatCount, isActive: true });
        const seats = Array.from({ length: c.seatCount }).map((_, i) => {
          const seatNumber = String(i + 1);
          return { occurrenceId: occurrence!._id, coachId: coachDoc._id, coachCode: c.coachCode, seatNumber, classCode: c.classCode, seatKey: `${occurrence!._id.toString()}:${c.coachCode}:${seatNumber}`, isActive: true };
        });
        if (seats.length) { await SeatModel.insertMany(seats); seatsGenerated += seats.length; }
      }
    } else {
      throw e;
    }
  } finally {
    await session.endSession();
  }

  res.status(201).json({ data: { occurrence, seatsGenerated } });
}));
