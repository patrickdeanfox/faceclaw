// Reads the few numbers of a TrueType font that text layout needs: the line
// metrics (hhea), and each character's advance width (cmap + hmtx). Used by
// the SDK simulator (sdk/simulator/) and the checker
// (scripts/validate-sdk-app.mjs) so both wrap text with the widths of the
// font the phone draws with, not a guess. It does not read kerning or glyph
// outlines. The build script inlines this file into the simulator page with
// the `export` keywords removed, so it must stay free of imports.

const TTF_TABLE_RECORD_SIZE = 16;
const TTF_TABLE_DIRECTORY_OFFSET = 12;
const CMAP_FORMAT_SEGMENTS = 4;
const CMAP_FORMAT_GROUPS = 12;
const CMAP_PLATFORM_UNICODE = 0;
const CMAP_PLATFORM_WINDOWS = 3;
const MISSING_GLYPH = 0;
const FIXED_POINT_26_6 = 64;

/** Parse a font file. Throws when a table this needs is missing. */
export function parseTtfMetrics(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = {};
  const tableCount = view.getUint16(4);
  for (let i = 0; i < tableCount; i++) {
    const at = TTF_TABLE_DIRECTORY_OFFSET + i * TTF_TABLE_RECORD_SIZE;
    const tag = String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
    tables[tag] = view.getUint32(at + 8);
  }
  for (const tag of ["head", "hhea", "hmtx", "cmap"]) if (tables[tag] === undefined) throw new Error(`font has no ${tag} table`);
  const unitsPerEm = view.getUint16(tables.head + 18);
  const ascender = view.getInt16(tables.hhea + 4);
  const descender = view.getInt16(tables.hhea + 6);
  const longMetrics = view.getUint16(tables.hhea + 34);
  const glyphOf = readCmap(view, tables.cmap);

  function advanceUnits(glyph) {
    // Glyphs past the last full record share its advance.
    return view.getUint16(tables.hmtx + 4 * Math.min(glyph, longMetrics - 1));
  }
  return {
    unitsPerEm,
    /** Rounded as Android's Paint.getFontMetricsInt rounds them. */
    ascent: (sizePx) => Math.round((ascender * sizePx) / unitsPerEm),
    descent: (sizePx) => Math.round((-descender * sizePx) / unitsPerEm),
    hasGlyph: (codePoint) => glyphOf(codePoint) !== MISSING_GLYPH,
    /** Advance width in pixels, fractional, with no hinting. */
    advance: (codePoint, sizePx) => (advanceUnits(glyphOf(codePoint)) * sizePx) / unitsPerEm,
    /** The same advance in 26.6 fixed point, as the phone's glyph cells carry it. */
    advanceFixed: (codePoint, sizePx) => Math.round(((advanceUnits(glyphOf(codePoint)) * sizePx) / unitsPerEm) * FIXED_POINT_26_6),
  };
}

/** A function from code point to glyph index, from the font's best Unicode table. */
function readCmap(view, cmap) {
  const count = view.getUint16(cmap + 2);
  let segments = null;
  let groups = null;
  for (let i = 0; i < count; i++) {
    const record = cmap + 4 + i * 8;
    const platform = view.getUint16(record);
    if (platform !== CMAP_PLATFORM_UNICODE && platform !== CMAP_PLATFORM_WINDOWS) continue;
    const at = cmap + view.getUint32(record + 4);
    const format = view.getUint16(at);
    if (format === CMAP_FORMAT_GROUPS) groups = at;
    else if (format === CMAP_FORMAT_SEGMENTS) segments = at;
  }
  if (groups !== null) {
    const groupCount = view.getUint32(groups + 12);
    return (codePoint) => {
      let low = 0;
      let high = groupCount - 1;
      while (low <= high) {
        const mid = (low + high) >> 1;
        const group = groups + 16 + mid * 12;
        if (codePoint < view.getUint32(group)) high = mid - 1;
        else if (codePoint > view.getUint32(group + 4)) low = mid + 1;
        else return view.getUint32(group + 8) + codePoint - view.getUint32(group);
      }
      return MISSING_GLYPH;
    };
  }
  if (segments === null) throw new Error("font has no Unicode character map this reader knows");
  const segCount = view.getUint16(segments + 6) >> 1;
  const ends = segments + 14;
  const starts = ends + 2 * segCount + 2;
  const deltas = starts + 2 * segCount;
  const offsets = deltas + 2 * segCount;
  return (codePoint) => {
    if (codePoint > 0xffff) return MISSING_GLYPH;
    for (let i = 0; i < segCount; i++) {
      if (codePoint > view.getUint16(ends + 2 * i)) continue;
      const start = view.getUint16(starts + 2 * i);
      if (codePoint < start) return MISSING_GLYPH;
      const delta = view.getUint16(deltas + 2 * i);
      const rangeOffset = view.getUint16(offsets + 2 * i);
      if (rangeOffset === 0) return (codePoint + delta) & 0xffff;
      const glyph = view.getUint16(offsets + 2 * i + rangeOffset + 2 * (codePoint - start));
      return glyph === MISSING_GLYPH ? MISSING_GLYPH : (glyph + delta) & 0xffff;
    }
    return MISSING_GLYPH;
  };
}
