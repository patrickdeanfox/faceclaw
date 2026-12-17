import { GrayImage } from "../../graphics/image";
import { GESTURE_CLICK, GESTURE_DOUBLE_CLICK, GESTURE_SCROLL, gestureHints, type InputEvent } from "../../ui/gestures";
import { drawHaloHint, drawHaloReadout, HALO_BRIGHT, HALO_FAINT, HALO_MARGIN, HALO_ROW_INSET, haloHintHeight, haloStyle } from "../../ui/halo/halo";
import { type Layer, type LayerContext } from "../../ui/layers";
import { openClimateModes, runAction, tapDevice } from "./ha-actions";
import { homeAssistant } from "./ha-client";
import { drawIcon, movingLook, shake } from "./ha-look";
import { climateModes, climateNow, levelAction, levelOf, levelText, stateLabel, stepLevel, tapAction, type HaDevice, type HaLevel } from "./ha-model";
import { type HomeMotion } from "./ha-motion";

/** Turning several steps sends one command, this long after the last of them. */
const SEND_AFTER_MS = 300;
/** The dial keeps showing what was asked for until the device has had time to answer. */
const HOLD_MS = 2_000;

// ---- the dial: a ring open at the bottom ----
const DIAL_MAX_RADIUS = 84;
const DIAL_WIDTH = 7;
const DIAL_START_DEG = 135;
const DIAL_SWEEP_DEG = 270;
/** The mark of the temperature it is now, across the ring of the one that is wanted. */
const TICK_DEG = 2.5;
const TICK_REACH = 5;
const TICK_VALUE = 170;
/** The icon inside, as a part of the dial's radius. */
const ICON_SHARE = 0.72;
const TEXT_GAP = 34;
/** Room over the readout, as a part of the dial's height. */
const TEXT_TOP_SHARE = 0.14;

/** How much of a pixel `distance` inside an edge is covered. */
function cover(distance: number): number {
  return Math.min(1, Math.max(0, distance + 0.5));
}

/** The ring, bright up to `part` (0 to 1) of the way round, with a mark at `tick`. */
export function drawDial(image: GrayImage, centerX: number, centerY: number, radius: number, part: number, tick: number | null): void {
  const reach = radius + TICK_REACH;
  for (let y = Math.floor(centerY - reach); y <= centerY + reach; y++) for (let x = Math.floor(centerX - reach); x <= centerX + reach; x++) {
    const dx = x - centerX, dy = y - centerY, distance = Math.sqrt(dx * dx + dy * dy);
    if (distance < radius - DIAL_WIDTH - TICK_REACH || distance > reach) continue;
    const along = ((Math.atan2(dy, dx) * 180) / Math.PI - DIAL_START_DEG + 720) % 360;
    const onRing = Math.min(cover(radius - distance), cover(distance - (radius - DIAL_WIDTH)));
    // Pixels along the ring, for the soft ends of what is lit.
    const perDegree = (distance * Math.PI) / 180;
    let value = 0;
    if (along <= DIAL_SWEEP_DEG) value = onRing * HALO_FAINT;
    const lit = part > 0 ? cover((part * DIAL_SWEEP_DEG - along) * perDegree) : 0;
    if (along <= DIAL_SWEEP_DEG) value = Math.max(value, onRing * lit * HALO_BRIGHT);
    if (tick !== null && Math.abs(along - tick * DIAL_SWEEP_DEG) <= TICK_DEG) value = Math.max(value, TICK_VALUE);
    if (value >= 1) image.setPixel(x, y, Math.round(value));
  }
}

/**
 * One device, large: its icon inside a dial, and how much of it there is.
 * Swipe for more or less, tap to switch it (or to choose what a thermostat
 * does), double tap to go back.
 */
export class HomeAdjustLayer implements Layer {
  private wanted: { value: number; until: number } | null = null;
  private sendTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly id: string, readonly heading: string, private readonly key: number, private readonly motion: HomeMotion) {
    motion.arrive();
  }

  private device(): HaDevice | null {
    return homeAssistant.snapshot().devices.find((device) => device.id === this.id) ?? null;
  }

  /** Where the dial stands: what was turned to, for as long as that takes to arrive. */
  private value(level: HaLevel): number {
    if (this.wanted && Date.now() >= this.wanted.until) this.wanted = null;
    return this.wanted?.value ?? level.value;
  }

  paint(ctx: LayerContext): GrayImage {
    const { width, height, padding } = ctx.stack.getBaseSize();
    const image = new GrayImage(width, height, 0);
    const device = this.device(), level = device && levelOf(device);
    const left = padding.left + HALO_ROW_INSET, top = padding.top;
    const bottom = height - haloHintHeight();
    const textRight = width - Math.max(padding.right, HALO_MARGIN);
    if (!device || !level) {
      drawHaloReadout(image, left, top, textRight - left, { label: this.heading, value: device ? stateLabel(device) : "Not there", size: "sentence" });
      drawHaloHint(image, left, 0, height, textRight - left, gestureHints([[GESTURE_CLICK, "switch"], [GESTURE_DOUBLE_CLICK, "back"]]));
      return image;
    }
    const radius = Math.min(DIAL_MAX_RADIUS, (bottom - top) >> 1);
    const centerX = left + radius, centerY = (top + bottom) >> 1;
    const value = this.value(level), part = (one: number) => Math.min(1, Math.max(0, (one - level.min) / (level.max - level.min)));
    const now = climateNow(device);
    drawDial(image, centerX, centerY, radius, this.motion.glide(`dial:${this.id}`, part(value)), now === null ? null : part(now));
    const iconSize = Math.round(radius * ICON_SHARE);
    drawIcon(image, movingLook(device, this.motion), centerX - iconSize / 2 + shake(device, this.motion), centerY - iconSize / 2, iconSize);
    const textX = centerX + radius + TEXT_GAP;
    drawHaloReadout(image, textX, Math.round(centerY - radius + 2 * radius * TEXT_TOP_SHARE), textRight - textX,
      // Halo's top row has the name already.
      { label: haloStyle() ? device.area : device.name, value: levelText(level, value), detail: stateLabel(device) });
    drawHaloHint(image, left, 0, height, textRight - left, gestureHints([[GESTURE_SCROLL, "change"],
      [GESTURE_CLICK, climateModes(device).length > 0 ? "choose what it does" : "switch"], [GESTURE_DOUBLE_CLICK, "back"]]));
    return image;
  }

  handleInput(event: InputEvent, ctx: LayerContext): void {
    const device = this.device();
    switch (event.type) {
      case "scroll-up":
      case "scroll-down": {
        const level = device && levelOf(device);
        if (!level) return;
        const value = stepLevel(level, this.value(level), event.type === "scroll-up" ? 1 : -1);
        this.wanted = { value, until: Date.now() + SEND_AFTER_MS + HOLD_MS };
        if (this.sendTimer !== null) clearTimeout(this.sendTimer);
        this.sendTimer = setTimeout(() => this.send(), SEND_AFTER_MS);
        return;
      }
      case "click":
        if (!device) return;
        this.send();
        this.wanted = null;
        if (tapAction(device)) tapDevice(ctx, device, this.key, this.motion);
        else openClimateModes(ctx, device, this.key, this.motion);
        return;
      case "double-click":
        ctx.stack.pop();
        return;
      default:
        return;
    }
  }

  /** Leaving at once after a turn still sends it. */
  onRemoved(): void {
    this.send();
  }

  private send(): void {
    if (this.sendTimer === null) return;
    clearTimeout(this.sendTimer);
    this.sendTimer = null;
    const device = this.device();
    const action = device && this.wanted && levelAction(device, this.wanted.value);
    if (action) void runAction([device], action, this.key, this.motion);
  }
}
