/**
 * Halo's tones and its row pill (see halo.ts): a leaf module, which list code
 * built for the tests (menu-core.ts) can import without the settings store
 * or the fonts.
 */
import { GrayImage } from "../../graphics/image";

// ---- Tone: the display has one colour; Halo uses three levels of it ----

/** The value, the selection, the pointer. */
export const HALO_BRIGHT = 255;
/** Labels, neighbours, hints. */
export const HALO_DIM = 150;
/** The wheel's line, empty tracks, unselected rings. */
export const HALO_FAINT = 64;
/** Opaque black: text on a filled row (gray 0 is transparent on the glasses). */
export const HALO_INK = 1;

/**
 * Turn an already-drawn area into a filled row: everything in the pill
 * becomes dark on bright, keeping its antialiasing. The pill's text and
 * icons are baked into pixels first, since the glasses draw cached text
 * brighter-wins and cannot draw it dark.
 */
export function fillHaloPill(image: GrayImage, x: number, y: number, width: number, height: number, radius = height >> 1): void {
  image.bakeDeferredDrawsWithin({ x, y, width, height }, false);
  const pill = new GrayImage(width, height, 0);
  pill.fillRoundedRect(0, 0, width, height, HALO_BRIGHT, radius);
  for (let row = 0; row < height; row++) {
    const ty = y + row;
    if (ty < 0 || ty >= image.height) continue;
    for (let col = 0; col < width; col++) {
      const tx = x + col;
      if (tx < 0 || tx >= image.width || pill.pixels[row * width + col] === 0) continue;
      const ink = image.getPixel(tx, ty);
      image.setPixel(tx, ty, ink <= HALO_INK ? HALO_BRIGHT : Math.max(HALO_INK, HALO_BRIGHT - ink));
    }
  }
}

/** Outline a row: the current value, or the section you are inside. */
export function outlineHaloPill(image: GrayImage, x: number, y: number, width: number, height: number, value = HALO_BRIGHT, radius = height >> 1): void {
  image.drawRoundedRect(x, y, width, height, value, radius);
  image.drawRoundedRect(x + 1, y + 1, width - 2, height - 2, value, radius - 1);
}

