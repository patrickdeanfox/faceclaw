/**
 * Halo: the look of every Faceclaw screen. One wheel
 * on the right edge for navigation, big calm type, an empty middle, a thin
 * top row, and one quiet hint line naming what the ring does.
 *
 * This module holds the design's numbers (tones, sizes, the wheel's
 * geometry) and the painters every screen shares, so a shell overlay, an
 * in-process app and a worker app draw the same rows, readouts and wheel.
 * It imports nothing from the shell, so worker apps may use it.
 */
import { GrayImage, type UiFont } from "../../graphics/image";
import { getFont } from "../../graphics/bdffont";
import { TtfFont } from "../../graphics/ttf-font";
import { installedFontPath } from "../../graphics/installed-fonts";
import { getDefaultSmallFont, getUiFontSelection } from "../../graphics/ui-fonts";
import { GLASSES_TYPE_KEY } from "../../graphics/screen-size";
import { getBooleanSetting, getStringSetting } from "../../native/settings-store";
import { truncateText, wrapText } from "../../graphics/textwrap";
import { centeredTextY } from "../metrics";
import { setHaloHintReader } from "../gestures";
import { setHeadGestureReader } from "./intents";
import { fillHaloPill, HALO_BRIGHT, HALO_DIM, HALO_FAINT, HALO_INK, outlineHaloPill } from "./halo-pill";

export { fillHaloPill, HALO_BRIGHT, HALO_DIM, HALO_FAINT, HALO_INK, outlineHaloPill } from "./halo-pill";

// ---- Whether Halo is on ----

/**
 * The app switcher position's setting, read from the store so that this
 * module stays a leaf (list code and worker apps use it). Keep in sync with
 * dashboard-settings.ts appSwitcherPositionSetting: its key, its "halo"
 * value and default, and the RayNeo iO's "left" default.
 */
const SWITCHER_POSITION_KEY = "display.appSwitcherPosition";
const HALO_POSITION = "halo";

/**
 * Whether screens draw in Halo's style: with Halo's wheel as the app
 * switcher (Settings > Customization > App switcher position), the default.
 * The shell's own test is geometry.ts haloChrome; the two agree.
 */
export function haloStyle(): boolean {
  const stored = getStringSetting(SWITCHER_POSITION_KEY, "");
  if (stored) return stored === HALO_POSITION;
  return getStringSetting(GLASSES_TYPE_KEY, "g2") !== "rayneo-io";
}

// Hint lines everywhere (gestures.ts gestureHints) follow the same switch.
setHaloHintReader(haloStyle);

/**
 * The Head gestures setting, read from the store for the same reason. Keep in
 * sync with head-gesture-settings.ts headGesturesSetting: its key and default.
 */
const HEAD_GESTURES_KEY = "gestures.headGestures";
// Hint lines name the head gestures while they are on ("Tap or nod").
setHeadGestureReader(() => getBooleanSetting(HEAD_GESTURES_KEY, false));

// ---- Type: one family at a few sizes, scaled with the UI font ----

/**
 * Halo's type roles, in pixels at the default 16px UI font. Each scales with
 * the size picked in Settings > Display > Font, so a larger UI font grows
 * the whole design together.
 */
const HALO_TYPE_SIZES = {
  /** Top row, labels, hints. */
  caption: 13,
  /** Rows and body text. */
  body: 16,
  /** A detail line under a readout. */
  lead: 18,
  /** The wheel pointer's name. */
  name: 30,
  /** A sentence shown large, such as live voice text. */
  sentence: 34,
  /** The big readout: 2:10, 54°. */
  readout: 72,
} as const;
export type HaloType = keyof typeof HALO_TYPE_SIZES;

/** The UI font size Halo's sizes are drawn for. */
const HALO_BASE_SIZE = 16;
/** Bitmap stand-ins for each role when the UI font is a bitmap face. */
const HALO_BITMAP_FACES: Record<HaloType, Parameters<typeof getFont>[0]> = {
  caption: "terminus12", body: "terminus16", lead: "terminus16", name: "terminus24", sentence: "terminus32", readout: "terminus32",
};

const haloFontCache = new Map<string, UiFont>();

/** The UI font's family at a Halo role's size (see HALO_TYPE_SIZES). */
export function haloFont(role: HaloType): UiFont {
  if (role === "body") return getDefaultSmallFont();
  const selection = getUiFontSelection();
  if (selection.kind === "ttf") {
    const size = Math.round((HALO_TYPE_SIZES[role] * selection.size) / HALO_BASE_SIZE);
    const key = `${selection.file}@${size}`;
    const cached = haloFontCache.get(key);
    if (cached) return cached;
    const font = TtfFont.load(installedFontPath(selection.file), size);
    if (font) {
      haloFontCache.set(key, font);
      return font;
    }
  }
  return getFont(HALO_BITMAP_FACES[role]);
}

// ---- Layout: numbers on the G2's 576 x 288 band ----

/** Content's left edge, and the gap kept from a window's right edge. */
export const HALO_MARGIN = 20;
/** The top row: its text's top, and its height. */
export const HALO_TOP_ROW_Y = 8;
export const HALO_TOP_ROW_HEIGHT = 20;
/** Gap between items in the top row. */
export const HALO_TOP_ROW_GAP = 14;
/** The hint line's distance from the bottom edge to its text's bottom. */
export const HALO_HINT_BOTTOM = 10;
/** Height of a row at the default font; rows grow with the font (haloRowHeight). */
const HALO_ROW_PADDING = 11;
/** Gap between rows in a column. */
export const HALO_ROW_GAP = 3;
/** Text inset inside a row. */
export const HALO_ROW_INSET = 12;
/** A row's outline when it marks the current value or the section you are in. */
export const HALO_OUTLINE_WIDTH = 2;
/** The popup card's corner radius and its time line's thickness. */
export const HALO_CARD_RADIUS = 18;
export const HALO_CARD_LINE = 3;
/** Separator between hint items and between top-row path parts. */
export const HALO_SEPARATOR = " · ";

/** Height of one Halo row in a font: its line plus even room above and below. */
export function haloRowHeight(font: UiFont = getDefaultSmallFont()): number {
  return font.lineHeight + HALO_ROW_PADDING;
}

// ---- The wheel ----

/**
 * The wheel: a circle whose centre is far off the right edge, so only a
 * shallow arc shows. Stops sit HALO_WHEEL_STEP_DEG apart; the pointer is the
 * middle stop. All in pixels, relative to the wheel's strip.
 */
export const HALO_WHEEL_RADIUS = 400;
/** How far the arc's leftmost point is from the strip's right edge. */
export const HALO_WHEEL_REACH = 40;
export const HALO_WHEEL_STEP_DEG = 8;
/** The pointer's ring and icon, and every other stop's. */
export const HALO_POINTER_SIZE = 44;
export const HALO_POINTER_ICON = 24;
export const HALO_STOP_SIZE = 32;
export const HALO_STOP_ICON = 16;
/** The "this app is open" dot, and the dot at rest. */
export const HALO_OPEN_DOT = 5;
export const HALO_REST_DOT = 6;
/** Gap between a stop's ring and its open dot. */
const HALO_OPEN_DOT_GAP = 4;
/** How far left of its strip the wheel draws: the pointer's open dot. */
export const HALO_WHEEL_OVERHANG = 10;
/** Stops shown at once at most: two either side of the pointer. */
export const HALO_WHEEL_REACH_STOPS = 2;

/** Centre of a wheel stop `k` steps from the pointer (k = 0), in the coordinates of a strip whose right edge is `right` and middle is `middle`. */
export function haloStopCenter(k: number, right: number, middle: number): { x: number; y: number } {
  const angle = (k * HALO_WHEEL_STEP_DEG * Math.PI) / 180;
  const centerX = right - HALO_WHEEL_REACH + HALO_WHEEL_RADIUS;
  return { x: Math.round(centerX - HALO_WHEEL_RADIUS * Math.cos(angle)), y: Math.round(middle + HALO_WHEEL_RADIUS * Math.sin(angle)) };
}

/** The wheel's hairline from `top` to `bottom` (rows), antialiased over two columns. */
export function drawHaloArc(image: GrayImage, right: number, middle: number, top: number, bottom: number, value = HALO_FAINT): void {
  const centerX = right - HALO_WHEEL_REACH + HALO_WHEEL_RADIUS;
  for (let y = Math.max(0, top); y < Math.min(image.height, bottom); y++) {
    const dy = y + 0.5 - middle;
    const x = centerX - Math.sqrt(Math.max(0, HALO_WHEEL_RADIUS * HALO_WHEEL_RADIUS - dy * dy));
    const left = Math.floor(x), share = x - left;
    blendMax(image, left, y, Math.round(value * (1 - share)));
    blendMax(image, left + 1, y, Math.round(value * share));
  }
}

function blendMax(image: GrayImage, x: number, y: number, value: number): void {
  if (x < 0 || x >= image.width || value <= 1) return;
  if (image.getPixel(x, y) < value) image.setPixel(x, y, value);
}

/**
 * One stop on the wheel: its icon at a given size, whether its app is open,
 * and (in the picker and switcher) its name and live line.
 */
export type HaloStop = { icon: ((size: number) => GrayImage | null) | null; open?: boolean; label?: string; detail?: string };

/**
 * Draw one stop with its centre at (x, y): a ring and an icon, bright and
 * large at the pointer, faint and small elsewhere; filled when `filled`
 * (the switcher has focus on it). An open app gets a dot to its left.
 */
export function drawHaloStop(image: GrayImage, stop: HaloStop, x: number, y: number, pointer: boolean, filled = false): void {
  const size = pointer ? HALO_POINTER_SIZE : HALO_STOP_SIZE;
  const iconSize = pointer ? HALO_POINTER_ICON : HALO_STOP_ICON;
  const left = x - (size >> 1), top = y - (size >> 1);
  image.fillRoundedRect(left, top, size, size, filled ? HALO_BRIGHT : HALO_INK, size >> 1);
  drawHaloRing(image, left, top, size, pointer ? HALO_BRIGHT : HALO_FAINT);
  const drawn = stop.icon?.(iconSize);
  if (drawn) {
    const icon = fitIcon(drawn, iconSize);
    const tinted = tintIcon(icon, filled ? HALO_INK : pointer ? HALO_BRIGHT : HALO_DIM, filled);
    image.drawImage(tinted, x - (tinted.width >> 1), y - (tinted.height >> 1));
  }
  if (stop.open) {
    image.fillRoundedRect(left - HALO_OPEN_DOT_GAP - HALO_OPEN_DOT, y - (HALO_OPEN_DOT >> 1), HALO_OPEN_DOT, HALO_OPEN_DOT, HALO_BRIGHT, HALO_OPEN_DOT);
  }
}

/** A 2px ring (the design's 1.5px stroke, rounded to whole pixels). */
export function drawHaloRing(image: GrayImage, left: number, top: number, size: number, value: number): void {
  image.drawRoundedRect(left, top, size, size, value, size >> 1);
  image.drawRoundedRect(left + 1, top + 1, size - 2, size - 2, value, (size >> 1) - 1);
}

/** The wheel at rest: the hairline and one dot at the pointer. */
export function drawHaloRestingWheel(image: GrayImage, right: number, middle: number, top: number, bottom: number): void {
  drawHaloArc(image, right, middle, top, bottom);
  const center = haloStopCenter(0, right, middle);
  image.fillRoundedRect(center.x - (HALO_REST_DOT >> 1), center.y - (HALO_REST_DOT >> 1), HALO_REST_DOT, HALO_REST_DOT, HALO_BRIGHT, HALO_REST_DOT);
}

/**
 * The wheel with `stops` around a pointer at index `pointer`: up to
 * `reach` stops either side, clipped to rows [top, bottom). With `labels`,
 * each stop's name sits to its left, right-aligned: the pointer's large
 * with its live line under it, the others dim. Returns the left edge of the
 * widest label drawn (or of the wheel), so a caller can black out what is
 * behind them.
 */
export function drawHaloWheel(image: GrayImage, options: {
  stops: readonly HaloStop[];
  pointer: number;
  right: number;
  middle: number;
  top: number;
  bottom: number;
  reach?: number;
  labels?: boolean;
  filled?: boolean;
  /** Whether turning past an end wraps round (the picker) or stops (the switcher). */
  wraps?: boolean;
}): void {
  const { stops, pointer, right, middle, top, bottom } = options;
  const reach = options.reach ?? HALO_WHEEL_REACH_STOPS;
  drawHaloArc(image, right, middle, top, bottom);
  const count = stops.length;
  const nameFont = haloFont("name"), captionFont = haloFont("caption"), bodyFont = getDefaultSmallFont();
  for (let k = -reach; k <= reach; k++) {
    let index = pointer + k;
    if (options.wraps && count > 2 * reach) index = ((index % count) + count) % count;
    const stop = stops[index];
    if (!stop) continue;
    const center = haloStopCenter(k, right, middle);
    const size = k === 0 ? HALO_POINTER_SIZE : HALO_STOP_SIZE;
    if (center.y - (size >> 1) < top || center.y + (size >> 1) > bottom) continue;
    drawHaloStop(image, stop, center.x, center.y, k === 0, k === 0 && !!options.filled);
    if (!options.labels || !stop.label) continue;
    const labelRight = center.x - (size >> 1) - (stop.open ? HALO_OPEN_DOT + 2 * HALO_OPEN_DOT_GAP : HALO_OPEN_DOT_GAP) - HALO_ROW_INSET;
    const maxWidth = labelRight - HALO_MARGIN;
    if (k === 0) {
      const name = truncateText(nameFont, stop.label, maxWidth);
      const detail = stop.detail ? truncateText(captionFont, stop.detail, maxWidth) : "";
      const blockHeight = nameFont.lineHeight + (detail ? captionFont.lineHeight : 0);
      const nameTop = center.y - (blockHeight >> 1);
      image.drawText(nameFont, labelRight - Math.ceil(nameFont.measureText(name)), nameTop, name, HALO_BRIGHT);
      if (detail) {
        image.drawText(captionFont, labelRight - Math.ceil(captionFont.measureText(detail)), nameTop + nameFont.lineHeight, detail, HALO_DIM);
      }
    } else {
      const name = truncateText(bodyFont, stop.label, maxWidth);
      image.drawText(bodyFont, labelRight - Math.ceil(bodyFont.measureText(name)), center.y - (bodyFont.lineHeight >> 1), name, HALO_DIM);
    }
  }
}

// ---- Icons ----

const tintCache = new WeakMap<GrayImage, Map<number, GrayImage>>();

/**
 * An icon recoloured to one tone: its ink scaled so full ink is `value`.
 * `solid` gives transparent pixels a black of their own (for an icon on a
 * filled stop, where the ink is the dark part).
 */
export function tintIcon(icon: GrayImage, value: number, solid = false): GrayImage {
  if (value === HALO_BRIGHT && !solid) return icon;
  let byValue = tintCache.get(icon);
  if (!byValue) tintCache.set(icon, byValue = new Map());
  const key = solid ? -value : value;
  const cached = byValue.get(key);
  if (cached) return cached;
  const source = icon.hasDeferredDraws() ? icon.withDrawsBaked() : icon;
  const out = new GrayImage(source.width, source.height, 0);
  for (let i = 0; i < source.pixels.length; i++) {
    const ink = source.pixels[i]!;
    if (solid) {
      // Ink becomes dark on the bright stop; the rest is left for the fill.
      out.pixels[i] = ink > 0 ? Math.max(HALO_INK, Math.round(HALO_BRIGHT - (ink * (HALO_BRIGHT - value)) / HALO_BRIGHT)) : 0;
    } else {
      out.pixels[i] = ink > 0 ? Math.max(HALO_INK, Math.round((ink * value) / HALO_BRIGHT)) : 0;
    }
  }
  byValue.set(key, out);
  return out;
}

const fitCache = new WeakMap<GrayImage, Map<number, GrayImage>>();

/** An icon no larger than `size`: as it is when it fits, else scaled down by sampling. */
function fitIcon(icon: GrayImage, size: number): GrayImage {
  if (icon.width <= size && icon.height <= size) return icon;
  let bySize = fitCache.get(icon);
  if (!bySize) fitCache.set(icon, bySize = new Map());
  const cached = bySize.get(size);
  if (cached) return cached;
  const source = icon.hasDeferredDraws() ? icon.withDrawsBaked() : icon;
  const scale = Math.max(source.width, source.height) / size;
  const width = Math.max(1, Math.round(source.width / scale)), height = Math.max(1, Math.round(source.height / scale));
  const out = new GrayImage(width, height, 0);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    // Box filter: the brightest of the source pixels this one covers keeps thin strokes.
    let best = 0;
    for (let sy = Math.floor(y * scale); sy < Math.min(source.height, Math.ceil((y + 1) * scale)); sy++) {
      for (let sx = Math.floor(x * scale); sx < Math.min(source.width, Math.ceil((x + 1) * scale)); sx++) {
        best = Math.max(best, source.pixels[sy * source.width + sx]!);
      }
    }
    out.pixels[y * width + x] = best;
  }
  bySize.set(size, out);
  return out;
}

// ---- Rows ----

/** How a row shows: filled (selected), outlined (current value, or the section you are in), plain, or dim (a preview). */
export type HaloRowState = "selected" | "marked" | "plain" | "dim";

/**
 * One row: a label on the left and an optional value on the right, in the
 * state's look. Selected rows are filled (fillHaloPill), so draw a selected
 * row after anything else in its box.
 */
export function drawHaloRow(image: GrayImage, x: number, y: number, width: number, height: number, label: string, value = "", state: HaloRowState = "plain", font: UiFont = getDefaultSmallFont()): void {
  const valueFont = haloFont("caption");
  const textY = centeredTextY(font, y, height);
  const valueWidth = value ? Math.ceil(valueFont.measureText(value)) : 0;
  const labelWidth = width - 2 * HALO_ROW_INSET - (valueWidth ? valueWidth + HALO_ROW_INSET : 0);
  image.drawText(font, x + HALO_ROW_INSET, textY, truncateText(font, label, labelWidth), state === "dim" ? HALO_DIM : HALO_BRIGHT);
  if (value) {
    image.drawText(valueFont, x + width - HALO_ROW_INSET - valueWidth, centeredTextY(valueFont, y, height), value, HALO_DIM);
  }
  if (state === "selected") fillHaloPill(image, x, y, width, height);
  else if (state === "marked") outlineHaloPill(image, x, y, width, height);
}

// ---- Readouts, the top row and the hint ----

/**
 * The big readout: a small label, the value large, and one line of meaning
 * under it. `size` "sentence" is for a line of words, such as live voice
 * text, which wraps. Returns the y under the last line.
 */
export function drawHaloReadout(image: GrayImage, x: number, y: number, width: number, readout: { label?: string; value: string; detail?: string; size?: "readout" | "sentence" }): number {
  const labelFont = haloFont("caption"), valueFont = haloFont(readout.size ?? "readout"), detailFont = haloFont("lead");
  let top = y;
  if (readout.label) {
    image.drawText(labelFont, x, top, truncateText(labelFont, readout.label, width), HALO_DIM);
    top += labelFont.lineHeight + 2;
  }
  const lines = readout.size === "sentence" ? wrapText(valueFont, readout.value, width).slice(-3) : [truncateText(valueFont, readout.value, width)];
  for (const line of lines) {
    image.drawText(valueFont, x, top, line, HALO_BRIGHT);
    top += valueFont.lineHeight;
  }
  if (readout.detail) {
    top += 2;
    image.drawText(detailFont, x, top, truncateText(detailFont, readout.detail, width), HALO_DIM);
    top += detailFont.lineHeight;
  }
  return top;
}

/** The top row's text: where you are on the left, and whatever `right` holds right-aligned at `right`. */
export function drawHaloTopRow(image: GrayImage, left: number, right: number, top: number, where: string, trailing = ""): void {
  const font = haloFont("caption");
  const textY = centeredTextY(font, top, HALO_TOP_ROW_HEIGHT);
  const trailingWidth = trailing ? Math.ceil(font.measureText(trailing)) : 0;
  if (trailing) image.drawText(font, right - trailingWidth, textY, trailing, HALO_DIM);
  const room = right - left - (trailingWidth ? trailingWidth + HALO_TOP_ROW_GAP : 0);
  if (where) image.drawText(font, left, textY, truncateText(font, where, room), HALO_DIM);
}

/** The hint line at the bottom left of a box `height` tall whose top is `top`. */
export function drawHaloHint(image: GrayImage, left: number, top: number, height: number, width: number, hint: string): void {
  if (!hint) return;
  const font = haloFont("caption");
  image.drawText(font, left, top + height - HALO_HINT_BOTTOM - font.lineHeight, truncateText(font, hint, width), HALO_DIM);
}

/** Height the hint line takes from the bottom of its box, including its margin. */
export function haloHintHeight(): number {
  return haloFont("caption").lineHeight + HALO_HINT_BOTTOM + 4;
}

/** A time line that shrinks as `remaining` (1..0) runs out, on a faint track. */
export function drawHaloTimeLine(image: GrayImage, x: number, y: number, width: number, remaining: number): void {
  image.fillRoundedRect(x, y, width, HALO_CARD_LINE, HALO_FAINT, HALO_CARD_LINE);
  const filled = Math.round(width * Math.max(0, Math.min(1, remaining)));
  if (filled > 0) image.fillRoundedRect(x, y, filled, HALO_CARD_LINE, HALO_BRIGHT, HALO_CARD_LINE);
}
