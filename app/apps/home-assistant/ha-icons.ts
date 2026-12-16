/**
 * The Home app's icons: one for each kind of device and each kind of room,
 * drawn so that they show how the device is. A lamp fills up to how bright it
 * is, a blind hangs as low as it is, a fan turns, a lock stands open. The
 * shapes are Lucide's (https://lucide.dev, MIT/ISC licensed, version 1.93),
 * but for the blind, the garage and the sound bars, which are made here
 * because they move.
 */
import { GrayImage } from "../../graphics/image";
import { renderSvgIcon } from "../../graphics/icons";
import { tintIcon } from "../../ui/halo/halo";
import { climateAction, deviceClass, isOn, isReachable, levelOf, type HaDevice } from "./ha-model";

/** The insides of each icon's 24 by 24 SVG. Kept verbatim so they can be diffed against upstream. */
const SHAPES = {
  lightbulb:
    '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  lamp:
    '<path d="M12 12v6"/><path d="M4.077 10.615A1 1 0 0 0 5 12h14a1 1 0 0 0 .923-1.385l-3.077-7.384A2 2 0 0 0 15 2H9a2 2 0 0 0-1.846 1.23Z"/><path d="M8 20a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z"/>',
  "lamp-desk":
    '<path d="M10.293 2.293a1 1 0 0 1 1.414 0l2.5 2.5 5.994 1.227a1 1 0 0 1 .506 1.687l-7 7a1 1 0 0 1-1.687-.506l-1.227-5.994-2.5-2.5a1 1 0 0 1 0-1.414z"/><path d="m14.207 4.793-3.414 3.414"/><path d="M3 20a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="m9.086 6.5-4.793 4.793a1 1 0 0 0-.18 1.17L7 18"/>',
  "lamp-ceiling":
    '<path d="M12 2v5"/><path d="M14.829 15.998a3 3 0 1 1-5.658 0"/><path d="M20.92 14.606A1 1 0 0 1 20 16H4a1 1 0 0 1-.92-1.394l3-7A1 1 0 0 1 7 7h10a1 1 0 0 1 .92.606z"/>',
  plug:
    '<path d="M12 22v-5"/><path d="M15 8V2"/><path d="M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z"/><path d="M9 8V2"/>',
  power:
    '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  "toggle-right":
    '<circle cx="15" cy="12" r="3"/><rect width="20" height="14" x="2" y="5" rx="7"/>',
  fan:
    '<path d="M10.827 16.379a6.082 6.082 0 0 1-8.618-7.002l5.412 1.45a6.082 6.082 0 0 1 7.002-8.618l-1.45 5.412a6.082 6.082 0 0 1 8.618 7.002l-5.412-1.45a6.082 6.082 0 0 1-7.002 8.618z"/><path d="M12 12v.01"/>',
  warehouse:
    '<path d="M18 21V10a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1v11"/><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 1.132-1.803l7.95-3.974a2 2 0 0 1 1.837 0l7.948 3.974A2 2 0 0 1 22 8z"/><path d="M6 13h12"/><path d="M6 17h12"/>',
  "door-open":
    '<path d="M10 21H2"/><path d="M10 3H7a2 2 0 0 0-2 2v16"/><path d="M14 12h.01"/><path d="M19 21V5a2 2 0 0 0-1.675-1.974l-6.163-1.013A1 1 0 0 0 10 3v18a1 1 0 0 0 1.124.992z"/><path d="M22 21h-3"/>',
  "door-closed":
    '<path d="M19 21V5a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v16"/><path d="M2 21h20"/><path d="M9 12h.01"/>',
  lock:
    '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  "lock-open":
    '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
  thermometer:
    '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0"/>',
  droplets:
    '<path d="M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05"/><path d="M12.56 6.6A11 11 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97"/>',
  flame:
    '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>',
  snowflake:
    '<path d="m10 20-1.25-2.5L6 18"/><path d="M10 4 8.75 6.5 6 6"/><path d="m14 20 1.25-2.5L18 18"/><path d="m14 4 1.25 2.5L18 6"/><path d="m17 21-3-6h-4"/><path d="m17 3-3 6 1.5 3"/><path d="M2 12h6.5L10 9"/><path d="m20 10-1.5 2 1.5 2"/><path d="M22 12h-6.5L14 15"/><path d="m4 10 1.5 2L4 14"/><path d="m7 21 3-6-1.5-3"/><path d="m7 3 3 6h4"/>',
  tv:
    '<path d="m17 2-5 5-5-5"/><rect width="20" height="15" x="2" y="7" rx="2"/>',
  speaker:
    '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M12 6h.01"/><circle cx="12" cy="14" r="4"/><path d="M12 14h.01"/>',
  music:
    '<path d="M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19"/><circle cx="18" cy="16" r="3"/><circle cx="6" cy="19" r="3"/>',
  bot:
    '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  siren:
    '<path d="M7 18v-6a5 5 0 1 1 10 0v6"/><path d="M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z"/><path d="M21 12h1"/><path d="M18.5 4.5 18 5"/><path d="M2 12h1"/><path d="M12 2v1"/><path d="m4.929 4.929.707.707"/><path d="M12 12v6"/>',
  "triangle-alert":
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  footprints:
    '<path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0"/><path d="M16 17h4"/><path d="M4 13h4"/>',
  sparkles:
    '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/><path d="M20 2v4"/><path d="M22 4h-4"/><circle cx="4" cy="20" r="2"/>',
  play:
    '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
  sofa:
    '<path d="M20 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v3"/><path d="M2 16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v1.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V11a2 2 0 0 0-4 0z"/><path d="M4 18v2"/><path d="M20 18v2"/><path d="M12 4v9"/>',
  "bed-double":
    '<path d="M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8"/><path d="M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M12 4v6"/><path d="M2 18h20"/>',
  "cooking-pot":
    '<path d="M2 12h20"/><path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="m4 8 16-4"/><path d="m8.86 6.78-.45-1.81a2 2 0 0 1 1.45-2.43l1.94-.48a2 2 0 0 1 2.43 1.46l.45 1.8"/>',
  utensils:
    '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7"/>',
  bath:
    '<path d="M10 4 8 6"/><path d="M17 19v2"/><path d="M2 12h20"/><path d="M7 19v2"/><path d="M9 5 7.621 3.621A2.121 2.121 0 0 0 4 5v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  monitor:
    '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
  car:
    '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
  trees:
    '<path d="M10 10v.2A3 3 0 0 1 8.9 16H5a3 3 0 0 1-1-5.8V10a3 3 0 0 1 6 0"/><path d="M7 16v6"/><path d="M13 19v3"/><path d="M12 19h8.3a1 1 0 0 0 .7-1.7L18 14h.3a1 1 0 0 0 .7-1.7L16 9h.2a1 1 0 0 0 .8-1.7L13 3l-1.4 1.5"/>',
  baby:
    '<path d="M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5"/><path d="M15 12h.01"/><path d="M19.38 6.813A9 9 0 0 1 20.8 10.2a2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1"/><path d="M9 12h.01"/>',
  "washing-machine":
    '<path d="M3 6h3"/><path d="M17 6h.01"/><rect width="18" height="20" x="3" y="2" rx="2"/><circle cx="12" cy="13" r="5"/><path d="M12 18a2.5 2.5 0 0 0 0-5 2.5 2.5 0 0 1 0-5"/>',
  coffee:
    '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>',
  printer:
    '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  house:
    '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  dumbbell:
    '<path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z"/><path d="m2.5 21.5 1.4-1.4"/><path d="m20.1 3.9 1.4-1.4"/><path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z"/><path d="m9.6 14.4 4.8-4.8"/>',
  package:
    '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/>',
  "book-open":
    '<path d="M12 5v16"/><path d="M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z"/>',
  sun:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
} as const;
type ShapeName = keyof typeof SHAPES;

/** Drawn by code: a blind or a garage door with so many slats down, and sound bars at one of their heights. */
type MadeName = `blinds-${number}` | `garage-${number}` | `bars-${number}`;
export type HomeIconName = ShapeName | MadeName;

/** How an icon shows a device. */
export type IconLook = {
  icon: HomeIconName;
  /** How far it is filled from the bottom, 0 to 1. */
  fill: number;
  /** Off, or not there, is dim. */
  lit: boolean;
  /** Turned clockwise by so many degrees. */
  turn: number;
};

// ---- which icon ----

/** Slats of a closed blind, and panels of a closed garage door. */
const BLIND_SLATS = 5;
const GARAGE_PANELS = 4;
/** Heights of the sound bars, one column for each phase of their movement. */
const BAR_PHASES: readonly (readonly number[])[] = [[8, 14, 6, 12], [13, 8, 12, 6], [6, 12, 15, 9], [11, 6, 9, 15]];
export const BARS_PHASE_COUNT = BAR_PHASES.length;

/** A device's name says more than its kind: a plug called "Coffee machine" is a coffee machine. The first that fits. */
const BY_NAME: readonly (readonly [RegExp, ShapeName])[] = [
  [/coffee|espresso|kettle/i, "coffee"],
  [/print/i, "printer"],
  [/\b(tv|television|telly)\b/i, "tv"],
  [/wash|dryer|laundry/i, "washing-machine"],
  [/\bfan\b/i, "fan"],
  [/heater|fireplace/i, "flame"],
];
const LAMPS_BY_NAME: readonly (readonly [RegExp, ShapeName])[] = [
  [/desk/i, "lamp-desk"],
  [/ceiling|pendant|chandelier/i, "lamp-ceiling"],
  [/lamp|bedside|night ?stand/i, "lamp"],
];
const ROOMS: readonly (readonly [RegExp, ShapeName])[] = [
  [/garage|car ?port|drive/i, "car"],
  [/bath|shower|toilet|powder|\bwc\b|restroom/i, "bath"],
  [/nursery|baby|kid|child|play/i, "baby"],
  [/bed|guest|master/i, "bed-double"],
  [/kitchen|pantry/i, "cooking-pot"],
  [/dining|breakfast/i, "utensils"],
  [/laundry|utility|mud/i, "washing-machine"],
  [/office|study|desk|work|server|network/i, "monitor"],
  [/media|theat|cinema|\btv\b/i, "tv"],
  [/living|lounge|family|den|great|sitting/i, "sofa"],
  [/gym|exercise/i, "dumbbell"],
  [/library|reading/i, "book-open"],
  [/hall|entr|stair|foyer|porch|corridor|landing|door/i, "door-closed"],
  [/garden|yard|patio|deck|terrace|outside|outdoor|lawn|balcony|pool/i, "trees"],
  [/sun ?room|conservatory/i, "sun"],
  [/basement|attic|loft|closet|storage|shed|cellar/i, "package"],
];

function named<T>(list: readonly (readonly [RegExp, T])[], name: string): T | undefined {
  return list.find(([words]) => words.test(name))?.[1];
}

export function roomIcon(name: string): HomeIconName {
  return named(ROOMS, name) ?? "house";
}

/** How many of `most` are down when it is `open` percent open. At least one once it is not fully open. */
function hanging(open: number, most: number): number {
  return Math.ceil(((100 - open) / 100) * most);
}

/** How open a cover is, in percent; on its way it is in between. */
function openness(device: HaDevice): number {
  const level = levelOf(device);
  if (level) return level.value;
  return device.state === "closed" ? 0 : device.state === "open" ? 100 : 50;
}

/**
 * A device's icon as it rests: `shown` stands in for its level while that is
 * gliding from one to the next (percent, or 0 and 100 for off and on).
 */
export function deviceLook(device: HaDevice, shown = shownLevel(device)): IconLook {
  const still = (icon: HomeIconName, lit: boolean, fill = 0): IconLook => ({ icon, fill, lit, turn: 0 });
  const there = isReachable(device);
  const kind = deviceClass(device);
  const glow = shown / 100;
  switch (device.domain) {
    case "light":
      return still(named(LAMPS_BY_NAME, device.name) ?? "lightbulb", shown > 0, glow);
    case "fan":
      return still("fan", shown > 0, shown > 0 ? 1 : 0);
    case "switch":
    case "input_boolean":
      return still(named(BY_NAME, device.name) ?? (device.domain === "switch" ? (kind === "outlet" ? "plug" : "power") : "toggle-right"), shown > 0, glow);
    case "cover":
      return kind === "garage" || kind === "gate"
        ? still(`garage-${hanging(shown, GARAGE_PANELS)}`, shown > 0)
        : kind === "door" ? still(shown > 0 ? "door-open" : "door-closed", shown > 0) : still(`blinds-${hanging(shown, BLIND_SLATS)}`, there);
    case "lock":
      return device.state === "locked" || device.state === "locking" ? still("lock", there, 1) : still("lock-open", there);
    case "climate": {
      const action = climateAction(device);
      const cools = action ? action === "cooling" : device.state === "cool";
      return still(action === "heating" ? "flame" : cools ? "snowflake" : "thermometer", there && device.state !== "off", action === "heating" ? glow : 0);
    }
    case "media_player":
      return device.state === "playing" ? still("bars-0", true) : still(kind === "tv" ? "tv" : kind === "speaker" ? "speaker" : named(BY_NAME, device.name) ?? "music", false);
    case "vacuum":
      return still("bot", device.state === "cleaning", device.state === "cleaning" ? 1 : 0);
    case "scene":
      return still("sparkles", true);
    case "script":
      return still("play", true);
    case "binary_sensor": {
      const on = device.state === "on";
      if (kind === "moisture") return still("droplets", on, on ? 1 : 0);
      if (kind === "motion" || kind === "occupancy") return still("footprints", on, on ? 1 : 0);
      if (kind === "smoke" || kind === "gas" || kind === "carbon_monoxide") return still("siren", on, on ? 1 : 0);
      return still(on ? "door-open" : "door-closed", on);
    }
    case "sensor":
      return still(kind === "humidity" ? "droplets" : "thermometer", there);
  }
}

/** The number a device's icon shows: how bright, how fast, how open, or 100 and 0 for on and off. */
export function shownLevel(device: HaDevice): number {
  if (device.domain === "cover") return openness(device);
  if (device.domain === "climate") return climateAction(device) === "heating" ? 100 : 0;
  if (!isOn(device)) return 0;
  return levelOf(device)?.value ?? 100;
}

// ---- drawing ----

const OUTLINE_LIT = 255;
const OUTLINE_DIM = 120;
/** The inside of what is on: under the outline's brightness, so that the shape stays readable. */
const INSIDE = 130;
/** Icons kept for drawing again; the glasses keep them by their content too. */
const MAX_KEPT = 240;
const TURN_STEP_DEG = 15;
const FULL_TURN_DEG = 360;

const kept = new Map<string, GrayImage | null>();

function madeShapes(name: MadeName): string {
  const [what, text] = name.split("-") as [string, string];
  const count = Number(text);
  const line = (d: string): string => `<path d="${d}"/>`;
  if (what === "blinds") {
    const slats = Array.from({ length: count }, (_, at) => line(`M5 ${7 + at * 3.5}h14`)).join("");
    return `${line("M3 3h18")}${slats}${line(`M12 3v${4 + Math.max(0, count - 1) * 3.5}`)}`;
  }
  if (what === "garage") {
    const panels = Array.from({ length: count }, (_, at) => line(`M6 ${12 + at * 3}h12`)).join("");
    return `${line("M2 21V9l10-6 10 6v12")}${line("M6 21V12M18 21V12")}${panels}`;
  }
  return (BAR_PHASES[count % BAR_PHASES.length]!).map((height, at) => line(`M${4.5 + at * 5} 20v-${height}`)).join("");
}

function render(name: HomeIconName, size: number, filled: boolean): GrayImage | null {
  const shapes = name in SHAPES ? SHAPES[name as ShapeName] : madeShapes(name as MadeName);
  return renderSvgIcon(`home:${name}${filled ? ":filled" : ""}`, `<svg viewBox="0 0 24 24"${filled ? "" : ' fill="none"'}>${shapes}</svg>`, size);
}

/** `image` turned clockwise about its middle, each pixel taken from between the four it falls on. */
export function turned(image: GrayImage, degrees: number): GrayImage {
  const { width, height } = image;
  const out = new GrayImage(width, height, 0);
  const angle = (degrees * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const middleX = (width - 1) / 2, middleY = (height - 1) / 2;
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= width || y >= height ? 0 : image.pixels[y * width + x]!);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = x - middleX, dy = y - middleY;
    const fromX = middleX + dx * cos + dy * sin, fromY = middleY - dx * sin + dy * cos;
    const left = Math.floor(fromX), top = Math.floor(fromY), right = fromX - left, down = fromY - top;
    out.pixels[y * width + x] = Math.round(
      (at(left, top) * (1 - right) + at(left + 1, top) * right) * (1 - down) + (at(left, top + 1) * (1 - right) + at(left + 1, top + 1) * right) * down);
  }
  return out;
}

/** The icon of a look, ready to draw; null where icons cannot be drawn. The same look gives the same image. */
export function homeIcon(look: IconLook, size: number): GrayImage | null {
  const rows = Math.round(Math.max(0, Math.min(1, look.fill)) * size);
  const turn = ((Math.round(look.turn / TURN_STEP_DEG) * TURN_STEP_DEG) % FULL_TURN_DEG + FULL_TURN_DEG) % FULL_TURN_DEG;
  const key = `${look.icon}:${size}:${rows}:${look.lit}:${turn}`;
  const known = kept.get(key);
  if (known !== undefined) return known;
  const outline = render(look.icon, size, false);
  let image: GrayImage | null = null;
  if (outline) {
    image = tintIcon(outline, look.lit ? OUTLINE_LIT : OUTLINE_DIM).clone();
    const inside = rows > 0 ? render(look.icon, size, true) : null;
    if (inside) {
      for (let at = (size - rows) * size; at < image.pixels.length; at++) {
        image.pixels[at] = Math.max(image.pixels[at]!, Math.round((inside.pixels[at]! * INSIDE) / OUTLINE_LIT));
      }
    }
    if (turn) image = turned(image, turn);
  }
  if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!);
  kept.set(key, image);
  return image;
}

/** A plain icon, for a room or a row that is no device. */
export function plainLook(icon: HomeIconName, lit = true): IconLook {
  return { icon, fill: 0, lit, turn: 0 };
}
