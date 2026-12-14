/**
 * What the wearer means, apart from how they said it. Halo is voice first,
 * then motion and the ring: one intent ("accept") can come from a tap, a
 * nod or the word "yes". Screens name intents, never gestures, so the hint
 * line and the input mapping stay in one place here; adding a way of input
 * (head gestures) changes this file and every hint follows.
 */
import type { InputEvent } from "../gestures";

/** The intents a Halo screen can act on. */
export type HaloIntent =
  /** Move one stop or one row (the wheel turns, the list moves). */
  | "move"
  /** Choose, open, accept. */
  | "accept"
  /** Go back, dismiss, decline. */
  | "back"
  /** Talk: voice input. */
  | "talk"
  /** The context menu: this app's actions beside System. */
  | "menu"
  /** Sleep the display. */
  | "sleep";

/** How each intent is done with the ring today, as the hint names it. */
const RING_GESTURES: Record<HaloIntent, string> = {
  move: "Swipe",
  accept: "Tap",
  back: "Double tap",
  talk: "Hold",
  menu: "Tap and hold",
  sleep: "Double tap",
};

/**
 * Head gestures, for when the glasses' motion sensor drives Halo (Settings >
 * Gestures > Head gestures, app/g2/head-gesture-input.ts): a nod is a tap, two
 * nods a double tap, a tilt of the head to a shoulder a swipe. There is no
 * shake: the sensor measures tilt, so it cannot see a turn.
 */
const HEAD_GESTURES: Partial<Record<HaloIntent, string>> = {
  move: "tilt",
  accept: "nod",
  back: "double nod",
  sleep: "double nod",
};

/**
 * The longest hint line that fits beside the wheel: 472 px of 6 px Terminus
 * characters. A line that gets longer with head words falls back to the ring's.
 */
const HINT_MAX_CHARS = 78;

/** Whether head gestures are on, set by halo.ts, which reads the setting. */
let headGesturesReader: () => boolean = () => false;
export function setHeadGestureReader(reader: () => boolean): void {
  headGesturesReader = reader;
}

/** One hint item: an intent and the verb for what it does here ("open"; "for menu" keeps its own preposition). */
export type HaloHintItem = readonly [HaloIntent, string];

/**
 * The hint line for a screen: each intent's gesture and what it does here,
 * joined with " · ": "Swipe to turn · Tap to open · Hold to talk". While
 * head gestures are on (`head`), gestures that have a head equivalent name
 * both ("Tap or nod to open"), unless that line would not fit (HINT_MAX_CHARS).
 */
export function haloHint(items: readonly HaloHintItem[], head = headGesturesReader()): string {
  const line = hintLine(items, head);
  return head && line.length > HINT_MAX_CHARS ? hintLine(items, false) : line;
}

function hintLine(items: readonly HaloHintItem[], head: boolean): string {
  return items.map(([intent, verb]) => {
    const ring = RING_GESTURES[intent];
    const headGesture = head ? HEAD_GESTURES[intent] : undefined;
    const phrase = verb.startsWith("for ") ? verb : `to ${verb}`;
    return `${headGesture ? `${ring} or ${headGesture}` : ring} ${phrase}`;
  }).join(" · ");
}

/**
 * The ring gestures' hint glyphs (gestures.ts GESTURE_*) as Halo's words.
 * Keep in sync with those constants; gestures.ts cannot be imported here at
 * run time (it imports this module).
 */
const GLYPH_WORDS: Record<string, { gesture: string; head?: string; menu?: boolean }> = {
  "\u25cf": { gesture: "Tap", head: HEAD_GESTURES.accept },
  "\u25cf\u25cf": { gesture: "Double tap", head: HEAD_GESTURES.back },
  "\u25b2\u25bc": { gesture: "Swipe", head: HEAD_GESTURES.move },
  "\u25b2": { gesture: "Swipe up" },
  "\u25bc": { gesture: "Swipe down" },
  "\u2014": { gesture: "Hold" },
  "\u25cf\u2014": { gesture: "Tap and hold", menu: true },
  "\u25cf / \u25cf\u25cf": { gesture: "Tap or double tap" },
};
/** Actions that read better with their own words than "to <action>". */
const ACTION_WORDS: Record<string, string> = {
  back: "go back", done: "finish", size: "change the size", duration: "set the duration", gamma: "change gamma",
  menu: "open the menu", "hold to talk": "talk", "+2": "turn up", "-2": "turn down", move: "move", rotate: "rotate", pick: "pick", row: "move", power: "set the power",
};

/**
 * A glyph hint line (gestures.ts gestureHints pairs, "● save") in Halo's
 * words: "Tap to save · Double tap to go back"; with head gestures on, "Tap or
 * nod to save". The context-menu gesture names what it opens ("Tap and hold
 * for options").
 */
export function haloGlyphHint(pairs: ReadonlyArray<readonly [string, string]>): string {
  const head = headGesturesReader();
  const line = glyphLine(pairs, head);
  return head && line.length > HINT_MAX_CHARS ? glyphLine(pairs, false) : line;
}

function glyphLine(pairs: ReadonlyArray<readonly [string, string]>, head: boolean): string {
  return pairs.map(([glyph, action]) => {
    const words = GLYPH_WORDS[glyph];
    if (!words) return `${glyph} ${action}`;
    if (words.menu) return `${words.gesture} for ${action}`;
    const gesture = head && words.head ? `${words.gesture} or ${words.head}` : words.gesture;
    return `${gesture} to ${ACTION_WORDS[action] ?? action}`;
  }).join(" · ");
}

/** The intent an input event carries, or null for one Halo does not map (head-down, keys, wake). */
export function haloIntentOf(event: InputEvent): HaloIntent | null {
  switch (event.type) {
    case "scroll-up":
    case "scroll-down":
      return "move";
    case "click":
      return "accept";
    case "double-click":
      return "back";
    case "long-press":
      return "talk";
    case "short-then-long-press":
      return "menu";
    default:
      return null;
  }
}
