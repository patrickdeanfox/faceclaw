#!/usr/bin/env node
// Checks a one-file SDK app before it is installed:
//   node scripts/validate-sdk-app.mjs path/to/app.html
// It runs the same manifest and size checks as the phone, a syntax check of
// each script, a check for outside addresses the app has no permission to
// load, and a check for global names the browser owns. Then it runs the app
// against the real host code (app/apps/evenhub/sdk/) without a phone: init, one
// render, and one of each gesture. Exit code 0 means no errors; warnings do
// not fail it. A pass means the app starts and draws, not that it is right.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { parseTtfMetrics } from "./sdk-sim/ttf-metrics.mjs";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Global names the browser owns; declaring one at the top of a script breaks the app without an error. */
const BROWSER_OWNED_GLOBALS = ["top", "name", "status", "parent", "self", "length", "event", "history", "location", "closed", "frames", "origin"];
/** Script types that hold data, not code to run. */
const DATA_SCRIPT_TYPES = new Set(["application/faceclaw-manifest+json", "application/json"]);
const CANVAS = { width: 576, height: 452 };
/** The position a dry run gives an app that declares the location permission. */
const VALIDATOR_PLACE = { latitude: 51.5007, longitude: -0.1246, accuracy: 5 };
/** What a dry run gives an app that reads the phone's own data: one of each, with text long enough to need fitting. */
const VALIDATOR_PHONE_DATA = {
  weather: async () => ({ place: "Validator Town", temperatureF: 58, description: "Partly cloudy with a light breeze", condition: "partly-cloudy", humidityPercent: 70,
    windSpeedMph: 6, windDirection: "NW", daytime: true, updatedMs: Date.now(),
    forecast: [{ name: "Tonight", startMs: Date.now(), temperatureF: 49, description: "Cloudy", condition: "cloudy", precipitationPercent: 20, daytime: false }] }),
  calendar: async () => [{ title: "A meeting with a fairly long name", startMs: Date.now() + 1800000, endMs: Date.now() + 3600000, allDay: false, location: "Room 2", calendar: "Validator" }],
  notifications: async () => [{ app: "Messages", title: "Sam", text: "A message long enough to need wrapping across lines on the glasses.", postedMs: Date.now() }],
  media: async () => ({ available: true, app: "Player", state: "playing", title: "A Track With A Long Title", artist: "The Examples", album: "Demo Tape", positionMs: 30000, durationMs: 215000 }),
  mediaCommand: async () => {},
};
/** The font the phone draws SDK text with; its real widths and line heights are used, without kerning. */
const FONT_FILE = "app/fonts/ttf/Roboto-Regular.ttf";
/** Where a character's bar starts and how tall it is, as shares of the line's ascent. */
const BAR_TOP_RATIO = 0.3;
const BAR_HEIGHT_RATIO = 0.7;
const SETTLE_TURNS = 20;

/** Load production TypeScript the way the tests do: transpile, and stub nothing these modules need. */
function loadTypeScript() {
  const ts = require("typescript");
  const cache = new Map();
  function load(file) {
    file = resolve(root, file);
    if (cache.has(file)) return cache.get(file);
    const output = {};
    cache.set(file, output);
    const source = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    vm.runInNewContext(source, {
      exports: output, console, Uint8Array, Math, Number, Array, Infinity, DataView, RegExp, JSON, String, URL, Map, Object, Date, setInterval, clearInterval,
      require(name) {
        // Packages these modules depend on (the zstd decoder, the PNG decoder) load as themselves.
        if (!name.startsWith(".")) return require(name);
        return load(resolve(dirname(file), name + ".ts"));
      },
    }, { filename: file });
    return output;
  }
  return load;
}

/** The inline scripts of a page that the browser would run, in order. */
function executableScripts(html) {
  const scripts = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const type = (/\btype\s*=\s*["']([^"']+)["']/i.exec(match[1])?.[1] ?? "").trim().toLowerCase();
    if (DATA_SCRIPT_TYPES.has(type)) continue;
    scripts.push({ source: match[2], external: /\bsrc\s*=/i.test(match[1]), module: type === "module" });
  }
  return scripts;
}

/** Names declared with var, let, const or function outside every brace, bracket and string. */
function topLevelDeclarations(source) {
  const names = [];
  let depth = 0;
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "/" && source[i + 1] === "/") { i = source.indexOf("\n", i); if (i < 0) break; continue; }
    if (ch === "/" && source[i + 1] === "*") { i = source.indexOf("*/", i + 2); if (i < 0) break; i += 2; continue; }
    if (ch === '"' || ch === "'" || ch === "`") {
      i++;
      while (i < source.length && source[i] !== ch) i += source[i] === "\\" ? 2 : 1;
      i++;
      continue;
    }
    if (ch === "{" || ch === "(" || ch === "[") depth++;
    else if (ch === "}" || ch === ")" || ch === "]") depth--;
    else if (depth === 0 && /[vlcf]/.test(ch) && (i === 0 || !/[\w$.]/.test(source[i - 1]))) {
      const match = /^(?:var|let|const|function)\s+([A-Za-z_$][\w$]*)/.exec(source.slice(i, i + 80));
      if (match) {
        names.push(match[1]);
        // The rest of a `var a = 1, b = 2` list.
        if (!match[0].startsWith("function")) {
          const rest = /^[^;\n]*/.exec(source.slice(i + match[0].length))[0];
          for (const more of rest.matchAll(/,\s*([A-Za-z_$][\w$]*)\s*(?==|,|$)/g)) names.push(more[1]);
        }
        i += match[0].length;
        continue;
      }
    }
    i++;
  }
  return names;
}

/** An element that accepts anything a phone page might do to it. */
function stubElement() {
  const element = {
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    children: [], textContent: "", innerHTML: "", value: "",
    addEventListener() {}, removeEventListener() {}, appendChild(child) { return child; }, removeChild() {}, remove() {},
    setAttribute() {}, getAttribute: () => null, focus() {}, blur() {}, click() {},
    querySelector: () => stubElement(), querySelectorAll: () => [], getContext: () => null,
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }),
  };
  return element;
}

/** Run the page's scripts against the real SDK script and host. Returns what happened. */
async function dryRun(scripts, modules, appName, permissions) {
  const mayLocate = permissions.some((permission) => permission.name === "location");
  // Keep in sync with MICROPHONE_PERMISSIONS in app/apps/evenhub/permissions.ts.
  const mayListen = permissions.some((permission) => ["g2-microphone", "phone-microphone", "microphone"].includes(permission.name));
  const { FACECLAW_SDK_SCRIPT } = modules.shim;
  const { SdkHost, SDK_INPUT } = modules.host;
  const result = { errors: [], warnings: [], log: [], frames: 0, skipped: 0, picture: null };
  const timers = [];
  const storage = new Map();
  const win = {
    JSON, Promise, Array, Object, Error, String, Number, Boolean, Math, Date, RegExp, Map, Set, Symbol,
    Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, ArrayBuffer, DataView,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent, TextEncoder, TextDecoder,
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout: (fn, ms) => { timers.push({ fn, ms: +ms || 0, repeat: false }); return timers.length; },
    setInterval: (fn, ms) => { timers.push({ fn, ms: +ms || 0, repeat: true }); return timers.length; },
    clearTimeout: (id) => { timers[id - 1] = null; },
    clearInterval: (id) => { timers[id - 1] = null; },
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    addEventListener() {}, removeEventListener() {},
    navigator: { userAgent: "faceclaw-sdk-validator" },
    location: { href: "https://app.invalid/index.html", search: "", hash: "", origin: "https://app.invalid" },
    document: {
      getElementById: () => stubElement(), querySelector: () => stubElement(), querySelectorAll: () => [],
      createElement: () => stubElement(), addEventListener() {}, removeEventListener() {},
      body: stubElement(), documentElement: stubElement(), title: appName,
    },
    fetch: () => Promise.reject(new Error("the validator has no network")),
  };
  win.window = win; win.self = win; win.globalThis = win;
  const metrics = parseTtfMetrics(readFileSync(join(root, FONT_FILE)));
  const sizeOf = (index) => modules.canvas.SDK_FONT_SIZES[index];
  const widthOf = (text, size) => { let width = 0; for (const char of text) width += metrics.advance(char.codePointAt(0), size); return width; };
  const font = (index) => ({
    lineHeight: metrics.ascent(sizeOf(index)) + metrics.descent(sizeOf(index)),
    measureLine: (text) => Math.ceil(widthOf(text, sizeOf(index))),
    wrap(text, maxWidth) {
      const lines = [];
      for (const paragraph of text.split("\n")) {
        let line = "";
        for (const word of paragraph.split(" ")) {
          const next = line ? `${line} ${word}` : word;
          if (line && widthOf(next, sizeOf(index)) > maxWidth) { lines.push(line); line = word; } else line = next;
        }
        lines.push(line);
      }
      return lines;
    },
    drawText(image, x, y, text, value) {
      // A bar per character, as wide as the character: enough to see where text lands and whether it fits.
      const size = sizeOf(index);
      const ascent = metrics.ascent(size);
      let pen = x;
      for (const char of text) {
        const advance = metrics.advance(char.codePointAt(0), size);
        if (char !== " ") image.fillRect(Math.round(pen), y + Math.round(ascent * BAR_TOP_RATIO), Math.max(1, Math.round(advance) - 1), Math.round(ascent * BAR_HEIGHT_RATIO), value);
        pen += advance;
      }
    },
  });
  const host = new SdkHost({ setAcceptsKeys() {}, showOnPhone() {}, startCaptions: () => null, stopCaptions() {},
    declares: (permission) => permissions.some((declared) => declared.name === permission),
    requestRender() {}, setTallCanvas() {},
    pushEvent: (name, data) => win.__fcSdkEvent && win.__fcSdkEvent(name, JSON.parse(JSON.stringify(data))),
    record: (level, text) => { result.log.push(`${level}: ${text}`); if (level === "error") result.errors.push(`the app threw: ${text}`); },
    closeApp() {}, appName, fonts: font,
    showNotice: (text) => result.log.push(`info: notice shown: ${text}`), openApp: () => false,
    askModel: async () => "(validator) a stand-in answer from the model, long enough to need wrapping across lines.",
    playSound: (kind) => result.log.push(`info: played ${{ voice: "a robot sound or a signal", guide: "a guide's beep", notification: "an alert" }[kind]}`),
    confirmModelUse: async () => true, now: Date.now, phoneData: VALIDATOR_PHONE_DATA,
    phoneActions: {
      translate: async () => "(validator) a stand-in translation, long enough to need wrapping across lines.",
      openUrl: (url) => { result.log.push(`info: asked to open ${url}`); return true; },
      scanCode: async () => "https://example.com/validator",
      saveFile: (name) => { result.log.push(`info: saved ${name}`); return `Download/${name}`; },
    },
    mayReach: (host) => modules.permissions.networkPermissionAllows(permissions, host),
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    Promise.resolve().then(() => host.call(String(args[0]), args.slice(1))).then(
      (value) => { if (id !== 0) win.__fcSdkResolve(id, true, value ?? null); },
      (error) => { result.log.push(`warn: SDK call refused: ${error.message}`); if (id !== 0) win.__fcSdkResolve(id, false, error.message); },
    );
  } };
  win.flutter_inappwebview = { callHandler(name, json) {
    const { method, data } = JSON.parse(json);
    if (method === "setLocalStorage") { storage.set(data.key, data.value); return Promise.resolve(true); }
    if (method === "getLocalStorage") return Promise.resolve(storage.get(data.key) ?? "");
    if (method === "audioControl") return Promise.resolve(mayListen);
    if (method === "imuControl") return Promise.resolve(true);
    if (method === "getAppLocation") return Promise.resolve(mayLocate ? { ...VALIDATOR_PLACE, timestamp: Date.now() } : null);
    if (method === "startAppLocationUpdates") return Promise.resolve(mayLocate);
    if (method === "stopAppLocationUpdates") return Promise.resolve(true);
    return Promise.resolve(null);
  } };
  const textListeners = [];
  const extensions = {
    addTextInputListener: (cb) => { textListeners.push(cb); return () => textListeners.splice(textListeners.indexOf(cb), 1); },
    startVoiceInput: () => { Promise.resolve().then(() => textListeners.slice().forEach((cb) => cb({ text: "validator dictation" }))); return Promise.resolve(true); },
    addCompassListener: () => () => {}, addWindowLifecycleListener: () => () => {}, setAssistantTools() {}, playBuzzer: () => Promise.resolve(),
    setKeepScreenOn() {}, setAttention() {}, quit() {},
  };
  win.getFaceclawExtensions = () => extensions;

  const settle = async () => { for (let i = 0; i < SETTLE_TURNS; i++) await new Promise((done) => setImmediate(done)); };
  const context = vm.createContext(win);
  const guard = (what, fn) => { try { fn(); } catch (error) { result.errors.push(`${what}: ${error.message}`); } };
  vm.runInContext(FACECLAW_SDK_SCRIPT, context);
  for (const [index, script] of scripts.entries()) {
    guard(`script ${index + 1} failed while loading`, () => vm.runInContext(script.source, context, { filename: `script-${index + 1}.js`, timeout: 2000 }));
  }
  await settle();
  // One pass of the render loop and any start-up timers.
  for (const timer of timers.slice()) if (timer) guard("a timer callback failed", () => timer.fn());
  await settle();
  for (const number of [SDK_INPUT.tap, SDK_INPUT.next, SDK_INPUT.previous, SDK_INPUT.longPress, SDK_INPUT.holdEnd, SDK_INPUT.doubleTap]) {
    host.injectInput(number);
    await settle();
  }
  host.dispose();   // A guide left running would keep this program alive.
  const state = host.state();
  result.frames = state.frames;
  const painted = modules.canvas.paintSdkFrame(host.frameForValidation(), CANVAS, font);
  result.skipped = painted.skipped;
  result.picture = modules.canvas.renderTextArt(painted.image, 72);
  if (!host.active) result.errors.push("the app never started the SDK canvas (no sdk.run() or sdk.start())");
  else if (state.frames === 0) result.errors.push("the app never drew a frame (no begin() ... present())");
  if (painted.skipped > 0) result.errors.push(`${painted.skipped} drawing call(s) in the last frame were malformed or over a limit`);
  return result;
}

/** Check one app. Returns { ok, errors, warnings, log, frames, picture, title }. */
export async function validateSdkApp(html) {
  const load = loadTypeScript();
  const modules = {
    single: load("app/apps/evenhub/sdk/single-file.ts"),
    shim: load("app/apps/evenhub/sdk/shim.ts"),
    host: load("app/apps/evenhub/sdk/host.ts"),
    canvas: load("app/apps/evenhub/sdk/canvas.ts"),
    permissions: load("app/apps/evenhub/permissions.ts"),
  };
  const report = { ok: false, title: "", errors: [], warnings: [], log: [], frames: 0, picture: null };
  let app;
  try {
    app = modules.single.parseSingleFileApp(html);
  } catch (error) {
    report.errors.push(error.message);
    return report;
  }
  report.title = app.title;

  const scripts = executableScripts(html);
  if (scripts.length === 0) report.errors.push("the page has no script to run");
  for (const [index, script] of scripts.entries()) {
    if (script.external) report.errors.push(`script ${index + 1} loads from a src address; put the code in the file`);
    if (script.module) report.errors.push(`script ${index + 1} is a module; use a plain script`);
    try { new vm.Script(script.source, { filename: `script-${index + 1}.js` }); } catch (error) { report.errors.push(`script ${index + 1} has a syntax error: ${error.message}`); }
    for (const name of topLevelDeclarations(script.source)) {
      if (BROWSER_OWNED_GLOBALS.includes(name)) report.errors.push(`script ${index + 1} declares a global named "${name}", which the browser owns; rename it`);
    }
  }

  const hasNetwork = app.permissions.some((permission) => permission.name === "network");
  if (!hasNetwork) {
    const outside = new Set();
    for (const match of html.matchAll(/\b(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/gi)) outside.add(match[1]);
    for (const match of html.matchAll(/url\(\s*["']?(https?:\/\/[^"')\s]+)/gi)) outside.add(match[1]);
    for (const address of outside) report.errors.push(`loads ${address} but declares no network permission; it would be blocked`);
    if (/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/.test(scripts.map((script) => script.source).join("\n"))) {
      report.warnings.push("calls fetch, XMLHttpRequest, WebSocket or EventSource but declares no network permission; those calls will be blocked");
    }
  }
  if (app.permissions.length > 0) report.warnings.push(`declares permissions (${app.permissions.map((permission) => permission.name).join(", ")}): the assistant cannot install it; the user installs it from Files`);

  if (report.errors.length === 0) {
    const run = await dryRun(scripts.filter((script) => !script.external), modules, app.title, app.permissions);
    report.errors.push(...run.errors);
    report.warnings.push(...run.warnings);
    report.log = run.log;
    report.frames = run.frames;
    report.picture = run.picture;
  }
  report.ok = report.errors.length === 0;
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  if (!path) {
    console.error("usage: node scripts/validate-sdk-app.mjs app.html [--picture]");
    process.exit(2);
  }
  const report = await validateSdkApp(readFileSync(path, "utf8"));
  for (const error of report.errors) console.log(`ERROR  ${error}`);
  for (const warning of report.warnings) console.log(`WARN   ${warning}`);
  if (process.argv.includes("--picture") && report.picture) console.log(report.picture);
  console.log(report.ok
    ? `PASS   "${report.title}": started, drew ${report.frames} frame(s), survived one of each gesture. Behaviour still needs a look.`
    : `FAIL   ${report.title ? `"${report.title}"` : "not a valid app"}: ${report.errors.length} error(s)`);
  process.exit(report.ok ? 0 : 1);
}
