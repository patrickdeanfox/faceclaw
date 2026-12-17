/**
 * Browser twin of app/native/compass.ts for the simulator: the heading comes
 * from the page's heading slider (world.ts). Keep the exports in step with
 * the phone file.
 */
import { COMPASS_CHANGED, type CompassEvent } from "../../../../app/native/compass-types";
import { simWorld } from "../world";

export * from "../../../../app/native/compass-types";

/** Milliseconds between heading reports while anything wants the compass. */
const REPORT_MS = 200;

const listeners = new Set<(event: CompassEvent) => void>();
const owners = new Set<string>();
let timer: ReturnType<typeof setInterval> | null = null;

export function setCompassEnabled(enabled: boolean, owner = "compass"): void {
  if (enabled) owners.add(owner);
  else owners.delete(owner);
  if (owners.size > 0 && timer === null) {
    timer = setInterval(() => {
      const event = { command: COMPASS_CHANGED, headingDegrees: simWorld.heading() };
      for (const listener of Array.from(listeners)) listener(event);
    }, REPORT_MS);
  } else if (owners.size === 0 && timer !== null) {
    clearInterval(timer);
    timer = null;
  }
}

/** Nothing to reset: the simulator's compass is always calibrated. */
export function resetCompassCalibration(): void {}

export function addCompassListener(listener: (event: CompassEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
