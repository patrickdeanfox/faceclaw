import { menuAnimationDurationMs } from "../../ui/menu-animation-pref";

/**
 * Movement in the Home app. Every picture goes to the glasses over
 * Bluetooth, so nothing moves for ever: a level glides to its new place, a
 * fan turns for a few seconds after it is switched on or comes into view, and
 * then the screen rests. How fast, or not at all, is the Menu animation
 * setting.
 *
 * What moves is named by a key and asked for at every paint; while any of it
 * is under way the window is drawn again.
 */

/** From one picture to the next. */
const STEP_MS = 80;
const GLIDE_MS = 320;

/** Marks for `since`: an action worked, or did not. */
export const doneKey = (id: string): string => `done:${id}`;
export const failedKey = (id: string): string => `failed:${id}`;

type Glide = { from: number; to: number; startedAt: number };

/** Quick at first, 0 to 1. */
function eased(part: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, part)), 3);
}

export class HomeMotion {
  private readonly glides = new Map<string, Glide>();
  /** When each became active, or came into view. */
  private readonly loops = new Map<string, number>();
  private readonly marks = new Map<string, number>();
  private until = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly requestRender: () => void) {}

  /** Where `key` is on its way to `value`. The first time it is simply there. */
  glide(key: string, value: number): number {
    const now = Date.now(), ms = menuAnimationDurationMs(GLIDE_MS);
    const known = this.glides.get(key);
    const at = known ? this.along(known, now, ms) : value;
    if (!known || known.to !== value) this.glides.set(key, { from: at, to: value, startedAt: now });
    const glide = this.glides.get(key)!;
    if (glide.from !== glide.to && now - glide.startedAt < ms) this.keepDrawing(glide.startedAt + ms);
    return this.along(glide, now, ms);
  }

  /**
   * How far `key` is through its present round, 0 to 1, while it goes round:
   * for `forMs` from when it became `active` or came into view. Null at rest.
   */
  loop(key: string, active: boolean, roundMs: number, forMs: number): number | null {
    const now = Date.now(), round = menuAnimationDurationMs(roundMs);
    if (!active || !round) {
      this.loops.delete(key);
      return null;
    }
    const since = this.loops.get(key) ?? now;
    this.loops.set(key, since);
    if (now - since >= forMs) return null;
    this.keepDrawing(since + forMs);
    return ((now - since) % round) / round;
  }

  /** Another page is shown: what goes round on it does so from now. */
  arrive(): void {
    this.loops.clear();
  }

  /** Something happened to `key` just now; `since` then tells how far along showing that is. */
  mark(key: string): void {
    this.marks.set(key, Date.now());
    this.requestRender();
  }

  /** 0 to 1 over the `ms` after `mark`, whatever the speed of animations; null before and after. */
  since(key: string, ms: number): number | null {
    const at = this.marks.get(key);
    if (at === undefined) return null;
    const part = (Date.now() - at) / ms;
    if (part >= 1) {
      this.marks.delete(key);
      return null;
    }
    this.keepDrawing(at + ms);
    return part;
  }

  /** The window is out of sight: nothing is drawn until it is back. */
  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.until = 0;
  }

  private along(glide: Glide, now: number, ms: number): number {
    return ms ? glide.from + (glide.to - glide.from) * eased((now - glide.startedAt) / ms) : glide.to;
  }

  /** The picture after the last shows everything at rest. */
  private keepDrawing(until: number): void {
    this.until = Math.max(this.until, until);
    this.timer ??= setInterval(() => {
      if (Date.now() >= this.until) this.stop();
      this.requestRender();
    }, STEP_MS);
  }
}
