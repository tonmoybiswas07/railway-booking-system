export type RouteStopLike = {
  stationId: { toString(): string } | string;
  stopOrder: number;
  arrivalOffsetMinutes?: number | null;
  departureOffsetMinutes?: number | null;
  dayOffset?: number;
};

export type RouteLike = {
  _id?: unknown;
  code?: string;
  name?: string;
  isActive?: boolean;
  stops: RouteStopLike[];
};

function minutesToMs(min: number) {
  return min * 60 * 1000;
}

export function getStop(route: RouteLike, stationId: string) {
  return route.stops.find((s) => s.stationId.toString() === stationId);
}

/**
 * Compute segment departure/arrival timestamps from the occurrence origin
 * departure plus route stop offsets. Shared by search and passenger views.
 */
export function computeSegmentTimes(
  occDepartureAt: Date,
  route: RouteLike,
  fromId: string,
  toId: string,
) {
  const fromStop = getStop(route, fromId);
  const toStop = getStop(route, toId);
  if (!fromStop || !toStop) return null;

  const fromOffset =
    (fromStop.departureOffsetMinutes ?? fromStop.arrivalOffsetMinutes ?? 0) +
    (fromStop.dayOffset ?? 0) * 1440;
  const toOffset =
    (toStop.arrivalOffsetMinutes ?? toStop.departureOffsetMinutes ?? 0) +
    (toStop.dayOffset ?? 0) * 1440;

  const departureAt = new Date(occDepartureAt.getTime() + minutesToMs(fromOffset));
  const arrivalAt = new Date(occDepartureAt.getTime() + minutesToMs(toOffset));

  return {
    fromStop,
    toStop,
    departureAt,
    arrivalAt,
    durationMinutes: Math.max(0, Math.round((arrivalAt.getTime() - departureAt.getTime()) / 60000)),
  };
}
