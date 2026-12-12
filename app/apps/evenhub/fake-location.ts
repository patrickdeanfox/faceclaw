/**
 * A made-up place or route that stands in for the phone's GPS, so a location
 * app can be tried at a desk. One line of text describes it:
 *
 *   ""                                  off: the real GPS is used
 *   "51.5007, -0.1246"                  a fixed place (latitude, longitude)
 *   "51.5007,-0.1246; 51.5033,-0.1195"  a route, walked from the first point to the last
 *   "speed 5; 51.5007,-0.1246; ..."     the same at 5 meters per second
 *   "<gpx>...</gpx>"                    a route from a GPX file's track, route or way points
 *
 * The phone reads the text from Developer > Fake location (session.ts); the
 * SDK simulator (sdk/simulator/template.html) builds it from its Location tab.
 * No platform imports here: the simulator compiles this file into its page.
 */
import type { TrackedLocation } from "../../native/location-types";

export const FAKE_LOCATION = {
  /** A walking pace, used when the text names no speed. */
  defaultSpeedMps: 1.4,
  maxSpeedMps: 300,
  /** What a good outdoor GPS fix reports. */
  accuracyMeters: 5,
  maxPoints: 5000,
} as const;

const EARTH_RADIUS_METERS = 6371000;
const RADIANS_PER_DEGREE = Math.PI / 180;
const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;
const FULL_TURN_DEGREES = 360;
const MS_PER_SECOND = 1000;
const METERS_PER_KM = 1000;
const COORDINATE_DIGITS = 5;

export type FakePoint = { latitude: number; longitude: number };

export type FakeLocationPlan =
  | { kind: "off" }
  | { kind: "place"; point: FakePoint }
  | { kind: "route"; points: FakePoint[]; speedMps: number; lengthMeters: number }
  | { kind: "error"; message: string };

function point(latitudeText: string, longitudeText: string): FakePoint | null {
  const latitude = Number(latitudeText);
  const longitude = Number(longitudeText);
  if (latitudeText.trim() === "" || longitudeText.trim() === "") return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > MAX_LATITUDE || Math.abs(longitude) > MAX_LONGITUDE) return null;
  return { latitude, longitude };
}

/** Meters between two points along the ground (haversine). */
export function metersBetween(a: FakePoint, b: FakePoint): number {
  const lat1 = a.latitude * RADIANS_PER_DEGREE;
  const lat2 = b.latitude * RADIANS_PER_DEGREE;
  const dLat = lat2 - lat1;
  const dLon = (b.longitude - a.longitude) * RADIANS_PER_DEGREE;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Degrees clockwise from north when heading from a to b. */
export function bearingBetween(a: FakePoint, b: FakePoint): number {
  const lat1 = a.latitude * RADIANS_PER_DEGREE;
  const lat2 = b.latitude * RADIANS_PER_DEGREE;
  const dLon = (b.longitude - a.longitude) * RADIANS_PER_DEGREE;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (Math.atan2(y, x) / RADIANS_PER_DEGREE + FULL_TURN_DEGREES) % FULL_TURN_DEGREES;
}

function gpxPoints(text: string): FakePoint[] | string {
  const points: FakePoint[] = [];
  for (const tag of text.match(/<(?:trkpt|rtept|wpt)\b[^>]*>/gi) ?? []) {
    const latitude = /\blat\s*=\s*["']([^"']*)["']/i.exec(tag);
    const longitude = /\blon\s*=\s*["']([^"']*)["']/i.exec(tag);
    const parsed = latitude && longitude ? point(latitude[1], longitude[1]) : null;
    if (!parsed) return `GPX point ${points.length + 1} has no usable lat and lon.`;
    points.push(parsed);
  }
  return points.length ? points : "No trkpt, rtept or wpt points in the GPX text.";
}

function listedPoints(items: string[]): FakePoint[] | string {
  const points: FakePoint[] = [];
  for (const item of items) {
    const parts = item.split(/[\s,]+/).filter(Boolean);
    const parsed = parts.length === 2 ? point(parts[0], parts[1]) : null;
    if (!parsed) return `"${item}" is not a latitude and a longitude.`;
    points.push(parsed);
  }
  return points;
}

/** Read the one-line description at the top of this file. */
export function parseFakeLocation(text: string): FakeLocationPlan {
  let rest = (text ?? "").trim();
  if (!rest) return { kind: "off" };
  let speedMps: number = FAKE_LOCATION.defaultSpeedMps;
  const speed = /^speed\s*=?\s*([0-9.]+)\s*;?/i.exec(rest);
  if (speed) {
    speedMps = Number(speed[1]);
    if (!(speedMps > 0) || speedMps > FAKE_LOCATION.maxSpeedMps) {
      return { kind: "error", message: `Speed must be above 0 and at most ${FAKE_LOCATION.maxSpeedMps} m/s.` };
    }
    rest = rest.slice(speed[0].length).trim();
  }
  const points = rest.includes("<")
    ? gpxPoints(rest)
    : listedPoints(rest.split(";").map((item) => item.trim()).filter(Boolean));
  if (typeof points === "string") return { kind: "error", message: points };
  if (points.length === 0) return { kind: "error", message: "No points given." };
  if (points.length > FAKE_LOCATION.maxPoints) {
    return { kind: "error", message: `A route can have at most ${FAKE_LOCATION.maxPoints} points.` };
  }
  if (points.length === 1) return { kind: "place", point: points[0] };
  let lengthMeters = 0;
  for (let i = 1; i < points.length; i++) lengthMeters += metersBetween(points[i - 1], points[i]);
  return { kind: "route", points, speedMps, lengthMeters };
}

function still(at: FakePoint, nowMs: number): TrackedLocation {
  return {
    latitude: at.latitude,
    longitude: at.longitude,
    accuracyMeters: FAKE_LOCATION.accuracyMeters,
    bearingDeg: null,
    speedMps: 0,
    timestampMs: nowMs,
  };
}

/**
 * The fix a plan gives after elapsedMs on it, or null when the plan is off or
 * in error. A route is walked once at its speed and then stays at its end.
 */
export function fakeFixAt(plan: FakeLocationPlan, elapsedMs: number, nowMs: number): TrackedLocation | null {
  if (plan.kind === "place") return still(plan.point, nowMs);
  if (plan.kind !== "route") return null;
  let left = (plan.speedMps * Math.max(0, elapsedMs)) / MS_PER_SECOND;
  for (let i = 1; i < plan.points.length; i++) {
    const from = plan.points[i - 1];
    const to = plan.points[i];
    const length = metersBetween(from, to);
    if (left < length) {
      const part = left / length;
      return {
        latitude: from.latitude + (to.latitude - from.latitude) * part,
        longitude: from.longitude + (to.longitude - from.longitude) * part,
        accuracyMeters: FAKE_LOCATION.accuracyMeters,
        bearingDeg: bearingBetween(from, to),
        speedMps: plan.speedMps,
        timestampMs: nowMs,
      };
    }
    left -= length;
  }
  return still(plan.points[plan.points.length - 1], nowMs);
}

/** One line for the developer: what the text means, or what is wrong with it. */
export function describeFakeLocation(plan: FakeLocationPlan): string {
  switch (plan.kind) {
    case "off":
      return "Off: the real GPS is used.";
    case "place":
      return `Fixed place ${plan.point.latitude.toFixed(COORDINATE_DIGITS)}, ${plan.point.longitude.toFixed(COORDINATE_DIGITS)}.`;
    case "route":
      return `Route: ${plan.points.length} points, ${(plan.lengthMeters / METERS_PER_KM).toFixed(2)} km at ${plan.speedMps} m/s.`;
    case "error":
      return plan.message;
  }
}

/**
 * Keeps one description's plan and the moment its route began, so every
 * reader of the same text is at the same point along it. Changing the text
 * starts the new route from its first point.
 */
export class FakeLocationSource {
  private text = "";
  private plan: FakeLocationPlan = { kind: "off" };
  private startedAtMs = 0;

  /** The fix for this text now, or null when it is off or cannot be read. */
  fix(text: string, nowMs: number): TrackedLocation | null {
    const trimmed = (text ?? "").trim();
    if (trimmed !== this.text) {
      this.text = trimmed;
      this.plan = parseFakeLocation(trimmed);
      this.startedAtMs = nowMs;
    }
    return fakeFixAt(this.plan, nowMs - this.startedAtMs, nowMs);
  }
}
