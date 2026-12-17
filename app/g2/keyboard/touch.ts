/**
 * A remote that presents itself as a touchscreen, as the rest of the
 * keyboard support sees it. The small Bluetooth rings sold for turning pages
 * and videos do this: a swipe of the ring is a finger drawn over the screen,
 * and a button press is a tap on a fixed spot. Each finger lift becomes one
 * key ("TouchSwipeUp", "TouchTap", ...), so it gets a default meaning and
 * custom keybindings like any key (bindings.ts).
 * No platform imports: this runs under node in the tests.
 */
import type { HidTouchSample } from "./hid";

/** The keys a lifted finger arrives as. */
export type TouchKey =
  | "TouchSwipeUp"
  | "TouchSwipeDown"
  | "TouchSwipeLeft"
  | "TouchSwipeRight"
  | "TouchTap"
  | "TouchTapLow";

/** A finger that moved this far (a fraction of the surface) on one axis swiped; less, it tapped. */
export const TOUCH_SWIPE_FRACTION = 0.1;
/** A tap that lands below this (a fraction of the surface's height) is a low tap; such rings tap there for their second button. */
export const TOUCH_LOW_FRACTION = 0.65;

export type TouchInputHost = {
  /** One lift of the finger, as a key with no "held" (see KeyTranslator.pulse). */
  pulse(key: TouchKey): void;
};

export class TouchInput {
  /** Where the finger came down, while it is down. */
  private start: HidTouchSample | null = null;

  constructor(private readonly host: TouchInputHost) {}

  /** One report from the touch surface (see KeyboardClientEvents.touch). */
  handle(sample: HidTouchSample): void {
    if (sample.touching) {
      this.start ??= sample;
      return;
    }
    const start = this.start;
    if (!start) return;
    this.start = null;
    this.host.pulse(touchKey(sample.x - start.x, sample.y - start.y, sample.y));
  }

  /** The keyboard went away: a finger still down is forgotten, and nobody is told. */
  reset(): void {
    this.start = null;
  }
}

/** What a finger that moved by (dx, dy) and lifted at height `y` did. */
export function touchKey(dx: number, dy: number, y: number): TouchKey {
  if (Math.max(Math.abs(dx), Math.abs(dy)) >= TOUCH_SWIPE_FRACTION) {
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "TouchSwipeRight" : "TouchSwipeLeft";
    return dy > 0 ? "TouchSwipeDown" : "TouchSwipeUp";
  }
  return y > TOUCH_LOW_FRACTION ? "TouchTapLow" : "TouchTap";
}
