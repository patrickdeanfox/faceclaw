import { type GrayImage, type UiFont } from "../../graphics/image";
import { BARS_PHASE_COUNT, deviceLook, homeIcon, shownLevel, type IconLook } from "./ha-icons";
import { climateAction, isOn, type HaDevice } from "./ha-model";
import { failedKey, type HomeMotion } from "./ha-motion";

/** A device's icon as it moves: the same on its row and on its dial. */

/** A fan has four blades, so a quarter turn is a whole round. */
const FAN_ROUND_DEG = 90;
const FAN_ROUND_MS = 420;
const FAN_FOR_MS = 3_500;
const BARS_ROUND_MS = 800;
const BARS_FOR_MS = 4_000;
/** A flame flickers between full and this part of it. */
const FLAME_LOW = 0.55;
const FLAME_ROUND_MS = 900;
const FLAME_FOR_MS = 3_000;
/** A cover on its way: its slats run the way it goes, for at most as long as a slow one takes. */
const COVER_ROUND_MS = 1_200;
const COVER_FOR_MS = 40_000;
const FULL = 100;
/** A device that did not do it shakes its head. */
const SHAKE_MS = 500;
const SHAKE_TURNS = 3;
const SHAKE_PX = 3;

export function movingLook(device: HaDevice, motion: HomeMotion): IconLook {
  const { id, state } = device;
  if (device.domain === "cover" && (state === "opening" || state === "closing")) {
    const part = motion.loop(`cover:${id}`, true, COVER_ROUND_MS, COVER_FOR_MS);
    if (part !== null) return deviceLook(device, FULL * (state === "opening" ? part : 1 - part));
  }
  const look = deviceLook(device, motion.glide(`level:${id}`, shownLevel(device)));
  if (device.domain === "fan") {
    const part = motion.loop(`fan:${id}`, isOn(device), FAN_ROUND_MS, FAN_FOR_MS);
    return part === null ? look : { ...look, turn: part * FAN_ROUND_DEG };
  }
  if (device.domain === "media_player" && state === "playing") {
    const part = motion.loop(`bars:${id}`, true, BARS_ROUND_MS, BARS_FOR_MS);
    return part === null ? look : { ...look, icon: `bars-${Math.floor(part * BARS_PHASE_COUNT)}` };
  }
  if (climateAction(device) === "heating") {
    const part = motion.loop(`flame:${id}`, true, FLAME_ROUND_MS, FLAME_FOR_MS);
    return part === null ? look : { ...look, fill: 1 - (1 - FLAME_LOW) * Math.sin(part * Math.PI) };
  }
  return look;
}

/** How far sideways a device's icon is while it shakes its head. */
export function shake(device: HaDevice, motion: HomeMotion): number {
  const part = motion.since(failedKey(device.id), SHAKE_MS);
  return part === null ? 0 : Math.round(SHAKE_PX * Math.sin(part * SHAKE_TURNS * 2 * Math.PI) * (1 - part));
}

export function drawIcon(image: GrayImage, look: IconLook, x: number, y: number, size: number): void {
  const icon = homeIcon(look, size);
  if (icon) image.drawImage(icon, Math.round(x), Math.round(y));
}

/** Between a summary's icon and its word, and between one such pair and the next. */
const ICON_GAP = 6;
const PART_GAP = 18;

export type SummaryPart = { look: IconLook; text: string; value: number };

/** Icons with a word each, in a line: "5 on", "20.5°", "2 open". What does not fit is left out. */
export function drawSummary(image: GrayImage, font: UiFont, parts: readonly SummaryPart[], x: number, y: number, width: number, iconSize: number): void {
  const iconY = y + ((font.lineHeight - iconSize) >> 1);
  let left = x;
  for (const { look, text, value } of parts) {
    const taken = iconSize + ICON_GAP + Math.ceil(font.measureText(text));
    if (left + taken > x + width) return;
    drawIcon(image, look, left, iconY, iconSize);
    image.drawText(font, left + iconSize + ICON_GAP, y, text, value);
    left += taken + PART_GAP;
  }
}
