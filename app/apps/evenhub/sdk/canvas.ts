/**
 * The app SDK's free-drawing canvas: turns one frame of drawing operations,
 * sent by the page-side SDK script (sdk/shim.ts), into the window's image.
 *
 * A frame is a JSON array of operations, each an array whose first element
 * names it. The operation names, argument order and limits here must be kept
 * in sync with the script in sdk/shim.ts, which produces them.
 *
 * Nothing in a frame is trusted: every operation is checked, and one that is
 * malformed or over a limit is skipped rather than drawn partly.
 */
import { GrayImage, nibbleToGray } from "../../../graphics/image";
import { drawCompanion } from "../../../ui/companion/blob";
import { poseAt, type CompanionMood } from "../../../ui/companion/poses";
import { fillHaloPill } from "../../../ui/halo/halo-pill";
import { MOODS } from "../../../ui/voice-moods";

/** Operation names. Keep in sync with the OP table in sdk/shim.ts. */
export const SDK_OP = {
  line: "ln",
  fillRect: "fr",
  strokeRect: "sr",
  fillRoundRect: "frr",
  strokeRoundRect: "srr",
  fillCircle: "fc",
  strokeCircle: "sc",
  fillTriangle: "ft",
  text: "tx",
  bitmap4: "b4",
  bitmap1: "b1",
  highlight: "hl",
  companion: "cp",
} as const;

/** Per-frame budgets. Keep in sync with LIMITS in sdk/shim.ts. */
export const SDK_MAX_OPS = 512;
export const SDK_MAX_TEXT_OPS = 64;
export const SDK_MAX_IMAGE_OPS = 64;
export const SDK_MAX_IMAGE_PIXELS = 131072;
export const SDK_MAX_TEXT_LENGTH = 2000;

/** The brightest level an app can ask for; levels are 0 (off) to this. */
export const SDK_MAX_GRAY = 15;
/** In a 4-bit bitmap this level is not drawn, so sprites can have holes. */
export const SDK_BITMAP4_TRANSPARENT = 15;
/** A one-colour mask may be at most this many pixels on a side. */
export const SDK_BITMAP1_MAX_SIDE = 64;

/** Font indexes an app passes to text(): pixel sizes. Keep in sync with FONTS in sdk/shim.ts. */
/**
 * Pixel sizes of sdk.FONTS: BODY, SMALL, LARGE, TITLE, then Halo's CAPTION
 * (labels and hint lines) and READOUT (the big value). Keep in sync with
 * FONTS in sdk/shim.ts and sdk/faceclaw-sdk.d.ts.
 */
export const SDK_FONT_SIZES = [24, 18, 32, 40, 14, 72] as const;

/** The companion's square, in pixels on a side, and the moods it has. Keep in sync with COMPANION in sdk/shim.ts. */
export const SDK_COMPANION_MIN_SIZE = 24;
export const SDK_COMPANION_MAX_SIZE = 200;
const SDK_COMPANION_MOODS: readonly CompanionMood[] = ["resting", ...MOODS];
const MS_PER_S = 1000;

export const SDK_ALIGN_LEFT = 0;
export const SDK_ALIGN_CENTER = 1;
export const SDK_ALIGN_RIGHT = 2;

/** Coordinates beyond this are refused, so arithmetic on them cannot overflow. */
const MAX_COORDINATE = 4096;

export type SdkFrame = readonly (readonly unknown[])[];

/** What text is drawn with: the part of a container text face (fonts.ts) the canvas uses. */
export type SdkTextFace = {
  readonly lineHeight: number;
  measureLine(text: string): number;
  /** Break text into lines no wider than maxWidth. */
  wrap(text: string, maxWidth: number): string[];
  drawText(image: GrayImage, x: number, y: number, text: string, value?: number): void;
};

export type SdkCanvasFonts = (fontIndex: number) => SdkTextFace;

export type SdkPaintResult = {
  image: GrayImage;
  /** Operations left out because they were malformed or over a budget. */
  skipped: number;
};

/** A frame as received, or null when it is not an array of operations at all. */
export function parseSdkFrame(raw: unknown): SdkFrame | null {
  if (!Array.isArray(raw)) return null;
  for (const op of raw) if (!Array.isArray(op)) return null;
  return raw as SdkFrame;
}

/** Paint one frame at the window's size. */
export function paintSdkFrame(
  frame: SdkFrame,
  size: { width: number; height: number },
  fonts: SdkCanvasFonts,
): SdkPaintResult {
  const image = new GrayImage(size.width, size.height, 0);
  let skipped = Math.max(0, frame.length - SDK_MAX_OPS);
  let textOps = 0;
  let imageOps = 0;
  let imagePixels = 0;
  const count = Math.min(frame.length, SDK_MAX_OPS);
  for (let i = 0; i < count; i++) {
    const op = frame[i]!;
    const name = op[0];
    let drawn = false;
    switch (name) {
      case SDK_OP.line: {
        const a = integers(op, 1, 6);
        if (a && validGray(a[5]!)) drawn = drawThickLine(image, a[0]!, a[1]!, a[2]!, a[3]!, a[4]!, gray(a[5]!));
        break;
      }
      case SDK_OP.fillRect: {
        const a = integers(op, 1, 5);
        if (a && validGray(a[4]!)) drawn = fillRoundRect(image, a[0]!, a[1]!, a[2]!, a[3]!, 0, gray(a[4]!));
        break;
      }
      case SDK_OP.strokeRect: {
        const a = integers(op, 1, 6);
        if (a && validGray(a[5]!)) drawn = strokeRoundRect(image, a[0]!, a[1]!, a[2]!, a[3]!, 0, a[4]!, gray(a[5]!));
        break;
      }
      case SDK_OP.fillRoundRect: {
        const a = integers(op, 1, 6);
        if (a && validGray(a[5]!)) drawn = fillRoundRect(image, a[0]!, a[1]!, a[2]!, a[3]!, a[4]!, gray(a[5]!));
        break;
      }
      case SDK_OP.strokeRoundRect: {
        const a = integers(op, 1, 7);
        if (a && validGray(a[6]!)) drawn = strokeRoundRect(image, a[0]!, a[1]!, a[2]!, a[3]!, a[4]!, a[5]!, gray(a[6]!));
        break;
      }
      case SDK_OP.highlight: {
        // Halo's selection: what is drawn in the box turns dark on a bright pill.
        const a = integers(op, 1, 5);
        if (a && a[2]! > 0 && a[3]! > 0 && a[4]! >= 0) {
          const x = Math.max(0, a[0]!), y = Math.max(0, a[1]!);
          const width = Math.min(image.width - x, a[2]! - (x - a[0]!)), height = Math.min(image.height - y, a[3]! - (y - a[1]!));
          if (width > 0 && height > 0) {
            fillHaloPill(image, x, y, width, height, Math.min(a[4]!, width >> 1, height >> 1));
            drawn = true;
          }
        }
        break;
      }
      case SDK_OP.fillCircle: {
        const a = integers(op, 1, 4);
        if (a && validGray(a[3]!) && a[2]! >= 0) {
          drawn = fillRoundRect(image, a[0]! - a[2]!, a[1]! - a[2]!, 2 * a[2]! + 1, 2 * a[2]! + 1, a[2]!, gray(a[3]!));
        }
        break;
      }
      case SDK_OP.strokeCircle: {
        const a = integers(op, 1, 5);
        if (a && validGray(a[4]!) && a[2]! >= 0) {
          drawn = strokeRoundRect(image, a[0]! - a[2]!, a[1]! - a[2]!, 2 * a[2]! + 1, 2 * a[2]! + 1, a[2]!, a[3]!, gray(a[4]!));
        }
        break;
      }
      case SDK_OP.fillTriangle: {
        const a = integers(op, 1, 7);
        if (a && validGray(a[6]!)) {
          drawn = fillPolygon(image, [[a[0]!, a[1]!], [a[2]!, a[3]!], [a[4]!, a[5]!]], gray(a[6]!));
        }
        break;
      }
      case SDK_OP.text: {
        if (textOps >= SDK_MAX_TEXT_OPS) break;
        const a = integers(op, 1, 8);
        const text = op[9];
        if (a && typeof text === "string" && text.length <= SDK_MAX_TEXT_LENGTH && validGray(a[4]!)) {
          drawn = drawTextBox(image, a[0]!, a[1]!, a[2]!, a[3]!, gray(a[4]!), a[5]!, a[6]!, a[7]!, text, fonts);
          if (drawn) textOps++;
        }
        break;
      }
      case SDK_OP.companion: {
        // x, y, size, how long it has been in the mood (ms), the mood.
        if (imageOps >= SDK_MAX_IMAGE_OPS) break;
        const a = integers(op, 1, 3);
        const passed = op[4], mood = SDK_COMPANION_MOODS.find((one) => one === op[5]);
        if (!a || !mood || typeof passed !== "number" || !Number.isFinite(passed) || passed < 0) break;
        const side = a[2]!;
        if (side < SDK_COMPANION_MIN_SIZE || side > SDK_COMPANION_MAX_SIZE || imagePixels + side * side > SDK_MAX_IMAGE_PIXELS) break;
        drawCompanion(image, a[0]!, a[1]!, side, poseAt(mood, passed / MS_PER_S));
        drawn = true;
        imageOps++;
        imagePixels += side * side;
        break;
      }
      case SDK_OP.bitmap4:
      case SDK_OP.bitmap1: {
        if (imageOps >= SDK_MAX_IMAGE_OPS) break;
        const a = integers(op, 1, 4);
        const data = op[5];
        if (!a || typeof data !== "string" || a[2]! <= 0 || a[3]! <= 0) break;
        const pixels = a[2]! * a[3]!;
        if (imagePixels + pixels > SDK_MAX_IMAGE_PIXELS) break;
        if (name === SDK_OP.bitmap4) {
          drawn = drawBitmap4(image, a[0]!, a[1]!, a[2]!, a[3]!, data);
        } else {
          const level = op[6];
          if (typeof level === "number" && validGray(level)) {
            drawn = drawBitmap1(image, a[0]!, a[1]!, a[2]!, a[3]!, data, gray(level));
          }
        }
        if (drawn) {
          imageOps++;
          imagePixels += pixels;
        }
        break;
      }
      default:
        break;
    }
    if (!drawn) skipped++;
  }
  return { image, skipped };
}

/** Characters for renderTextArt, darkest to brightest. */
const TEXT_ART_RAMP = " .:-=+*#%@";

/**
 * A picture of an image in plain text, for a reader that cannot see pixels:
 * `columns` characters wide, each cell showing its brightest pixel. Cells are
 * twice as tall as wide, as characters are, so shapes keep their proportions.
 */
export function renderTextArt(image: GrayImage, columns: number): string {
  const cellWidth = Math.max(1, Math.ceil(image.width / Math.max(1, columns)));
  const cellHeight = cellWidth * 2;
  const rows: string[] = [];
  for (let top = 0; top < image.height; top += cellHeight) {
    let row = "";
    for (let left = 0; left < image.width; left += cellWidth) {
      let brightest = 0;
      for (let y = top; y < Math.min(image.height, top + cellHeight); y++) {
        for (let x = left; x < Math.min(image.width, left + cellWidth); x++) {
          const value = image.getPixel(x, y);
          if (value > brightest) brightest = value;
        }
      }
      row += TEXT_ART_RAMP[Math.min(TEXT_ART_RAMP.length - 1, Math.floor((brightest * TEXT_ART_RAMP.length) / 256))];
    }
    rows.push(row.replace(/\s+$/, ""));
  }
  return rows.join("\n");
}

/** `count` integer arguments starting at `start`, or null if any is missing or out of range. */
function integers(op: readonly unknown[], start: number, count: number): number[] | null {
  const out: number[] = [];
  for (let i = start; i < start + count; i++) {
    const value = op[i];
    if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > MAX_COORDINATE) return null;
    out.push(Math.round(value));
  }
  return out;
}

function validGray(level: number): boolean {
  return Number.isInteger(level) && level >= 0 && level <= SDK_MAX_GRAY;
}

function gray(level: number): number {
  return nibbleToGray(level);
}

/** How far a rounded corner of `radius` cuts into the row `fromEdge` pixels inside the shape. */
function cornerInset(radius: number, fromEdge: number): number {
  if (fromEdge >= radius) return 0;
  const dy = radius - fromEdge - 0.5;
  return Math.round(radius - Math.sqrt(Math.max(0, radius * radius - dy * dy)));
}

/** The filled span [left, right) of a rounded rectangle on row `row` (0-based from its top), or null. */
function roundRectSpan(width: number, height: number, radius: number, row: number): [number, number] | null {
  if (row < 0 || row >= height || width <= 0) return null;
  const inset = cornerInset(radius, Math.min(row, height - 1 - row));
  return inset * 2 >= width ? null : [inset, width - inset];
}

function clampRadius(width: number, height: number, radius: number): number {
  return Math.max(0, Math.min(radius, Math.floor(Math.min(width, height) / 2)));
}

function fillRoundRect(image: GrayImage, x: number, y: number, width: number, height: number, radius: number, value: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const r = clampRadius(width, height, radius);
  if (r === 0) {
    image.fillRect(x, y, width, height, value);
    return true;
  }
  for (let row = 0; row < height; row++) {
    const span = roundRectSpan(width, height, r, row);
    if (span) image.fillRect(x + span[0], y + row, span[1] - span[0], 1, value);
  }
  return true;
}

function strokeRoundRect(
  image: GrayImage, x: number, y: number, width: number, height: number, radius: number, line: number, value: number,
): boolean {
  if (width <= 0 || height <= 0 || line <= 0) return false;
  const innerWidth = width - 2 * line;
  const innerHeight = height - 2 * line;
  if (innerWidth <= 0 || innerHeight <= 0) return fillRoundRect(image, x, y, width, height, radius, value);
  const outerRadius = clampRadius(width, height, radius);
  const innerRadius = clampRadius(innerWidth, innerHeight, outerRadius - line);
  for (let row = 0; row < height; row++) {
    const outer = roundRectSpan(width, height, outerRadius, row);
    if (!outer) continue;
    const inner = roundRectSpan(innerWidth, innerHeight, innerRadius, row - line);
    if (!inner) {
      image.fillRect(x + outer[0], y + row, outer[1] - outer[0], 1, value);
      continue;
    }
    const innerLeft = inner[0] + line;
    const innerRight = inner[1] + line;
    if (innerLeft > outer[0]) image.fillRect(x + outer[0], y + row, innerLeft - outer[0], 1, value);
    if (outer[1] > innerRight) image.fillRect(x + innerRight, y + row, outer[1] - innerRight, 1, value);
  }
  return true;
}

/** Fill a convex polygon by rows, sampling each row at its centre. */
function fillPolygon(image: GrayImage, points: readonly (readonly [number, number])[], value: number): boolean {
  let top = Infinity;
  let bottom = -Infinity;
  for (const [, py] of points) {
    top = Math.min(top, py);
    bottom = Math.max(bottom, py);
  }
  // A row is covered when its centre lies inside the shape: top <= centre < bottom.
  const firstRow = Math.max(0, Math.ceil(top - 0.5));
  const lastRow = Math.min(image.height - 1, Math.ceil(bottom - 0.5) - 1);
  for (let row = firstRow; row <= lastRow; row++) {
    const sampleY = row + 0.5;
    let left = Infinity;
    let right = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i]!;
      const [bx, by] = points[(i + 1) % points.length]!;
      if (ay === by) {
        if (sampleY === ay) {
          left = Math.min(left, ax, bx);
          right = Math.max(right, ax, bx);
        }
        continue;
      }
      if (sampleY < Math.min(ay, by) || sampleY > Math.max(ay, by)) continue;
      const crossing = ax + ((sampleY - ay) * (bx - ax)) / (by - ay);
      left = Math.min(left, crossing);
      right = Math.max(right, crossing);
    }
    if (left > right) continue;
    const startX = Math.round(left);
    const endX = Math.max(startX + 1, Math.round(right));
    image.fillRect(startX, row, endX - startX, 1, value);
  }
  return true;
}

function drawThickLine(image: GrayImage, x0: number, y0: number, x1: number, y1: number, width: number, value: number): boolean {
  if (width <= 0) return false;
  if (width === 1) {
    image.drawLine(x0, y0, x1, y1, value);
    return true;
  }
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length = Math.sqrt(dx * dx + dy * dy);
  if (length === 0) return fillRoundRect(image, x0 - (width >> 1), y0 - (width >> 1), width, width, 0, value);
  const half = width / 2;
  const nx = (-dy / length) * half;
  const ny = (dx / length) * half;
  return fillPolygon(image, [
    [x0 + nx + 0.5, y0 + ny + 0.5],
    [x1 + nx + 0.5, y1 + ny + 0.5],
    [x1 - nx + 0.5, y1 - ny + 0.5],
    [x0 - nx + 0.5, y0 - ny + 0.5],
  ], value);
}

function drawTextBox(
  image: GrayImage, x: number, y: number, width: number, height: number, value: number,
  fontIndex: number, align: number, lineSpacing: number, text: string, fonts: SdkCanvasFonts,
): boolean {
  if (width <= 0 || height <= 0) return false;
  if (fontIndex < 0 || fontIndex >= SDK_FONT_SIZES.length) return false;
  if (align !== SDK_ALIGN_LEFT && align !== SDK_ALIGN_CENTER && align !== SDK_ALIGN_RIGHT) return false;
  const face = fonts(fontIndex);
  const step = lineSpacing > 0 ? lineSpacing : face.lineHeight;
  // Drawn into a box-sized scratch image so the box clips the text.
  const box = new GrayImage(width, height, 0);
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const top = i * step;
    if (top >= height) break;
    const line = lines[i]!;
    if (!line) continue;
    let left = 0;
    if (align !== SDK_ALIGN_LEFT) {
      const slack = width - face.measureLine(line);
      left = align === SDK_ALIGN_CENTER ? Math.floor(slack / 2) : slack;
    }
    face.drawText(box, left, top, line, value);
  }
  image.bitBlt(box.withDrawsBaked(), x, y, { transparentZero: true });
  return true;
}

function decodeBase64(text: string, expectedLength: number): Uint8Array | null {
  // Four characters carry three bytes; reject before decoding anything oversized.
  if (text.length > Math.ceil(expectedLength / 3) * 4 + 4) return null;
  const out = new Uint8Array(expectedLength);
  let bits = 0;
  let bitCount = 0;
  let written = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    let sextet: number;
    if (code >= 65 && code <= 90) sextet = code - 65;
    else if (code >= 97 && code <= 122) sextet = code - 71;
    else if (code >= 48 && code <= 57) sextet = code + 4;
    else if (code === 43) sextet = 62;
    else if (code === 47) sextet = 63;
    else if (code === 61) break;
    else return null;
    bits = (bits << 6) | sextet;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      if (written >= expectedLength) return null;
      out[written++] = (bits >> bitCount) & 0xff;
    }
  }
  return written === expectedLength ? out : null;
}

/** Rows are ceil(width / 2) bytes, left pixel in the high half of each byte. */
function drawBitmap4(image: GrayImage, x: number, y: number, width: number, height: number, data: string): boolean {
  const rowBytes = (width + 1) >> 1;
  const bytes = decodeBase64(data, rowBytes * height);
  if (!bytes) return false;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const packed = bytes[row * rowBytes + (column >> 1)]!;
      const level = column & 1 ? packed & 0x0f : packed >> 4;
      if (level !== SDK_BITMAP4_TRANSPARENT) image.setPixel(x + column, y + row, gray(level));
    }
  }
  return true;
}

/** Rows are ceil(width / 8) bytes, most significant bit first; set bits draw in `value`. */
function drawBitmap1(image: GrayImage, x: number, y: number, width: number, height: number, data: string, value: number): boolean {
  if (width > SDK_BITMAP1_MAX_SIDE || height > SDK_BITMAP1_MAX_SIDE) return false;
  const rowBytes = (width + 7) >> 3;
  const bytes = decodeBase64(data, rowBytes * height);
  if (!bytes) return false;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      if (bytes[row * rowBytes + (column >> 3)]! & (0x80 >> (column & 7))) image.setPixel(x + column, y + row, value);
    }
  }
  return true;
}
