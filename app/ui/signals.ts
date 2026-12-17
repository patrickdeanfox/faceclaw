/**
 * Signals: the few short sounds the wearer learns by heart, each with one
 * meaning. Unlike the robot voice (voice-moods.ts) a signal is the same every
 * time, because it is recognized and not felt.
 *
 * The sounds were chosen by ear on G2 glasses, and told apart without looking.
 * They differ in shape: "yes" goes up, "no" goes down, "attention" is one
 * call on a single note, "needs-input" ends on a note left hanging, "waiting"
 * is quiet and slow, "alert" is high and fast. A new one needs a shape of its
 * own.
 *
 * Pure (no NativeScript imports), so it runs under node tests.
 */
import { soundDesk, type SoundKind } from "./sound-desk";
import { buildSoundSequencePayload, type SoundEffect, type Step } from "./sound-effects";

/** Keep in sync with SIGNALS in app/apps/evenhub/sdk/shim.ts and FaceclawSignal in sdk/faceclaw-sdk.d.ts. */
export const SIGNALS = ["yes", "no", "attention", "needs-input", "waiting", "alert"] as const;
export type Signal = (typeof SIGNALS)[number];

const FULL_DUTY = 50;
/** A narrow pulse is quieter than the usual even one. */
const QUIET_DUTY = 15;

const tone = (freq: number, ms: number, duty = FULL_DUTY): Step => ({ freq, duty, ms });
const rest = (ms: number): Step => ({ freq: 1, duty: 0, ms });
/** The same tone `times` over, with a rest between. */
function repeated(one: Step, times: number, restMs: number): Step[] {
  return Array.from({ length: times }, (_, at) => (at ? [rest(restMs), one] : [one])).flat();
}

const TICK = tone(1300, 30, QUIET_DUTY);
const TOCK = tone(900, 30, QUIET_DUTY);
const TICK_REST_MS = 350;

const SOUNDS: Record<Signal, Step[]> = {
  yes: [tone(1600, 60), tone(2400, 220)],
  no: [tone(1800, 80), rest(50), tone(1200, 200)],
  attention: [...repeated(tone(1500, 60), 2, 45), rest(45), tone(1500, 260)],
  "needs-input": [...repeated(tone(1300, 120), 2, 50), rest(50), tone(1950, 280)],
  waiting: [TICK, rest(TICK_REST_MS), TOCK, rest(TICK_REST_MS), TICK, rest(TICK_REST_MS), TOCK],
  alert: repeated(tone(3000, 35), 6, 30),
};

export function isSignal(name: unknown): name is Signal {
  return SIGNALS.includes(name as Signal);
}

export function signalSteps(signal: Signal): Step[] {
  return SOUNDS[signal];
}

/** An alert cuts off the robot voice; the others wait their turn as it does. */
export function signalKind(signal: Signal): Extract<SoundKind, "voice" | "notification"> {
  return signal === "alert" ? "notification" : "voice";
}

/** Play a signal on the glasses, if nothing more important is sounding. */
export function playSignal(signal: Signal): Promise<void> | void {
  return soundDesk.play(signalKind(signal), buildSoundSequencePayload(signalSteps(signal)));
}

/** The signals as Developer > Buzzer demo lists them. */
export const SIGNAL_EFFECTS: SoundEffect[] = SIGNALS.map((signal) => ({ name: signal, desc: "signal", make: () => signalSteps(signal) }));
