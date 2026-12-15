/**
 * Keeps the wearer on a heading by ear, with the glasses' compass: "stay
 * north", or the way they faced when they asked (guide-voice.ts makes the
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
import { degreesOff, type Turn } from "./bearing";
import { GuideVoice } from "./guide-voice";

/** Who the compass and the top-row icon belong to. */
const OWNER = "guide";
/** Beeping that was forgotten about ends by itself. */
const MAX_MS = 10 * 60 * 1000;
const ICON = { font: "terminus12", height: 16, top: 2, gray: 220 } as const;

export type HeadingGuideState = {
  /** Degrees clockwise from the north the Compass app shows; null until the compass has said where the wearer faces. */
  target: number | null;
  /** "N", "120°", or "Here" until the target is known. */
  name: string;
  /** Where the wearer faces, or null while the compass has not said. */
  heading: number | null;
  turn: Turn | null;
  /** The compass cannot be trusted until the wearer has turned around once. */
  needsCalibrating: boolean;
};

class HeadingGuide {
  private state: HeadingGuideState | null = null;
  private voice: GuideVoice | null = null;
  private ending: ReturnType<typeof setTimeout> | null = null;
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

  /** Guide to a heading in place of any other; null for the way the wearer faces when the compass next says. */
  start(target: number | null): void {
    const restarted = this.state !== null;
    this.state = { target, name: nameOf(target), heading: restarted ? this.state!.heading : null, turn: null, needsCalibrating: false };
    this.voice?.stop();
    this.voice = new GuideVoice("bearing", (steps) => this.play(steps));
    if (this.ending !== null) clearTimeout(this.ending);
    this.ending = setTimeout(() => this.stop(), MAX_MS);
    if (!restarted) {
      if (hasLocationPermission()) refreshDeclination();
      this.unsubscribes = [
        addCompassListener((event) => this.onCompass(event)),
        onGlassesPresenceChanged(() => {
          if (getGlassesPresence().worn === false) this.stop();
        }),
      ];
      setCompassEnabled(true, OWNER);
    }
    this.changed();
  }

  stop(): void {
    if (!this.state) return;
    this.state = null;
    this.voice?.stop();
    this.voice = null;
    if (this.ending !== null) clearTimeout(this.ending);
    this.ending = null;
    for (const unsubscribe of this.unsubscribes) unsubscribe();
    this.unsubscribes = [];
    setCompassEnabled(false, OWNER);
    this.changed();
  }

  private onCompass(event: CompassEvent): void {
    if (!this.state || !this.voice || event.command !== COMPASS_CHANGED || event.headingDegrees < 0) return;
    const before = this.state;
    const heading = resolveHeading(event.headingDegrees).displayDegrees;
    const needsCalibrating = needsCalibrationTurn(event.diagnostics ?? null);
    const target = before.target ?? (needsCalibrating ? null : heading);
    this.voice.set(needsCalibrating || target === null ? null : degreesOff(heading, target));
    const { turn } = this.voice;
    this.state = { target, name: nameOf(target), heading, turn, needsCalibrating };
    if (turn !== before.turn || needsCalibrating !== before.needsCalibrating) this.changed();
  }

  private play(steps: Step[]): void {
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

function nameOf(target: number | null): string {
  if (target === null) return "Here";
  return target === 0 ? "N" : `${Math.round(target)}°`;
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
  if (target === null) return "Guide: waiting for the compass";
  const where = target === 0 ? "north" : `${name} ${cardinalDirection(target)}`;
  if (turn === null) return `Guide to ${where}: waiting for the compass`;
  return turn === "none" ? `Guide: facing ${where}` : `Guide: turn ${turn} for ${where}`;
}

export const headingGuide = new HeadingGuide();
