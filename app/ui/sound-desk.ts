/**
 * Decides what the glasses' one buzzer plays. The firmware drops the sound
 * that is playing as soon as another arrives, so without this a chirp could
 * cut off an alarm.
 *
 * A sound plays now or not at all: one that lost its moment is worse than
 * none. It is dropped while something more important is sounding, and
 * otherwise replaces what is.
 *
 * Pure (no NativeScript imports), so it runs under node tests.
 */
import { payloadDurationMs } from "./sound-effects";
import { voiceActivity } from "./shell/voice-activity";

/**
 * From least to most important. "guide" beeps again by itself, so it gives way to the assistant's moods ("voice"); "app" is
 * what a one-file or Even Hub app plays.
 */
const KINDS = ["guide", "voice", "notification", "app", "alarm"] as const;
export type SoundKind = (typeof KINDS)[number];

/** From sending a sound to the glasses starting it. Measured 2026-12-15: they answer after about 30 ms. */
const START_DELAY_MS = 40;

type Output = (payload: Uint8Array) => Promise<void> | void;

export class SoundDesk {
  private output: Output = () => {};
  private playing: { kind: SoundKind; endsAt: number } | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** Where tones go: the connected glasses. Set by whatever owns the connection. */
  setOutput(output: Output): void {
    this.output = output;
  }

  /** Play a buzzer message (buildSoundSequencePayload), unless something more important is sounding. */
  play(kind: SoundKind, payload: Uint8Array): Promise<void> | void {
    // The microphone hears the buzzer. Apps and alarms are left alone: the wearer asked for those.
    if (kind !== "app" && kind !== "alarm" && voiceActivity.isActive()) return;
    const now = this.now();
    if (this.playing && this.playing.endsAt > now && KINDS.indexOf(this.playing.kind) > KINDS.indexOf(kind)) return;
    this.playing = { kind, endsAt: now + START_DELAY_MS + payloadDurationMs(payload) };
    return this.output(payload);
  }

  /** How long until the voice falls silent; 0 when it is, whatever else is sounding. */
  voiceEndsInMs(): number {
    return this.playing?.kind === "voice" ? Math.max(0, this.playing.endsAt - this.now()) : 0;
  }
}

export const soundDesk = new SoundDesk();
