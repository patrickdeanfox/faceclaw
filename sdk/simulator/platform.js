// The simulator's stand-ins for the parts of the phone that have no browser
// form: files, the installed-font list and the native glyph renderer
// (app/native/font-renderer.ts). Everything above these (the SDK host, the
// drawing code, text layout) is the phone's own code, compiled into the page
// by scripts/build-sdk-simulator.mjs. This file is inlined there; it sees
// parseTtfMetrics (scripts/sdk-sim/ttf-metrics.mjs) and SIM_FONT_BASE64, and
// SIM_EXTRA_FONTS when the page also runs Faceclaw's own shell
// (scripts/build-faceclaw-simulator.mjs).

// ---- config ----
var SIM_FONT = { path: "Roboto-Regular.ttf", family: "Roboto", cssFamily: "FaceclawSimRoboto", weight: 400 };
// Each font's name in the browser is this plus its place in the list.
var SIM_FONT_CSS_PREFIX = "FaceclawSimFont";
// Room around a glyph while it is drawn, before trimming to its ink; in units of the font size.
var GLYPH_PAD_EMS = 1;
var GLYPH_CELL_HEADER_BYTES = 10;
var ALPHA_CHANNEL = 3;
var RGBA_BYTES = 4;

// ---- state ----
// The fonts the page holds, by file name: { path, family, style, cssFamily, weight, metrics }. SDK text uses the first.
var simFonts = {};
var glyphCanvas = null;
var glyphContext = null;

// ---- helpers ----
function base64Bytes(text) {
  var binary = atob(text);
  var bytes = new Uint8Array(binary.length);
  for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function fileName(path) { return String(path).split("/").pop(); }
// The font a path names; phone code asks by full path, the page knows fonts by file name.
function simFont(path) { return simFonts.hasOwnProperty(fileName(path)) ? simFonts[fileName(path)] : null; }
function cssFont(font, sizePx) { return sizePx + "px " + font.cssFamily; }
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
function measureContext(font, sizePx) {
  glyphSurface(sizePx);
  glyphContext.font = cssFont(font, sizePx);
  glyphContext.textBaseline = "alphabetic";
  glyphContext.fontKerning = "normal";
  return glyphContext;
}

// Loads each font for both uses: its tables for metrics, and the browser's
// rasterizer for glyph shapes. Ligatures are off, as on the phone, so one
// character is always one glyph.
function loadOneSimFont(font, base64) {
  var bytes = base64Bytes(base64);
  font.metrics = parseTtfMetrics(bytes);
  simFonts[font.path] = font;
  var face = new FontFace(font.cssFamily, bytes.buffer, { featureSettings: "'liga' off, 'clig' off" });
  return face.load().then(function (loaded) { document.fonts.add(loaded); return true; });
}
function loadSimFont() {
  var jobs = [loadOneSimFont({ path: SIM_FONT.path, family: SIM_FONT.family, style: "", cssFamily: SIM_FONT.cssFamily, weight: SIM_FONT.weight }, SIM_FONT_BASE64)];
  var extra = typeof SIM_EXTRA_FONTS === "undefined" ? [] : SIM_EXTRA_FONTS;
  extra.forEach(function (font, index) {
    jobs.push(loadOneSimFont({ path: font.path, family: font.family, style: font.style, cssFamily: SIM_FONT_CSS_PREFIX + index, weight: font.weight }, font.base64));
  });
  return Promise.all(jobs).then(function () { return true; });
}

// The same four calls as app/native/font-renderer.ts, answered by the browser.
var simFontRenderer = {
  canLoadFont: function (path) { return !!simFont(path); },
  // "Family\nStyle", as the phone's renderer answers (app/native/font-files.ts fontFileDisplayName).
  getFontName: function (path) { var font = simFont(path); return font ? font.family + "\n" + font.style : ""; },
  getFontMetrics: function (path, sizePx) {
    var font = simFont(path);
    if (!font) return "";
    return font.metrics.ascent(sizePx) + " " + font.metrics.descent(sizePx) + " 0";
  },
  // Advances come from the font's own table, so they are exact; only the
  // kerning between the characters is the browser's.
  measureTextExact: function (path, text, sizePx) {
    var font = simFont(path);
    var context = measureContext(font, sizePx);
    var kerning = context.measureText(text).width;
    var total = 0;
    var points = Array.from(text);
    for (var i = 0; i < points.length; i++) {
      kerning -= context.measureText(points[i]).width;
      total += font.metrics.advance(points[i].codePointAt(0), sizePx);
    }
    return total + kerning;
  },
  // One character as the phone's glyph cell: advance (26.6), ink left from
  // the pen, ink top from the line top, width, height, then coverage bytes.
  renderGlyphCell: function (path, sizePx, codePoint) {
    var font = simFont(path);
    var side = glyphSurface(sizePx);
    var context = measureContext(font, sizePx);
    var pad = Math.ceil(sizePx * GLYPH_PAD_EMS);
    var penX = pad;
    var baselineY = pad + font.metrics.ascent(sizePx);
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
    view.setUint16(0, Math.min(0xffff, font.metrics.advanceFixed(codePoint, sizePx)), true);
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

// NativeScript's ApplicationSettings, kept in this browser's storage so what Faceclaw and its apps save
// outlives a reload. A page that is refused storage (some sandboxed or file pages) keeps it in memory.
var SIM_SETTINGS_PREFIX = "faceclaw-sim.app.";
var simSettingsMemory = {};
function simSettingsStore() { try { return window.localStorage; } catch (error) { return null; } }
function simSettingRead(key) {
  if (simSettingsMemory.hasOwnProperty(key)) return simSettingsMemory[key];
  var store = simSettingsStore();
  var stored = null;
  try { stored = store ? store.getItem(SIM_SETTINGS_PREFIX + key) : null; } catch (error) { stored = null; }
  if (stored !== null) simSettingsMemory[key] = stored;
  return stored;
}
function simSettingWrite(key, value) {
  simSettingsMemory[key] = String(value);
  try { var store = simSettingsStore(); if (store) store.setItem(SIM_SETTINGS_PREFIX + key, String(value)); } catch (error) { /* memory still has it */ }
}
function simSettingKeys() {
  var keys = Object.keys(simSettingsMemory);
  try {
    var store = simSettingsStore();
    for (var i = 0; store && i < store.length; i++) {
      var name = store.key(i);
      if (name.indexOf(SIM_SETTINGS_PREFIX) === 0 && keys.indexOf(name.slice(SIM_SETTINGS_PREFIX.length)) < 0) keys.push(name.slice(SIM_SETTINGS_PREFIX.length));
    }
  } catch (error) { /* memory's keys will do */ }
  return keys;
}
var simApplicationSettings = {
  hasKey: function (key) { return simSettingRead(key) !== null; },
  getString: function (key, fallback) { var value = simSettingRead(key); return value === null ? fallback : value; },
  setString: simSettingWrite,
  getBoolean: function (key, fallback) { var value = simSettingRead(key); return value === null ? fallback : value === "true"; },
  setBoolean: function (key, value) { simSettingWrite(key, value ? "true" : "false"); },
  getNumber: function (key, fallback) { var value = simSettingRead(key); return value === null ? fallback : Number(value); },
  setNumber: simSettingWrite,
  getAllKeys: simSettingKeys,
  remove: function (key) {
    delete simSettingsMemory[key];
    try { var store = simSettingsStore(); if (store) store.removeItem(SIM_SETTINGS_PREFIX + key); } catch (error) { /* nothing stored */ }
  },
  clear: function () { simSettingKeys().forEach(simApplicationSettings.remove); }
};

// NativeScript's files, as far as the phone code uses them: the app's own bundled files (SIM_APP_FILES, when the
// page carries them) under SIM_DIRS.app, read-only in spirit, and a documents folder that lives in memory until reload.
var SIM_DIRS = { app: "/app", documents: "/documents", temp: "/temp" };
var simFileBytes = {};        // full path -> Uint8Array
var simFolderPaths = {};      // full path -> true, for folders made empty
var simAppFilesLoaded = false;
function simLoadAppFiles() {
  if (simAppFilesLoaded) return;
  simAppFilesLoaded = true;
  var files = typeof SIM_APP_FILES === "undefined" ? [] : SIM_APP_FILES;
  files.forEach(function (file) { simFileBytes[SIM_DIRS.app + "/" + file.path] = base64Bytes(file.base64); });
}
function simJoin() {
  var parts = [];
  Array.prototype.join.call(arguments, "/").split("/").forEach(function (part) {
    if (part === "" || part === ".") return;
    if (part === "..") parts.pop(); else parts.push(part);
  });
  return "/" + parts.join("/");
}
function simFileExists(path) { simLoadAppFiles(); return simFileBytes.hasOwnProperty(simJoin(path)); }
function simFolderExists(path) {
  simLoadAppFiles();
  var prefix = simJoin(path) + "/";
  if (simFolderPaths[simJoin(path)] || Object.keys(SIM_DIRS).some(function (name) { return SIM_DIRS[name] === simJoin(path); })) return true;
  return Object.keys(simFileBytes).concat(Object.keys(simFolderPaths)).some(function (name) { return name.indexOf(prefix) === 0; });
}
function simRemoveTree(path) {
  var prefix = simJoin(path) + "/";
  [simFileBytes, simFolderPaths].forEach(function (table) {
    Object.keys(table).forEach(function (name) { if (name === simJoin(path) || name.indexOf(prefix) === 0) delete table[name]; });
  });
}
function simFile(path) {
  simLoadAppFiles();
  var full = simJoin(path);
  var file = {
    path: full,
    name: fileName(full),
    readSync: function () { return simFileBytes.hasOwnProperty(full) ? simFileBytes[full] : new Uint8Array(0); },
    readTextSync: function () { return new TextDecoder().decode(file.readSync()); },
    writeSync: function (bytes) { simFileBytes[full] = new Uint8Array(bytes); },
    writeTextSync: function (text) { simFileBytes[full] = new TextEncoder().encode(String(text)); },
    appendTextSync: function (text) { file.writeTextSync(file.readTextSync() + String(text)); },
    appendText: function (text) { file.appendTextSync(text); return Promise.resolve(); },
    readText: function () { return Promise.resolve(file.readTextSync()); },
    writeText: function (text) { file.writeTextSync(text); return Promise.resolve(); },
    removeSync: function () { delete simFileBytes[full]; },
    remove: function () { delete simFileBytes[full]; return Promise.resolve(); }
  };
  return file;
}
function simFolder(path) {
  simLoadAppFiles();
  var full = simJoin(path);
  var folder = {
    path: full,
    name: fileName(full),
    getFile: function (name) { return simFile(simJoin(full, name)); },
    // As on the phone, asking for a folder makes it.
    getFolder: function (name) { simFolderPaths[simJoin(full, name)] = true; return simFolder(simJoin(full, name)); },
    contains: function (name) { return simFileExists(simJoin(full, name)) || simFolderExists(simJoin(full, name)); },
    getEntitiesSync: function () {
      var seen = {};
      Object.keys(simFileBytes).concat(Object.keys(simFolderPaths)).forEach(function (name) {
        if (name.indexOf(full + "/") !== 0) return;
        var child = name.slice(full.length + 1).split("/")[0];
        seen[child] = simFileBytes.hasOwnProperty(simJoin(full, child)) ? simFile(simJoin(full, child)) : simFolder(simJoin(full, child));
      });
      return Object.keys(seen).sort().map(function (name) { return seen[name]; });
    },
    clearSync: function () { simRemoveTree(full); simFolderPaths[full] = true; },
    removeSync: function () { simRemoveTree(full); },
    remove: function () { simRemoveTree(full); return Promise.resolve(); }
  };
  return folder;
}
var simKnownFolders = {
  currentApp: function () { return simFolder(SIM_DIRS.app); },
  documents: function () { return simFolder(SIM_DIRS.documents); },
  temp: function () { return simFolder(SIM_DIRS.temp); }
};
var simFileClass = { fromPath: simFile, exists: simFileExists };
var simFolderClass = { fromPath: simFolder, exists: simFolderExists };
var simPath = { join: simJoin, separator: "/" };

// What the compiled phone modules get in place of the platform. Keys are the
// module names or repo paths that scripts/build-sdk-simulator.mjs redirects.
var SIM_PLATFORM = {
  "@nativescript/core": { knownFolders: simKnownFolders, File: simFileClass, Folder: simFolderClass, path: simPath, ApplicationSettings: simApplicationSettings },
  "app/native/font-renderer.ts": { fontRenderer: simFontRenderer },
  // The installed-font list is the fonts built into the page; none can be added or removed here.
  "app/graphics/installed-fonts.ts": {
    listInstalledFonts: function () {
      return Object.keys(simFonts).map(function (name) {
        var font = simFonts[name];
        return { path: font.path, fileName: font.path, family: font.family, style: font.style, weightOrder: font.weight, monospace: false };
      });
    },
    getInstalledFont: function (name) {
      return SIM_PLATFORM["app/graphics/installed-fonts.ts"].listInstalledFonts().filter(function (font) { return font.fileName === name; })[0] || null;
    },
    installedFontsDir: function () { return ""; },
    installedFontPath: function (name) { return name; },
    isPreinstalledFont: function (name) { return simFonts.hasOwnProperty(name); },
    ensurePreinstalledFonts: function () {},
    installFontFile: function () { return null; },
    isFontInstalled: function (path) { return !!simFont(path); }
  },
  // The stock firmware font is what a container with no font spec uses; SDK text always names a size, so it is never reached.
  "app/graphics/evenhub-font.ts": { EvenHubFont: { get: function () { throw new Error("the simulator has no stock firmware font"); } } }
};
