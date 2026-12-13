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
 * Head gestures, for when the glasses' motion sensors drive Halo: a nod to
 * accept, a shake to go back, a tilt to move. Not wired to input yet; the
 * hint shows them only once a screen's caller says head gestures are on.
 */
const HEAD_GESTURES: Partial<Record<HaloIntent, string>> = {
  move: "tilt",
  accept: "nod",
  back: "shake",
};

/** One hint item: an intent and the verb for what it does here ("open"; "for menu" keeps its own preposition). */
export type HaloHintItem = readonly [HaloIntent, string];

/**
 * The hint line for a screen: each intent's gesture and what it does here,
 * joined with " · ": "Swipe to turn · Tap to open · Hold to talk". With
 * `head`, gestures that have a head equivalent name both ("Tap or nod to open").
 */
export function haloHint(items: readonly HaloHintItem[], head = false): string {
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
const GLYPH_WORDS: Record<string, { gesture: string; menu?: boolean }> = {
  "\u25cf": { gesture: "Tap" },
  "\u25cf\u25cf": { gesture: "Double tap" },
  "\u25b2\u25bc": { gesture: "Swipe" },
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
 * words: "Tap to save · Double tap to go back". The context-menu gesture
 * names what it opens ("Tap and hold for options").
 */
export function haloGlyphHint(pairs: ReadonlyArray<readonly [string, string]>): string {
  return pairs.map(([glyph, action]) => {
    const words = GLYPH_WORDS[glyph];
    if (!words) return `${glyph} ${action}`;
    return words.menu ? `${words.gesture} for ${action}` : `${words.gesture} to ${ACTION_WORDS[action] ?? action}`;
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
