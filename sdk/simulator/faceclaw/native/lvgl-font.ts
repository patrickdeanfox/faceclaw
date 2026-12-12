/**
 * Browser twin of app/native/lvgl-font.ts for the simulator: reads the
 * glasses' bundled Chinese, Japanese and Korean font. The page carries only
 * that file's header (scripts/build-faceclaw-simulator.mjs
 * FACECLAW_APP_FILE_HEADS), not its 6 MB of glyphs, so the line metrics are
 * the real ones and no glyph is ever found: such text shows nothing in the
 * stock font here. Keep the exports in step with the phone file.
 */
import { File } from "@nativescript/core";

// The header's layout. Keep in sync with native/kotlin/shared/src/commonMain/kotlin/com/faceclaw/app/graphics/LvglFontFile.kt (FontData).
const HEADER_MAGIC = "ZZZZ";
const LINE_HEIGHT_OFFSET = 0x38;
const BASE_LINE_OFFSET = 0x3a;
const HEADER_BYTES = 0x40;
const BYTE_BITS = 8;

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << BYTE_BITS);
}

/** [lineHeight, baseline measured down from the line's top], or nothing when the file is not such a font. */
export function lvglMetrics(path: string): Uint8Array {
  if (!File.exists(path)) return new Uint8Array(0);
  const bytes = File.fromPath(path).readSync() as Uint8Array;
  if (bytes.length < HEADER_BYTES || String.fromCharCode(...bytes.subarray(0, HEADER_MAGIC.length)) !== HEADER_MAGIC) return new Uint8Array(0);
  const lineHeight = u16(bytes, LINE_HEIGHT_OFFSET);
  return Uint8Array.of(lineHeight, lineHeight - u16(bytes, BASE_LINE_OFFSET));
}

/** No glyphs: the page does not carry them. */
export function lvglGlyph(_path: string, _codePoint: number): Uint8Array {
  return new Uint8Array(0);
}
