/**
 * Browser twin of app/native/imu.ts for the simulator: the head tilt comes
 * from the page's Motion tab (world.ts) at a steady pace instead of from the
 * glasses. Keep the exports in step with the phone file.
 */
import type { ImuReading } from "../../../../app/native/imu-types";
import { simWorld } from "../world";

export * from "../../../../app/native/imu-types";

/** Milliseconds between readings. A guess: the glasses' real report rate is unmeasured. Keep in sync with MOTION_SAMPLE_MS in template.html. */
const SAMPLE_MS = 50;
/** The `source` of a reading from the glasses themselves (imuSourceLabel in imu-types.ts). */
const SOURCE_DEVICE = 0;

const listeners = new Set<(reading: ImuReading) => void>();
let timer: ReturnType<typeof setInterval> | null = null;

export function setImuReportEnabled(enable: boolean, _reportFreq: number): void {
  if (timer !== null) clearInterval(timer);
  timer = enable
    ? setInterval(() => {
        const reading = { ...simWorld.gravity(), source: SOURCE_DEVICE };
        for (const listener of Array.from(listeners)) listener(reading);
      }, SAMPLE_MS)
    : null;
  simWorld.onMotionWanted(enable);
  simWorld.note(enable ? "motion stream on" : "motion stream off");
}

export function addImuListener(listener: (reading: ImuReading) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
