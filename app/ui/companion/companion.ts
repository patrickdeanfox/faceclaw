/**
 * The assistant's companion on the glasses: keeps its mood, has the screen
 * drawn again while it moves, and draws it at the bottom right of Halo's
 * dialog. poses.ts says how it moves, blob.ts how it looks.
 */
import type { GrayImage } from "../../graphics/image";
import { HALO_MARGIN } from "../halo/halo";
import { appViewportRect, minWindowHeight, minWindowTop } from "../shell/geometry";
import { drawCompanion } from "./blob";
import { poseAt, type CompanionMood } from "./poses";

const SIZE = 88;
/** Every picture goes to the glasses over Bluetooth, so it moves in few steps, and only while there is something to show. */
const STEP_MS = 200;
const MS_PER_S = 1000;
/** Moods that last go on moving; the others end in a still pose after this long. */
const MOVES_ON: readonly CompanionMood[] = ["thinking", "working"];
const SETTLED_MS = 2000;

export class Companion {
  private mood: CompanionMood | null = null;
  private since = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly requestRender: () => void) {}

  feel(mood: CompanionMood): void {
    if (mood === this.mood) return;
    this.mood = mood;
    this.since = Date.now();
    this.hold();
    this.timer = setInterval(() => {
      this.requestRender();
      if (!MOVES_ON.includes(mood) && Date.now() - this.since >= SETTLED_MS) this.hold();
    }, STEP_MS);
  }

  /** It leaves the screen. */
  stop(): void {
    this.hold();
    this.mood = null;
  }

  private hold(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  paint(image: GrayImage): void {
    if (!this.mood) return;
    const passed = Date.now() - this.since;
    const at = MOVES_ON.includes(this.mood) ? passed : Math.min(passed, SETTLED_MS);
    const band = appViewportRect("min");
    drawCompanion(image, band.x + band.width - HALO_MARGIN - SIZE, minWindowTop() + minWindowHeight() - SIZE, SIZE, poseAt(this.mood, at / MS_PER_S));
  }
}
