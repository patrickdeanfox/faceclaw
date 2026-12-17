/**
 * Find my glasses: they chirp until they are put on, for at most MAX_MS.
 * Started from the phone or the computer, since whoever looks for the
 * glasses is not wearing them.
 */
import { getGlassesPresence, onGlassesPresenceChanged } from "../g2/glasses-presence";
import { soundDesk } from "./sound-desk";
import { buildSoundSequencePayload, sweep, type Step } from "./sound-effects";

const CHIRP_EVERY_MS = 2000;
const MAX_MS = 5 * 60 * 1000;
const FULL_DUTY = 50;
/** Two rising chirps where the buzzer is loudest, and easy to tell the direction of. */
const CHIRP: Step[] = [0, 1].flatMap(() => [...sweep(2000, 3800, 180, 15, FULL_DUTY), { freq: 1, duty: 0, ms: 80 }]);

class GlassesFinder {
  private timer: ReturnType<typeof setInterval> | null = null;
  private endsAt = 0;
  private unsubscribe: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();

  isOn(): boolean {
    return this.timer !== null;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Start chirping. Returns why it cannot, or null. */
  start(): string | null {
    const { connected, worn } = getGlassesPresence();
    if (!connected) return "The glasses are not connected: out of range, in their case or out of battery.";
    if (worn) return "You are wearing the glasses.";
    this.endsAt = Date.now() + MAX_MS;
    if (this.isOn()) return null;
    this.timer = setInterval(() => this.chirp(), CHIRP_EVERY_MS);
    this.unsubscribe = onGlassesPresenceChanged((presence) => {
      if (presence.worn || !presence.connected) this.stop();
    });
    this.chirp();
    this.changed();
    return null;
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.changed();
  }

  private chirp(): void {
    if (Date.now() >= this.endsAt) {
      this.stop();
      return;
    }
    void Promise.resolve(soundDesk.play("alarm", buildSoundSequencePayload(CHIRP)))
      .catch((error) => console.warn(`find my glasses: chirp failed: ${error}`));
  }

  private changed(): void {
    for (const listener of Array.from(this.listeners)) listener();
  }
}

export const glassesFinder = new GlassesFinder();
