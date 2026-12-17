/**
 * Says by ear how near something is: single blips that come sooner and
 * sound higher the nearer it is, and a trill once the wearer is there.
 *
 * Pure (no NativeScript imports), so it runs under node tests.
 */
import { sweep, type Step } from "../sound-effects";
import { SHORTEST_GAP_MS, SLOWEST_GAP_MS } from "./bearing";

/** From here on (0 is far, 1 is here) the wearer is there. */
const HERE = 0.95;
const FAR_HZ = 1000;
const NEAR_HZ = 2600;
const BLIP_MS = 70;
const BLIP_STEPS = 4;
/** How much a blip rises while it sounds. */
const BLIP_RISE = 1.1;
const TRILL_HZ = [2400, 3000] as const;
const TRILL_NOTE_MS = 35;
const TRILL_TIMES = 4;
const DUTY = 50;

const HERE_SOUND: Step[] = Array.from({ length: TRILL_TIMES }, () => TRILL_HZ.map((freq) => ({ freq, duty: DUTY, ms: TRILL_NOTE_MS }))).flat();

function within(nearness: number): number {
  return Math.min(1, Math.max(0, nearness));
}

export function nearnessSound(nearness: number): Step[] {
  if (nearness >= HERE) return HERE_SOUND;
  // By ratio, so that each step nearer sounds like the same step up.
  const freq = FAR_HZ * (NEAR_HZ / FAR_HZ) ** within(nearness);
  return sweep(freq, freq * BLIP_RISE, BLIP_MS, BLIP_STEPS, DUTY);
}

/** How long after a blip the next one starts. */
export function nearnessSoundEveryMs(nearness: number): number {
  return Math.round(SLOWEST_GAP_MS + within(nearness) * (SHORTEST_GAP_MS - SLOWEST_GAP_MS));
}
