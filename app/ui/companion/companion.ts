/**
 * The companion on the glasses: keeps its mood, has the screen drawn again
 * while it moves, and draws it where it is asked to. The shell's dialogs and
 * the apps that listen, think or ring each keep one. poses.ts says how it
 * moves, blob.ts how it looks.
 */
import type { GrayImage } from "../../graphics/image";
import { assistantCompanionSetting } from "../dashboard-settings";
import { haloStyle } from "../halo/halo";
import { drawCompanion } from "./blob";
import { movesForMs, poseAt, type CompanionMood } from "./poses";

/** Every picture goes to the glasses over Bluetooth, so it moves in few steps, and only while there is something to show. */
const STEP_MS = 200;
const MS_PER_S = 1000;

/** Whether the wearer keeps one. It is part of Halo's look: the boxed one has no room. */
export function companionKept(): boolean {
  return assistantCompanionSetting.get() && haloStyle();
}

export class Companion {
  private mood: CompanionMood | null = null;
  private since = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly requestRender: () => void) {}

  /**
   * Show a mood from now on, if the wearer keeps a companion; the mood it is
   * already in goes on.
   */
  feel(mood: CompanionMood): void {
    if (!companionKept()) {
      this.stop();
      return;
    }
    if (mood === this.mood) return;
    this.mood = mood;
    this.since = Date.now();
    this.hold();
    this.timer = setInterval(() => {
      this.requestRender();
      if (Date.now() - this.since >= movesForMs(mood)) this.hold();
    }, STEP_MS);
  }

  /** It leaves the screen. */
  stop(): void {
    this.hold();
    this.mood = null;
  }

  /** Whether there is one to draw. */
  get shown(): boolean {
    return this.mood !== null;
  }

  private hold(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** Draw it into the `size` by `size` square at (x, y). */
  paint(image: GrayImage, x: number, y: number, size: number): void {
    if (!this.mood) return;
    const at = Math.min(Date.now() - this.since, movesForMs(this.mood));
    drawCompanion(image, x, y, size, poseAt(this.mood, at / MS_PER_S));
  }
}
