import { Router } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../lib/async-handler";
import { validateQuery } from "../../middlewares/validate";
import { AppError } from "../../lib/errors";
import { StationModel } from "../../models/station.model";
import { RouteModel } from "../../models/route.model";
import { ServiceOccurrenceModel } from "../../models/service-occurrence.model";
import { TrainModel } from "../../models/train.model";
import { ScheduleModel } from "../../models/schedule.model";
import { SeatModel } from "../../models/seat.model";
import { SeatAllocationModel } from "../../models/seat-allocation.model";
import { trainSearchQuerySchema, availabilityQuerySchema } from "./search.schema";

export const searchRouter = Router();
export const occurrencesRouter = Router();

function isPastDate(journeyDate: string) {
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10); // UTC date
  return journeyDate < todayStr;
}

function minutesToMs(min: number) { return min * 60 * 1000; }

type RouteStopLean = { stationId: mongoose.Types.ObjectId | string; stopOrder: number; arrivalOffsetMinutes?: number | null; departureOffsetMinutes?: number | null; dayOffset?: number };
type RouteLean = { _id: mongoose.Types.ObjectId; code: string; name: string; stops: RouteStopLean[]; isActive: boolean };

function getStop(route: RouteLean, stationId: string) {
  return route.stops.find((s) => s.stationId.toString() === stationId);
}

function computeSegmentTimes(occDepartureAt: Date, route: RouteLean, fromId: string, toId: string) {
  const fromStop = getStop(route, fromId);
  const toStop = getStop(route, toId);
  if (!fromStop || !toStop) return null;
  // departure at from stop uses departureOffsetMinutes (or arrival for origin edge cases)
  const fromOffset = (fromStop.departureOffsetMinutes ?? fromStop.arrivalOffsetMinutes ?? 0) + (fromStop.dayOffset ?? 0) * 1440;
  const toOffset = (toStop.arrivalOffsetMinutes ?? toStop.departureOffsetMinutes ?? 0) + (toStop.dayOffset ?? 0) * 1440;
  const departureAt = new Date(occDepartureAt.getTime() + minutesToMs(fromOffset));
  const arrivalAt = new Date(occDepartureAt.getTime() + minutesToMs(toOffset));
  return { fromStop, toStop, departureAt, arrivalAt, durationMinutes: Math.max(0, Math.round((arrivalAt.getTime() - departureAt.getTime()) / 60000)) };
}

searchRouter.get("/trains", validateQuery(trainSearchQuerySchema), asyncHandler(async (req, res) => {
  const { fromStationId, toStationId, journeyDate, page, limit, sort, order } = req.query as unknown as {
    fromStationId: string; toStationId: string; journeyDate: string; page: number; limit: number; sort: "departure"|"arrival"|"duration"; order: "asc"|"desc";
  };

  if (isPastDate(journeyDate)) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "journeyDate cannot be in the past" });
  }

  const [fromStation, toStation] = await Promise.all([
    StationModel.findById(fromStationId).select("code name city isActive"),
    StationModel.findById(toStationId).select("code name city isActive"),
  ]);
  if (!fromStation || !toStation) {
    throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Origin or destination station not found" });
  }

  // find routes that contain both stations in order
  const routes = await RouteModel.find({
    isActive: true,
    "stops.stationId": { $all: [fromStationId, toStationId] },
  }).lean<RouteLean[]>();

  const matchingRoutes = routes.filter((r) => {
    const from = getStop(r, fromStationId);
    const to = getStop(r, toStationId);
    return Boolean(from && to && from.stopOrder < to.stopOrder);
  });

  if (matchingRoutes.length === 0) {
    res.json({ data: [], meta: { page, limit, total: 0, totalPages: 1 } });
    return;
  }

  const routeIds = matchingRoutes.map((r) => r._id);
  type OccLeanSearch = { _id: mongoose.Types.ObjectId; scheduleId: mongoose.Types.ObjectId; trainId: mongoose.Types.ObjectId; routeId: mongoose.Types.ObjectId; journeyDate: string; status: string; departureAt: Date; arrivalAt: Date };
  const occurrences = await ServiceOccurrenceModel.find({
    journeyDate,
    routeId: { $in: routeIds },
    status: "scheduled",
  }).lean<OccLeanSearch[]>();

  // also ensure schedule/train active
  const scheduleIds = [...new Set(occurrences.map((o) => o.scheduleId.toString()))];
  const trainIds = [...new Set(occurrences.map((o) => o.trainId.toString()))];
  type SLean = { _id: mongoose.Types.ObjectId; scheduleCode: string; departureTime: string; arrivalTime: string; status: string };
  type TLean = { _id: mongoose.Types.ObjectId; trainNumber: string; name: string; isActive: boolean };
  const [schedules, trains] = await Promise.all([
    ScheduleModel.find({ _id: { $in: scheduleIds }, status: "active" }).select("_id scheduleCode departureTime arrivalTime status").lean<SLean[]>(),
    TrainModel.find({ _id: { $in: trainIds }, isActive: true }).select("_id trainNumber name isActive").lean<TLean[]>(),
  ]);
  const scheduleMap = new Map(schedules.map((s) => [s._id.toString(), s]));
  const trainMap = new Map(trains.map((t) => [t._id.toString(), t]));
  const routeMap = new Map(matchingRoutes.map((r) => [r._id.toString(), r]));

  const results = occurrences.map((occ) => {
    const route = routeMap.get(occ.routeId.toString());
    const schedule = scheduleMap.get(occ.scheduleId.toString());
    const train = trainMap.get(occ.trainId.toString());
    if (!route || !schedule || !train) return null;
    const seg = computeSegmentTimes(new Date(occ.departureAt), route, fromStationId, toStationId);
    if (!seg) return null;
    return {
      occurrenceId: occ._id.toString(),
      journeyDate: occ.journeyDate,
      train: { id: train._id.toString(), trainNumber: train.trainNumber, name: train.name },
      schedule: { id: schedule._id.toString(), scheduleCode: schedule.scheduleCode },
      route: { id: route._id.toString(), code: route.code, name: route.name },
      from: { stationId: fromStation._id.toString(), code: fromStation.code, name: fromStation.name, departureAt: seg.departureAt.toISOString(), stopOrder: seg.fromStop.stopOrder },
      to: { stationId: toStation._id.toString(), code: toStation.code, name: toStation.name, arrivalAt: seg.arrivalAt.toISOString(), stopOrder: seg.toStop.stopOrder },
      durationMinutes: seg.durationMinutes,
      status: occ.status,
    };
  }).filter((r): r is NonNullable<typeof r> => Boolean(r));

  results.sort((a, b) => {
    const dir = order === "desc" ? -1 : 1;
    if (sort === "arrival") return (new Date(a.to.arrivalAt).getTime() - new Date(b.to.arrivalAt).getTime()) * dir;
    if (sort === "duration") return (a.durationMinutes - b.durationMinutes) * dir;
    return (new Date(a.from.departureAt).getTime() - new Date(b.from.departureAt).getTime()) * dir;
  });

  const total = results.length;
  const paged = results.slice((page - 1) * limit, (page - 1) * limit + limit);
  res.json({ data: paged, meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } });
}));

// Public train details (safe)
searchRouter.get("/trains/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid train id" });
  const train = await TrainModel.findById(req.params.id).select("trainNumber name isActive");
  if (!train) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Train not found" });
  res.json({ data: train });
}));

// Public schedule details (safe)
searchRouter.get("/schedules/:id", asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid schedule id" });
  const schedule = await ScheduleModel.findById(req.params.id)
    .select("scheduleCode trainId routeId departureTime arrivalTime operatingDays status")
    .populate("trainId", "trainNumber name isActive")
    .populate("routeId", "code name stops isActive");
  if (!schedule) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Schedule not found" });
  res.json({ data: schedule });
}));

// Seat availability (SA1)
occurrencesRouter.get("/:occurrenceId/availability", validateQuery(availabilityQuerySchema), asyncHandler(async (req, res) => {
  const { fromStationId, toStationId } = req.query as unknown as { fromStationId: string; toStationId: string };
  const { occurrenceId } = req.params;
  if (!mongoose.isValidObjectId(occurrenceId)) throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid occurrence id" });

  type OccLean = { _id: mongoose.Types.ObjectId; scheduleId: mongoose.Types.ObjectId; trainId: mongoose.Types.ObjectId; routeId: mongoose.Types.ObjectId; journeyDate: string; status: string; departureAt: Date; arrivalAt: Date };
  const occurrence = await ServiceOccurrenceModel.findById(occurrenceId).lean<OccLean>();
  if (!occurrence) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Service occurrence not found" });
  if (occurrence.status !== "scheduled") throw new AppError({ statusCode: 422, code: "BUSINESS_RULE_VIOLATION", message: "Service occurrence is not available for booking" });

  const [route, fromStation, toStation, train] = await Promise.all([
    RouteModel.findById(occurrence.routeId).lean<RouteLean | null>(),
    StationModel.findById(fromStationId).select("code name"),
    StationModel.findById(toStationId).select("code name"),
    TrainModel.findById(occurrence.trainId).select("trainNumber name"),
  ]);
  if (!route) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Route not found" });
  if (!fromStation || !toStation) throw new AppError({ statusCode: 404, code: "NOT_FOUND", message: "Station not found" });

  const seg = computeSegmentTimes(new Date(occurrence.departureAt), route, fromStationId, toStationId);
  if (!seg || seg.fromStop.stopOrder >= seg.toStop.stopOrder) {
    throw new AppError({ statusCode: 400, code: "VALIDATION_ERROR", message: "Invalid origin/destination for this route" });
  }

  type SeatLean = { _id: mongoose.Types.ObjectId; coachCode: string; seatNumber: string; classCode: string };
  const seats = await SeatModel.find({ occurrenceId, isActive: true }).select("_id coachCode seatNumber classCode").lean<SeatLean[]>();
  const seatIds = seats.map((s) => s._id);

  // Active allocations: confirmed OR held with unexpired hold
  const now = new Date();
  type AllocLean = { seatId: mongoose.Types.ObjectId; status: "held" | "confirmed" | "released" | "expired" };
  const conflicting = await SeatAllocationModel.find({
    occurrenceId,
    seatId: { $in: seatIds },
    status: { $in: ["held", "confirmed"] },
    fromStopOrder: { $lt: seg.toStop.stopOrder },
    toStopOrder: { $gt: seg.fromStop.stopOrder },
    $or: [
      { status: "confirmed" },
      { status: "held", holdExpiresAt: { $gt: now } },
    ],
  }).select("seatId status").lean<AllocLean[]>();

  const blocked = new Set(conflicting.map((a) => a.seatId.toString()));

  const byCoach = new Map<string, { coachCode: string; classCode: string; seats: Array<{ seatId: string; seatNumber: string; status: "available" | "booked" | "held" }>; availableCount: number }>();
  for (const seat of seats) {
    const key = seat.coachCode;
    if (!byCoach.has(key)) byCoach.set(key, { coachCode: seat.coachCode, classCode: seat.classCode, seats: [], availableCount: 0 });
    const entry = byCoach.get(key)!;
    const isBlocked = blocked.has(seat._id.toString());
    const alloc = isBlocked ? conflicting.find((a) => a.seatId.toString() === seat._id.toString()) : null;
    const status = !isBlocked ? "available" : (alloc?.status === "held" ? "held" : "booked");
    if (!isBlocked) entry.availableCount += 1;
    entry.seats.push({ seatId: seat._id.toString(), seatNumber: seat.seatNumber, status });
  }

  const coaches = [...byCoach.values()].sort((a, b) => a.coachCode.localeCompare(b.coachCode));
  res.json({
    data: {
      occurrence: {
        occurrenceId: occurrence._id.toString(),
        journeyDate: occurrence.journeyDate,
        departureAt: new Date(occurrence.departureAt).toISOString(),
        arrivalAt: new Date(occurrence.arrivalAt).toISOString(),
        status: occurrence.status,
        train: train ? { id: (train as unknown as { _id: mongoose.Types.ObjectId })._id.toString(), trainNumber: (train as unknown as { trainNumber: string }).trainNumber, name: (train as unknown as { name: string }).name } : null,
      },
      segment: {
        from: { stationId: fromStation._id.toString(), code: fromStation.code, name: fromStation.name, stopOrder: seg.fromStop.stopOrder, departureAt: seg.departureAt.toISOString() },
        to: { stationId: toStation._id.toString(), code: toStation.code, name: toStation.name, stopOrder: seg.toStop.stopOrder, arrivalAt: seg.arrivalAt.toISOString() },
        durationMinutes: seg.durationMinutes,
      },
      coaches,
      summary: {
        totalSeats: seats.length,
        availableSeats: coaches.reduce((n, c) => n + c.availableCount, 0),
      },
    },
  });
}));

export { computeSegmentTimes, getStop };
