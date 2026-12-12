/**
 * Browser twin of app/native/location.ts for the simulator: one reading of
 * the position set in the page's Location tab (world.ts). Keep the exports
 * in step with the phone file.
 */
import type { CurrentLocation } from "../../../../app/native/location-types";
import { simWorld } from "../world";

export { type CurrentLocation } from "../../../../app/native/location-types";

export function getCurrentLocation(): Promise<CurrentLocation> {
  const fix = simWorld.location();
  if (!fix) return Promise.reject(new Error("The phone has no position."));
  return Promise.resolve({ latitude: fix.latitude, longitude: fix.longitude, accuracyMeters: fix.accuracyMeters, timestampMs: fix.timestampMs });
}
