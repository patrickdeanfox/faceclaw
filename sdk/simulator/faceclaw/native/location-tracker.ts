/**
 * Browser twin of app/native/location-tracker.ts for the simulator: the
 * position set in the page's Location tab (world.ts), read on a timer. Keep
 * the exports in step with the phone file.
 */
import type { LocationTrackerCallbacks } from "../../../../app/native/location-types";
import { simWorld } from "../world";

export { type LocationTrackerCallbacks, type TrackedLocation } from "../../../../app/native/location-types";

/** Keep in sync with the default of LocationTracker.start in the phone file. */
const DEFAULT_INTERVAL_MS = 1000;

export class LocationTracker {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly callbacks: LocationTrackerCallbacks) {}

  isRunning(): boolean {
    return this.timer !== null;
  }

  start(intervalMs = DEFAULT_INTERVAL_MS): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      const fix = simWorld.location();
      if (fix) this.callbacks.onLocation(fix);
    }, intervalMs);
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}
