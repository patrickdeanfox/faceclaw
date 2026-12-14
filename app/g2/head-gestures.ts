/**
 * Head gestures from the glasses' accelerometer: a nod, two nods, or a tilt of
 * the head to a shoulder. Pure logic (no sensor access), so the tests load it
 * alone; head-gesture-input.ts feeds it readings and turns what it finds into
 * ring input.
 *
 * The sensor measures which way is up, so it sees the head's pitch (nodding)
 * and roll (tilting) but not a turn: a level left-right shake is invisible to
 * it (app/native/imu-types.ts). Hence no "shake".
 *
 * Every gesture is a quick lean away from where the head has been resting and
 * back. Leaning and staying (looking down at a phone, resting the head on a
 * hand) is no gesture: the rest level follows slowly, and a lean that lasts
 * too long becomes the new rest.
 *
 * The numbers below are first guesses, taken from the SDK page's nod detector
 * (apps/evenhub/sdk/shim.ts MOTION, which keeps its own copy). None has been
 * tuned on the glasses yet.
 */
import { imuPitchDegrees } from "../native/imu-types";

/** What the head did. A nod and a double nod are told apart by waiting, so a single nod arrives late. */
export type HeadGesture = "nod" | "double-nod" | "tilt-left" | "tilt-right";

const DEGREES_PER_RADIAN = 180 / Math.PI;
/** Weight of each new sample in the smoothed pitch and roll. */
const SMOOTHING = 0.3;
/** Weight of each new sample in the rest level, while no lean is under way. */
const REST_FOLLOW = 0.02;
/** A sample shorter than this (in g) is the firmware's empty stream, not a reading. */
const MIN_MAGNITUDE_G = 0.000001;

type LeanConfig = {
  /** How far from rest, in degrees, the head must lean for a gesture to begin. */
  startDegrees: number;
  /** Back within this many degrees of rest completes it. */
  returnDegrees: number;
  /** Leaning shorter than this is sensor noise. */
  minMs: number;
  /** Leaning longer than this is no gesture; the lean becomes the new rest. */
  maxMs: number;
  /** After a gesture, no new one of the same kind begins for this long. */
  restMs: number;
  /** Whether a lean either way counts (a tilt), or only below rest (a nod: the head dips). */
  eitherWay: boolean;
};

const NOD: LeanConfig = { startDegrees: 10, returnDegrees: 4, minMs: 120, maxMs: 1200, restMs: 150, eitherWay: false };
const TILT: LeanConfig = { startDegrees: 12, returnDegrees: 5, minMs: 120, maxMs: 1200, restMs: 400, eitherWay: true };
/** Two nods count as a double nod when the second finishes within this long of the first. */
const DOUBLE_NOD_WINDOW_MS = 700;

const BELOW_REST = -1;
const ABOVE_REST = 1;
const NOT_LEANING = 0;
type Lean = typeof BELOW_REST | typeof ABOVE_REST | typeof NOT_LEANING;

/** One signal (pitch or roll) and its quick leans away from rest and back. */
class LeanTracker {
  private rest: number | null = null;
  private direction: Lean = NOT_LEANING;
  private startedAt = 0;
  private finishedAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly config: LeanConfig) {}

  /** Whether a lean is under way. */
  get leaning(): boolean {
    return this.direction !== NOT_LEANING;
  }

  reset(): void {
    this.rest = null;
    this.direction = NOT_LEANING;
    this.finishedAt = Number.NEGATIVE_INFINITY;
  }

  /** The next smoothed value. Returns the direction of a lean that has just finished, else 0. */
  step(value: number, nowMs: number): Lean {
    const config = this.config;
    if (this.rest === null) {
      this.rest = value;
      return NOT_LEANING;
    }
    const away = value - this.rest;
    if (this.direction === NOT_LEANING) {
      const direction = away <= -config.startDegrees ? BELOW_REST : config.eitherWay && away >= config.startDegrees ? ABOVE_REST : NOT_LEANING;
      if (direction !== NOT_LEANING && nowMs - this.finishedAt >= config.restMs) {
        this.direction = direction;
        this.startedAt = nowMs;
      } else if (!config.eitherWay && away >= config.startDegrees) {
        // Far above a rest that was set while the head looked down: the head
        // is back up, so rest here now instead of creeping up to it.
        this.rest = value;
      } else {
        this.rest += REST_FOLLOW * (value - this.rest);
      }
      return NOT_LEANING;
    }
    if (nowMs - this.startedAt > config.maxMs) {
      this.direction = NOT_LEANING;
      this.rest = value;
      return NOT_LEANING;
    }
    if (this.direction * away > config.returnDegrees) return NOT_LEANING;
    const finished = this.direction;
    const held = nowMs - this.startedAt;
    this.direction = NOT_LEANING;
    if (held < config.minMs) return NOT_LEANING;
    this.finishedAt = nowMs;
    return finished;
  }
}

export class HeadGestureDetector {
  private pitch: number | null = null;
  private roll: number | null = null;
  private readonly nod = new LeanTracker(NOD);
  private readonly tilt = new LeanTracker(TILT);
  /** When a nod finished that may be the first of two; null when none waits. */
  private firstNodAt: number | null = null;

  /** Forget everything: the stream restarted, or the gestures were switched off. */
  reset(): void {
    this.pitch = null;
    this.roll = null;
    this.nod.reset();
    this.tilt.reset();
    this.firstNodAt = null;
  }

  /** The next accelerometer reading (frame in app/native/imu-types.ts); the gesture it completes, if any. */
  sample(reading: { x: number; y: number; z: number }, nowMs: number): HeadGesture | null {
    if (!(Math.hypot(reading.x, reading.y, reading.z) > MIN_MAGNITUDE_G)) return null;
    // Positive roll: the head tilted to the wearer's right.
    const roll = Math.atan2(reading.y, reading.z) * DEGREES_PER_RADIAN;
    this.pitch = this.pitch === null ? imuPitchDegrees(reading) : this.pitch + SMOOTHING * (imuPitchDegrees(reading) - this.pitch);
    this.roll = this.roll === null ? roll : this.roll + SMOOTHING * (roll - this.roll);
    const single = this.settle(nowMs);
    // One kind of lean at a time: a nod under way blocks a tilt, and the reverse.
    const nodded = this.tilt.leaning ? NOT_LEANING : this.nod.step(this.pitch, nowMs);
    const tilted = this.nod.leaning || nodded !== NOT_LEANING ? NOT_LEANING : this.tilt.step(this.roll, nowMs);
    if (nodded !== NOT_LEANING) {
      if (single === null && this.firstNodAt !== null) {
        this.firstNodAt = null;
        return "double-nod";
      }
      this.firstNodAt = nowMs;
      return single;
    }
    if (tilted !== NOT_LEANING) return tilted === ABOVE_REST ? "tilt-right" : "tilt-left";
    return single;
  }

  /**
   * A nod whose wait for a second one has run out: the gesture, once. Also
   * called on a timer, so a sensor that reports only on change cannot hold a
   * single nod back.
   */
  settle(nowMs: number): HeadGesture | null {
    if (this.firstNodAt === null || nowMs - this.firstNodAt <= DOUBLE_NOD_WINDOW_MS) return null;
    this.firstNodAt = null;
    return "nod";
  }
}
