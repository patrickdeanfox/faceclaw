/**
 * Keeps the wearer on a heading by ear, with the glasses' compass: "stay
 * north", or the way they faced when they asked (bearing.ts makes the
 * sounds). It runs over any app, with an icon in the top row, until it is
 * stopped, the glasses come off or MAX_MS is over.
 */
import { needsCalibrationTurn } from "../../apps/compass/calibration";
import { cardinalDirection } from "../../apps/compass/compass-rose";
import { refreshDeclination } from "../../apps/compass/declination";
import { resolveHeading } from "../../apps/compass/heading";
import { getGlassesPresence, onGlassesPresenceChanged } from "../../g2/glasses-presence";
import { GrayImage } from "../../graphics/image";
import { getFont } from "../../graphics/bdffont";
import { addCompassListener, COMPASS_CHANGED, setCompassEnabled, type CompassEvent } from "../../native/compass";
import { hasLocationPermission } from "../../native/location-permissions";
import { shell } from "../shell/shell";
import { soundDesk } from "../sound-desk";
import { buildSoundSequencePayload, type Step } from "../sound-effects";
import { degreesOff, ON_TARGET_SOUND, TURN_SOUNDS, SHORTEST_GAP_MS, turnFor, turnSoundEveryMs, type Turn } from "./bearing";

/** Who the compass and the top-row icon belong to. */
const OWNER = "guide";
const CHECK_MS = 100;
/** A heading older than this says nothing about where the wearer faces now. */
const STALE_MS = 3000;
/** Beeping that was forgotten about ends by itself. */
const MAX_MS = 10 * 60 * 1000;
const ICON = { font: "terminus12", height: 16, top: 2, gray: 220 } as const;

export type HeadingGuideState = {
  /** Degrees clockwise from the north the Compass app shows. */
  target: number;
  /** "N" or "120°". */
  name: string;
  /** Where the wearer faces, or null while the compass has not said. */
  heading: number | null;
  turn: Turn | null;
  /** The compass cannot be trusted until the wearer has turned around once. */
  needsCalibrating: boolean;
};

class HeadingGuide {
  private state: HeadingGuideState | null = null;
  private headingAt = 0;
  private nextSoundAt = 0;
  private lastSoundAt = 0;
  private endsAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private unsubscribes: (() => void)[] = [];
  private readonly listeners = new Set<() => void>();
  private icon = "";

  /** What it is doing, or null while it is off. */
  current(): Readonly<HeadingGuideState> | null {
    return this.state;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Guide to a heading, in place of any other. */
  start(target: number): void {
    const restarted = this.state !== null;
    this.state = {
      target, name: target === 0 ? "N" : `${Math.round(target)}°`,
      heading: restarted ? this.state!.heading : null, turn: null, needsCalibrating: false,
    };
    this.endsAt = Date.now() + MAX_MS;
    this.nextSoundAt = 0;
    if (!restarted) {
      if (hasLocationPermission()) refreshDeclination();
      this.unsubscribes = [
        addCompassListener((event) => this.onCompass(event)),
        onGlassesPresenceChanged(() => {
          if (getGlassesPresence().worn === false) this.stop();
        }),
      ];
      setCompassEnabled(true, OWNER);
      this.timer = setInterval(() => this.check(), CHECK_MS);
    }
    this.changed();
  }

  stop(): void {
    if (!this.state) return;
    this.state = null;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const unsubscribe of this.unsubscribes) unsubscribe();
    this.unsubscribes = [];
    setCompassEnabled(false, OWNER);
    this.changed();
  }

  private onCompass(event: CompassEvent): void {
    if (!this.state || event.command !== COMPASS_CHANGED || event.headingDegrees < 0) return;
    const before = this.state;
    const heading = resolveHeading(event.headingDegrees).displayDegrees;
    const needsCalibrating = needsCalibrationTurn(event.diagnostics ?? null);
    const turn = needsCalibrating ? null : turnFor(degreesOff(heading, before.target), before.turn);
    this.headingAt = Date.now();
    this.state = { ...before, heading, turn, needsCalibrating };
    // Not when it starts on target: silence says that already.
    if (turn === "none" && before.turn !== "none" && before.turn !== null) this.play(ON_TARGET_SOUND);
    if (turn !== before.turn) {
      // Turned past it: say so as soon as the glasses take another sound.
      this.nextSoundAt = Math.min(this.nextSoundAt, this.lastSoundAt + SHORTEST_GAP_MS);
      this.changed();
    }
  }

  private check(): void {
    const now = Date.now();
    if (now >= this.endsAt) {
      this.stop();
      return;
    }
    const { turn, heading, target } = this.state!;
    if (turn === null || turn === "none" || heading === null || now - this.headingAt > STALE_MS || now < this.nextSoundAt) return;
    this.nextSoundAt = now + turnSoundEveryMs(degreesOff(heading, target));
    this.play(TURN_SOUNDS[turn]);
  }

  private play(steps: Step[]): void {
    this.lastSoundAt = Date.now();
    void Promise.resolve(soundDesk.play("guide", buildSoundSequencePayload(steps)))
      .catch((error) => console.warn(`heading guide sound failed: ${error}`));
  }

  private changed(): void {
    const icon = this.state ? iconText(this.state) : "";
    if (icon !== this.icon) {
      this.icon = icon;
      shell.setTrayIcon(OWNER, icon ? renderIcon(icon) : null);
    }
    for (const listener of Array.from(this.listeners)) listener();
  }
}

/** "< N" to turn left, "N >" to turn right, "N" when facing it, "N ?" while it does not know. */
function iconText({ name, turn }: HeadingGuideState): string {
  switch (turn) {
    case "left": return `< ${name}`;
    case "right": return `${name} >`;
    case "none": return name;
    default: return `${name} ?`;
  }
}

function renderIcon(text: string): GrayImage {
  const font = getFont(ICON.font);
  const image = new GrayImage(font.measureText(text), ICON.height, 0);
  image.drawText(font, 0, ICON.top, text, ICON.gray);
  return image;
}

/** What it is doing in words, for the Compass app. */
export function describeHeadingGuide({ target, name, turn, needsCalibrating }: HeadingGuideState): string {
  if (needsCalibrating) return "Guide is quiet: turn around once to calibrate";
  const where = target === 0 ? "north" : `${name} ${cardinalDirection(target)}`;
  if (turn === null) return `Guide to ${where}: waiting for the compass`;
  return turn === "none" ? `Guide: facing ${where}` : `Guide: turn ${turn} for ${where}`;
}

export const headingGuide = new HeadingGuide();
