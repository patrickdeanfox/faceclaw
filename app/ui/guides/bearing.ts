/**
 * Says by ear which way to turn: low falling pairs for left, high rising
 * pairs for right, sooner after one another the further there is to turn,
 * and nothing at all while the wearer faces the target.
 *
 * Pure (no NativeScript imports), so it runs under node tests.
 */
import { sweep, type Step } from "../sound-effects";

export type Turn = "left" | "right" | "none";

/** Facing this close to the target is on it; leaving it takes a little more, so that it does not flicker at the edge. */
const ON_TARGET_DEGREES = 10;
const OFF_TARGET_DEGREES = 15;
/** Time between pairs just off the target, and from FAR_DEGREES on. The glasses take two sounds a second at most. */
export const SLOWEST_GAP_MS = 1600;
export const SHORTEST_GAP_MS = 600;
const FAR_DEGREES = 90;

/** With the target behind, either way round will do: keep to the one said before. */
const BEHIND_DEGREES = 160;

const FULL_TURN = 360;
const BLIP_MS = 60;
const BLIP_STEPS = 5;
const PAUSE: Step = { freq: 1, duty: 0, ms: 50 };
const DUTY = 50;

function pair(from: number, to: number): Step[] {
  const blip = sweep(from, to, BLIP_MS, BLIP_STEPS, DUTY);
  return [...blip, PAUSE, ...blip];
}

export const TURN_SOUNDS: Record<Exclude<Turn, "none">, Step[]> = { left: pair(1250, 900), right: pair(2100, 2900) };
/** Back on target: two even notes. */
export const ON_TARGET_SOUND: Step[] = [{ freq: 1760, duty: DUTY, ms: 60 }, PAUSE, { freq: 1760, duty: DUTY, ms: 120 }];

/** How far the wearer faces from the target, the short way round: minus when left of it. From -180 up to 180. */
export function degreesOff(heading: number, target: number): number {
  const off = (((heading - target) % FULL_TURN) + FULL_TURN) % FULL_TURN;
  return off > FULL_TURN / 2 ? off - FULL_TURN : off;
}

/** Which way to turn, given which way it was a moment ago. Facing left of the target means turning right. */
export function turnFor(off: number, before: Turn | null): Turn {
  if (Math.abs(off) <= (before === "none" ? OFF_TARGET_DEGREES : ON_TARGET_DEGREES)) return "none";
  if (Math.abs(off) >= BEHIND_DEGREES && (before === "left" || before === "right")) return before;
  return off < 0 ? "right" : "left";
}

/** How long after a pair the next one starts. */
export function turnSoundEveryMs(off: number): number {
  const far = Math.min(1, Math.max(0, (Math.abs(off) - ON_TARGET_DEGREES) / (FAR_DEGREES - ON_TARGET_DEGREES)));
  return Math.round(SLOWEST_GAP_MS + far * (SHORTEST_GAP_MS - SLOWEST_GAP_MS));
}
