/**
 * How the companion holds itself: for each mood, its stretch, lean, eyes and
 * mouth at a moment in time. blob.ts draws the result.
 *
 * The movements (breathing, hopping, blinking, and what each mood does) are
 * adapted from slime-pet, https://github.com/8Avalon8/slime-pet
 * (design/slime_preview.html), MIT License, Copyright (c) 2026 Avalon. See
 * ACKNOWLEDGEMENTS.md.
 *
 * Pure (no NativeScript imports), so it runs under node tests.
 */
import type { Mood } from "../voice-moods";

/** What it does while nothing happens, besides the moods it has a voice for. */
export type CompanionMood = Mood | "resting";

export type Eyes = "open" | "closed" | "happy" | "squeeze" | "sad" | "wide";
export type Mouth = "none" | "smile" | "open" | "flat" | "wavy";
export type Extra = "none" | "dots" | "question" | "sleep";

export type Pose = {
  /** How far it is off the ground, as a part of its height. */
  jump: number;
  /** Stretch sideways and upwards; 1 is at rest. */
  wide: number;
  tall: number;
  /** How far the top leans to the right, as a part of its width; minus is left. */
  lean: number;
  eyes: Eyes;
  /** Where it looks: -1 to 1, right and down. */
  look: readonly [number, number];
  /** 0 with the eyes open, 1 with them shut. */
  blink: number;
  mouth: Mouth;
  extra: Extra;
  /** How many of three dots, or Zs, are out. */
  extraCount: number;
  /** The light on its antenna, 0 to 1. */
  light: number;
};

const REST: Pose = { jump: 0, wide: 1, tall: 1, lean: 0, eyes: "open", look: [0, 0], blink: 0, mouth: "smile", extra: "none", extraCount: 0, light: 0.5 };

const BREATHS_PER_S = 0.35;
const BLINK_EVERY_S = 4;
const BLINK_S = 0.3;
const TURN = Math.PI * 2;

function breathe(t: number, perSecond = BREATHS_PER_S): Pick<Pose, "wide" | "tall"> {
  const breath = Math.sin(t * perSecond * TURN);
  return { tall: 1 + 0.04 * breath, wide: 1 - 0.03 * breath };
}

function blinkAt(t: number): number {
  const into = t % BLINK_EVERY_S;
  return into < BLINK_S ? Math.sin((into / BLINK_S) * Math.PI) : 0;
}

/** One hop of `seconds`, over and over: crouch, fly, land. */
function hop(t: number, seconds: number, height: number): Pick<Pose, "jump" | "wide" | "tall"> {
  const part = (t % seconds) / seconds;
  if (part < 0.2) {
    const crouch = Math.sin((part / 0.2) * Math.PI);
    return { jump: 0, wide: 1 + 0.16 * crouch, tall: 1 - 0.18 * crouch };
  }
  if (part < 0.8) {
    const flight = (part - 0.2) / 0.6;
    return { jump: height * 4 * flight * (1 - flight), wide: 0.93, tall: 1.09 };
  }
  const landing = Math.sin(((part - 0.8) / 0.2) * Math.PI);
  return { jump: 0, wide: 1 + 0.18 * landing, tall: 1 - 0.2 * landing };
}

/** Moods that go on moving for as long as they last, and how long it keeps moving in the others before it holds still. */
const MOVES_ON: readonly CompanionMood[] = ["thinking", "working"];
const LISTENS_MS = 10000;
const SETTLES_MS = 2000;

/** How long it moves in a mood. Keep in sync with COMPANION in app/apps/evenhub/sdk/shim.ts. */
export function movesForMs(mood: CompanionMood): number {
  if (MOVES_ON.includes(mood)) return Infinity;
  return mood === "listening" ? LISTENS_MS : SETTLES_MS;
}

/** How it holds itself `t` seconds into a mood. */
export function poseAt(mood: CompanionMood, t: number): Pose {
  switch (mood) {
    case "resting":
      return { ...REST, ...breathe(t), blink: blinkAt(t) };
    case "listening":
      return { ...REST, ...breathe(t), tall: 1.06, wide: 0.97, eyes: "wide", mouth: "none", lean: 0.1, light: 1 };
    case "thinking":
      return { ...REST, ...breathe(t), lean: 0.06 * Math.sin(t * 1.5), look: [0.8, -1], blink: blinkAt(t), mouth: "none", extra: "dots", extraCount: Math.floor((t % 2) / 0.5),
        light: 0.5 + 0.5 * Math.sin(t * 3) };
    case "working":
      return { ...REST, ...hop(t, 0.6, 0.05), look: [0, 0.8], mouth: "flat", light: 1 };
    case "done":
      return { ...REST, ...(t < 0.7 ? hop(t, 0.7, 0.2) : breathe(t)), eyes: "happy", light: 1 };
    case "happy":
      return { ...REST, ...(t < 1.8 ? hop(t, 0.6, 0.25) : breathe(t)), eyes: "happy", mouth: "open", light: 1 };
    case "unsure":
      return { ...REST, ...breathe(t), lean: 0.16, look: [0.4, -0.4], blink: blinkAt(t), mouth: "flat", extra: "question" };
    case "error":
      return { ...REST, tall: 1 - 0.12 * Math.exp(-3 * t), wide: 1 + 0.1 * Math.exp(-3 * t), lean: t < 0.5 ? 0.12 * Math.sin(t * 40) : 0, eyes: t < 0.7 ? "squeeze" : "sad", mouth: "wavy", light: 0 };
    case "sad":
      return { ...REST, ...breathe(t, 0.2), tall: 0.9, wide: 1.06, eyes: "sad", look: [0, 0.6], mouth: "wavy", light: 0.2 };
    case "sleepy":
      return { ...REST, tall: 0.82 + 0.03 * Math.sin(t * 1.4), wide: 1.12 - 0.03 * Math.sin(t * 1.4), eyes: "closed", mouth: "none", extra: "sleep", extraCount: Math.floor((t % 2.4) / 0.6), light: 0.1 };
    case "surprised":
      return { ...REST, ...(t < 0.5 ? hop(t, 0.5, 0.25) : breathe(t)), tall: 1.1, eyes: "wide", mouth: "open", light: 1 };
  }
}
