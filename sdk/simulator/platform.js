// The simulator's stand-ins for the parts of the phone that have no browser
// form: files, the installed-font list and the native glyph renderer
// (app/native/font-renderer.ts). Everything above these (the SDK host, the
// drawing code, text layout) is the phone's own code, compiled into the page
// by scripts/build-sdk-simulator.mjs. This file is inlined there; it sees
// parseTtfMetrics (scripts/sdk-sim/ttf-metrics.mjs) and SIM_FONT_BASE64.

// ---- config ----
var SIM_FONT = { path: "Roboto-Regular.ttf", family: "Roboto", cssFamily: "FaceclawSimRoboto", weight: 400 };
// Room around a glyph while it is drawn, before trimming to its ink; in units of the font size.
var GLYPH_PAD_EMS = 1;
var GLYPH_CELL_HEADER_BYTES = 10;
var ALPHA_CHANNEL = 3;
var RGBA_BYTES = 4;

// ---- state ----
var simFontBytes = null;
var simFontMetrics = null;
var glyphCanvas = null;
var glyphContext = null;

// ---- helpers ----
function base64Bytes(text) {
  var binary = atob(text);
  var bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function cssFont(sizePx) { return sizePx + "px " + SIM_FONT.cssFamily; }
function glyphSurface(sizePx) {
  var side = Math.ceil(sizePx * (1 + 2 * GLYPH_PAD_EMS)) + 2;
  if (!glyphCanvas) {
    glyphCanvas = document.createElement("canvas");
    glyphContext = glyphCanvas.getContext("2d", { willReadFrequently: true });
  }
  if (glyphCanvas.width < side * 2 || glyphCanvas.height < side) {
    glyphCanvas.width = side * 2;
    glyphCanvas.height = side;
  }
  return side;
}
function measureContext(sizePx) {
  glyphSurface(sizePx);
  glyphContext.font = cssFont(sizePx);
  glyphContext.textBaseline = "alphabetic";
  glyphContext.fontKerning = "normal";
  return glyphContext;
}

// Loads the font for both uses: its tables for metrics, and the browser's
// rasterizer for glyph shapes. Ligatures are off, as on the phone, so one
// character is always one glyph.
function loadSimFont() {
  simFontBytes = base64Bytes(SIM_FONT_BASE64);
  simFontMetrics = parseTtfMetrics(simFontBytes);
  var face = new FontFace(SIM_FONT.cssFamily, simFontBytes.buffer, { featureSettings: "'liga' off, 'clig' off" });
  return face.load().then(function (loaded) { document.fonts.add(loaded); return true; });
}

// The same four calls as app/native/font-renderer.ts, answered by the browser.
var simFontRenderer = {
  canLoadFont: function (path) { return path === SIM_FONT.path; },
  getFontName: function () { return SIM_FONT.family; },
  getFontMetrics: function (path, sizePx) {
    if (path !== SIM_FONT.path || !simFontMetrics) return "";
    return simFontMetrics.ascent(sizePx) + " " + simFontMetrics.descent(sizePx) + " 0";
  },
  // Advances come from the font's own table, so they are exact; only the
  // kerning between the characters is the browser's.
  measureTextExact: function (path, text, sizePx) {
    var context = measureContext(sizePx);
    var kerning = context.measureText(text).width;
    var total = 0;
    var points = Array.from(text);
    for (var i = 0; i < points.length; i++) {
      kerning -= context.measureText(points[i]).width;
      total += simFontMetrics.advance(points[i].codePointAt(0), sizePx);
    }
    return total + kerning;
  },
  // One character as the phone's glyph cell: advance (26.6), ink left from
  // the pen, ink top from the line top, width, height, then coverage bytes.
  renderGlyphCell: function (path, sizePx, codePoint) {
    var side = glyphSurface(sizePx);
    var context = measureContext(sizePx);
    var pad = Math.ceil(sizePx * GLYPH_PAD_EMS);
    var penX = pad;
    var baselineY = pad + simFontMetrics.ascent(sizePx);
    var width = side * 2;
    context.clearRect(0, 0, width, side);
    context.fillStyle = "#fff";
    context.fillText(String.fromCodePoint(codePoint), penX, baselineY);
    var data = context.getImageData(0, 0, width, side).data;
    var left = width, right = -1, top = side, bottom = -1;
    for (var y = 0; y < side; y++) {
      for (var x = 0; x < width; x++) {
        if (data[(y * width + x) * RGBA_BYTES + ALPHA_CHANNEL] === 0) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    var inkWidth = right < left ? 0 : right - left + 1;
    var inkHeight = bottom < top ? 0 : bottom - top + 1;
    var cell = new Uint8Array(GLYPH_CELL_HEADER_BYTES + inkWidth * inkHeight);
    var view = new DataView(cell.buffer);
    view.setUint16(0, Math.min(0xffff, simFontMetrics.advanceFixed(codePoint, sizePx)), true);
    if (!inkWidth) return cell;
    view.setInt16(2, left - penX, true);
    view.setInt16(4, top - pad, true);
    view.setUint16(6, inkWidth, true);
    view.setUint16(8, inkHeight, true);
    for (var row = 0; row < inkHeight; row++) {
      for (var column = 0; column < inkWidth; column++) {
        cell[GLYPH_CELL_HEADER_BYTES + row * inkWidth + column] = data[((top + row) * width + left + column) * RGBA_BYTES + ALPHA_CHANNEL];
      }
    }
    return cell;
  }
};

// What the compiled phone modules get in place of the platform. Keys are the
// module names or repo paths that scripts/build-sdk-simulator.mjs redirects.
var SIM_PLATFORM = {
  "@nativescript/core": { knownFolders: {}, File: {}, Folder: {}, path: {} },
  "app/native/font-renderer.ts": { fontRenderer: simFontRenderer },
  "app/graphics/installed-fonts.ts": {
    listInstalledFonts: function () {
      return [{ path: SIM_FONT.path, fileName: SIM_FONT.path, family: SIM_FONT.family, style: "", weightOrder: SIM_FONT.weight, monospace: false }];
    }
  },
  // The stock firmware font is what a container with no font spec uses; SDK text always names a size, so it is never reached.
  "app/graphics/evenhub-font.ts": { EvenHubFont: { get: function () { throw new Error("the simulator has no stock firmware font"); } } }
};
