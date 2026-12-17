/**
 * The glasses' robot voice: a short sound for each mood, played on the
 * buzzer. Each is a run of pitch slides, because a slide is what makes a
 * plain tone sound like a voice. A mood comes out a little higher or lower
 * every time, so that one heard often does not grate.
 *
 * Pure (no NativeScript imports), so it runs under node tests.
 */
import { sweep, type Step } from "./sound-effects";

export const MOODS = [
  "listening", "thinking", "working", "done", "unsure", "error", "happy", "sad", "sleepy", "surprised",
] as const;
export type Mood = (typeof MOODS)[number];

/** Whether a reply ends by asking the wearer something: "unsure" rather than "done". */
export function asksBack(reply: string): boolean {
  return reply.trim().endsWith("?");
}

/** A slide from one pitch to another, both in Hz, over this many milliseconds; a pitch of 0 is a pause. */
type Slide = readonly [from: number, to: number, ms: number];

const PAUSE = 0;
/** One step of a slide: short enough to hear as a glide. */
const SLIDE_STEP_MS = 12;
/** How far a mood's pitch may wander, as a part of it. */
const PITCH_WANDER = 0.03;
/** Duty of the moods that repeat while the wearer waits; a narrow pulse is quieter than the usual even one. */
const QUIET_DUTY = 15;
const FULL_DUTY = 50;

const VOICE: Record<Mood, { slides: readonly Slide[]; duty?: number }> = {
  listening: { slides: [[1500, 1800, 60], [PAUSE, PAUSE, 30], [2100, 2700, 80]] },
  thinking: { slides: [[1050, 1200, 45], [PAUSE, PAUSE, 70], [1200, 1100, 45]], duty: QUIET_DUTY },
  working: { slides: [[1900, 2000, 24]], duty: QUIET_DUTY },
  done: { slides: [[1300, 2300, 110], [PAUSE, PAUSE, 35], [1900, 1900, 60], [1900, 1750, 110]] },
  unsure: { slides: [[1500, 1400, 90], [PAUSE, PAUSE, 40], [1500, 2200, 170]] },
  error: { slides: [[1700, 1150, 130], [PAUSE, PAUSE, 50], [1250, 750, 210]] },
  happy: { slides: [[1500, 2200, 70], [PAUSE, PAUSE, 25], [1700, 2500, 70], [PAUSE, PAUSE, 25], [2100, 3000, 90]] },
  sad: { slides: [[1500, 1250, 200], [PAUSE, PAUSE, 50], [1250, 900, 280]] },
  sleepy: { slides: [[900, 1150, 220], [1150, 800, 300]], duty: QUIET_DUTY },
  surprised: { slides: [[1000, 2900, 100], [PAUSE, PAUSE, 30], [2900, 2500, 90]] },
};

function slideSteps([from, to, ms]: Slide, pitch: number, duty: number): Step[] {
  if (from === PAUSE) return [{ freq: 1, duty: 0, ms }];
  if (from === to) return [{ freq: from * pitch, duty, ms }];
  return sweep(from * pitch, to * pitch, ms, Math.round(ms / SLIDE_STEP_MS), duty);
}

/** The tones of a mood. `random` gives 0 to 1. */
export function moodSteps(mood: Mood, random: () => number = Math.random): Step[] {
  const { slides, duty = FULL_DUTY } = VOICE[mood];
  const pitch = 1 + PITCH_WANDER * (2 * random() - 1);
  return slides.flatMap((slide) => slideSteps(slide, pitch, duty));
}
