/**
 * Turns a reading that keeps changing into beeps at the right moments. Used
 * by the heading guide (heading-guide.ts) and by one-file apps
 * (apps/evenhub/sdk/host.ts).
 *
 * Pure (no NativeScript imports), so it runs under node tests and in the
 * SDK simulator.
 */
import type { Step } from "../sound-effects";
import { degreesOff, ON_TARGET_SOUND, SHORTEST_GAP_MS, TURN_SOUNDS, turnFor, turnSoundEveryMs, type Turn } from "./bearing";
import { nearnessSound, nearnessSoundEveryMs } from "./nearness";

/**
 * "bearing": the reading is how far the wearer faces from the target in
 * degrees, minus when left of it. "nearness": how near it is, 0 far to 1 here.
 */
export const GUIDE_KINDS = ["bearing", "nearness"] as const;
export type GuideKind = (typeof GUIDE_KINDS)[number];

const CHECK_MS = 100;
/** A reading older than this says nothing about now. */
const STALE_MS = 3000;

export class GuideVoice {
  private reading: number | null = null;
  private readAt = 0;
  private nextSoundAt = 0;
  private lastSoundAt = 0;
  private turnNow: Turn | null = null;
  private readonly timer: ReturnType<typeof setInterval>;

  /** Beeps through `play` until stop(), whenever there is a fresh reading that asks for it. */
  constructor(private readonly kind: GuideKind, private readonly play: (steps: Step[]) => void) {
    this.timer = setInterval(() => this.check(), CHECK_MS);
  }

  /** Which way a bearing says to turn; null without a reading. */
  get turn(): Turn | null {
    return this.turnNow;
  }

  /** The newest reading, or null while there is none to trust. */
  set(reading: number | null): void {
    this.reading = reading === null || this.kind === "nearness" ? reading : degreesOff(reading, 0);
    this.readAt = Date.now();
    if (this.kind === "bearing") this.setTurn(this.reading === null ? null : turnFor(this.reading, this.turnNow));
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private setTurn(turn: Turn | null): void {
    const before = this.turnNow;
    if (turn === before) return;
    this.turnNow = turn;
    // Not when it starts on target: silence says that already.
    if (turn === "none" && before !== null) this.sound(ON_TARGET_SOUND);
    // Turned past it: say so as soon as the glasses take another sound.
    this.nextSoundAt = Math.min(this.nextSoundAt, this.lastSoundAt + SHORTEST_GAP_MS);
  }

  private check(): void {
    const now = Date.now();
    if (this.reading === null || now - this.readAt > STALE_MS || now < this.nextSoundAt) return;
    if (this.kind === "nearness") {
      this.nextSoundAt = now + nearnessSoundEveryMs(this.reading);
      this.sound(nearnessSound(this.reading));
    } else if (this.turnNow === "left" || this.turnNow === "right") {
      this.nextSoundAt = now + turnSoundEveryMs(this.reading);
      this.sound(TURN_SOUNDS[this.turnNow]);
    }
  }

  private sound(steps: Step[]): void {
    this.lastSoundAt = Date.now();
    this.play(steps);
  }
}
