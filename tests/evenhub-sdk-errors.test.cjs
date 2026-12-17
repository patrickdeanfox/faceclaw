// Errors you can see, and the tools an assistant checks its own app with:
// the page script's error and console capture, the host's error screen, log,
// state, text picture and input injection, the log store, and the
// inspection tools in app/assistant/sdk-tools.ts.
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const globals = { Math, Number, Array, Infinity, Uint8Array, Map, Object, Date };
const load = loader(globals);
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const hostModule = load("app/apps/evenhub/sdk/host.ts");
const canvasModule = load("app/apps/evenhub/sdk/canvas.ts");
const logStore = load("app/apps/evenhub/sdk/log-store.ts");
const { SdkHost, SDK_INPUT } = hostModule;
const { GrayImage } = load("app/graphics/image.ts");

const SIZE = { width: 576, height: 452 };
const blockFont = {
  lineHeight: 6,
  measureLine: (text) => text.length * 4,
  wrap: (text, maxWidth) => { const per = Math.max(1, Math.floor(maxWidth / 4)); const out = []; for (let i = 0; i < text.length; i += per) out.push(text.slice(i, i + per)); return out; },
  drawText(image, x, y, text, value) { image.fillRect(x, y, text.length * 4, 6, value); },
};

/** A page with the SDK script loaded, wired to a real host; window events can be fired by hand. */
function harness() {
  const state = { log: [], closed: 0, renders: 0, windowListeners: {}, clock: 1000 };
  const pageConsole = { log() {}, info() {}, warn() {}, error() {} };
  const win = { JSON, Promise, Array, Object, Error, String, Math, Int16Array,
    Date: { now: () => state.clock },
    console: pageConsole,
    setInterval: () => 1, clearInterval() {},
    addEventListener(name, fn) { (state.windowListeners[name] ||= []).push(fn); } };
  win.window = win;
  const host = new SdkHost({ setAcceptsKeys() {},
    requestRender: () => { state.renders++; }, setTallCanvas() {},
    pushEvent: (name, data) => win.__fcSdkEvent(name, JSON.parse(JSON.stringify(data))),
    record: (level, text) => state.log.push([level, text]),
    closeApp: () => { state.closed++; },
    appName: "Laps",
    fonts: () => blockFont,
    askModel: async () => "", confirmModelUse: async () => true, now: () => state.clock,
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    let ok = true; let result;
    try { result = host.call(String(args[0]), args.slice(1)); } catch (error) { ok = false; result = error.message; }
    if (id !== 0) win.__fcSdkResolve(id, ok, result ?? null);
  } };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  const fire = (name, event) => (state.windowListeners[name] || []).forEach((fn) => fn(event));
  return { win, sdk: win.faceclawSdk, host, state, fire };
}
const lit = (image) => { let n = 0; for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) if (image.getPixel(x, y)) n++; return n; };
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("the log store keeps the newest lines per app, cut to length, and formats them", () => {
  logStore.clearSdkLog("sdk.app.a");
  for (let i = 0; i < logStore.SDK_LOG_MAX_LINES + 5; i++) logStore.appendSdkLog("sdk.app.a", "info", `line ${i}`, 1000 + i);
  const entries = logStore.readSdkLog("sdk.app.a");
  assert.equal(entries.length, logStore.SDK_LOG_MAX_LINES);
  assert.equal(entries[0].text, "line 5");
  logStore.appendSdkLog("sdk.app.b", "error", "x".repeat(logStore.SDK_LOG_MAX_LINE_LENGTH + 50), 2000);
  assert.equal(logStore.readSdkLog("sdk.app.b")[0].text.length, logStore.SDK_LOG_MAX_LINE_LENGTH);
  assert.ok(logStore.sdkLogPackageIds().includes("sdk.app.a") && logStore.sdkLogPackageIds().includes("sdk.app.b"));
  logStore.clearSdkLog("sdk.app.a");
  assert.equal(logStore.readSdkLog("sdk.app.a").length, 0);
  assert.equal(logStore.formatSdkLog([{ time: 1000, level: "warn", text: "careful" }, { time: 4000, level: "error", text: "boom" }], 5000),
    "[-4s warn] careful\n[-1s error] boom");
  assert.equal(logStore.isSdkLogLevel("error"), true);
  assert.equal(logStore.isSdkLogLevel("fatal"), false);
  logStore.clearSdkLog("sdk.app.b");
});

test("an app that throws while starting shows an error screen instead of a blank one", async () => {
  const { sdk, host, state } = harness();
  await sdk.run({ init() { throw new Error("laps is not defined"); } });
  assert.deepEqual(state.log, [["error", "laps is not defined"]]);
  assert.equal(host.state().error, "laps is not defined");
  assert.equal(host.state().frames, 0);
  assert.ok(lit(host.paint(SIZE)) > 200, "the error screen has ink");
});

test("an error before start() still gets a window, and double tap closes the app", async () => {
  const { host, state, fire } = harness();
  assert.equal(host.active, false);
  fire("error", { message: "Unexpected token" });
  assert.equal(host.active, true);
  assert.equal(host.state().error, "Unexpected token");
  assert.equal(host.handleGesture({ type: "double-click", source: "ring" }), true);
  assert.equal(state.closed, 1);
});

test("uncaught errors and rejected promises are reported; errors in callbacks too", async () => {
  const { sdk, host, state, fire } = harness();
  fire("unhandledrejection", { reason: new Error("fetch failed") });
  assert.equal(host.state().error, "fetch failed");
  fire("error", { error: new Error("bad index") });
  assert.equal(host.state().error, "bad index");
  await sdk.run({ render() { throw new Error("render broke"); }, event() { throw new Error("event broke"); } });
  host.handleGesture({ type: "click", source: "ring" });
  assert.equal(host.state().error, "event broke");
  assert.deepEqual(state.log.map((entry) => entry[1]), ["fetch failed", "bad index", "event broke"]);
});

test("drawing again clears the error screen but the log keeps the error", async () => {
  const { sdk, host, state, fire } = harness();
  await sdk.start();
  fire("error", { message: "oops" });
  const errorInk = lit(host.paint(SIZE));
  sdk.begin(); sdk.fillRect(0, 0, 4, 4, 15); sdk.present();
  await settle();
  assert.equal(host.state().error, null);
  assert.equal(host.state().frames, 1);
  assert.equal(lit(host.paint(SIZE)), 16);
  assert.notEqual(errorInk, 16);
  assert.deepEqual(state.log, [["error", "oops"]]);
});

test("a frame drawn just before an error does not arrive after it and hide the error screen", async () => {
  const { sdk, host, fire } = harness();
  await sdk.start();
  sdk.begin(); sdk.fillRect(0, 0, 4, 4, 15); sdk.present();
  fire("error", { message: "late" });
  await settle();
  assert.equal(host.state().error, "late");
  assert.equal(host.state().frames, 0);
  // The same frame drawn again afterwards is a recovery, and is sent.
  sdk.begin(); sdk.fillRect(0, 0, 4, 4, 15); sdk.present();
  await settle();
  assert.equal(host.state().error, null);
  assert.equal(host.state().frames, 1);
});

test("console output reaches the log with its level, and objects are readable", () => {
  const { win, state } = harness();
  win.console.log("laps", 3, { best: 41.2 });
  win.console.warn("slow frame");
  win.console.error(new Error("failed to save"));
  assert.deepEqual(state.log, [["info", 'laps 3 {"best":41.2}'], ["warn", "slow frame"], ["error", "failed to save"]]);
});

test("a loop that fails every tick cannot flood the log", () => {
  const { win, state, fire } = harness();
  for (let i = 0; i < 500; i++) { win.console.log("spam", i); fire("error", { message: "again" }); }
  assert.equal(state.log.length, 40);
  state.clock += 10001;
  win.console.log("after the window");
  assert.equal(state.log.length, 41);
});

test("skipped drawing calls are logged once per change; refused levels are ignored", async () => {
  const { host, state } = harness();
  host.call("start", []);
  host.call("present", [[["bogus"], ["fr", 0, 0, 1, 1, 15]]]);
  host.paint(SIZE); host.paint(SIZE);
  assert.deepEqual(state.log, [["warn", "1 drawing call(s) skipped: malformed or over a per-frame limit"]]);
  host.call("log", ["fatal", "not a level"]);
  host.call("log", ["info", 42]);
  assert.equal(state.log.length, 1);
});

test("state, the text picture and injected input let an observer check an app", async () => {
  const { sdk, host } = harness();
  assert.equal(host.screenshotText(), null);
  assert.equal(host.injectInput(SDK_INPUT.tap), false);
  const seen = [];
  await sdk.run({ event: (event, source) => seen.push([event, source]) });
  sdk.begin(); sdk.fillRect(0, 0, 288, 226, 15); sdk.present();
  await settle();
  assert.equal(JSON.stringify(host.state()), JSON.stringify({ canvas: { width: 576, height: 452 }, frames: 1, error: null }));
  const picture = host.screenshotText().split("\n");
  assert.equal(picture[0].length, hostModule.SDK_SCREENSHOT_COLUMNS / 2, "the lit half, trailing blanks trimmed");
  assert.ok(/^@+$/.test(picture[0]));
  assert.equal(picture[picture.length - 1], "");
  assert.equal(host.injectInput(SDK_INPUT.next), true);
  assert.equal(host.injectInput(99), false);
  assert.deepEqual(seen, [[2, hostModule.SDK_ASSISTANT_INPUT_SOURCE]]);
});

test("the text picture maps levels to a ramp and keeps proportions", () => {
  const image = new GrayImage(96, 48, 0);
  image.fillRect(0, 0, 48, 24, 255);
  image.fillRect(48, 24, 48, 24, 128);
  const rows = canvasModule.renderTextArt(image, 96).split("\n");
  assert.equal(rows.length, 24);
  assert.equal(rows[0], "@".repeat(48));
  assert.equal(rows[23], " ".repeat(48) + "+".repeat(48));
});

test("the inspection tools read logs, state and pictures, and send input, by title or alone", async () => {
  const { host, sdk } = harness();
  const state = { running: new Map([["sdk.app.laps", host]]) };
  const toolsLoad = loader(globals, {
    "../apps/evenhub/installed-apps": { getInstalledEvenHubApps: () => [], installedEvenHubAppId: (id) => id },
    "../apps/evenhub/manager": { closeRunningPackage() {} },
    "../apps/evenhub/sdk/install": { installSingleFileApp() {} },
    "../apps/evenhub/sdk/guide": { SDK_GUIDE: "" },
    "../apps/evenhub/sdk/single-file": { parseSingleFileApp() {} },
    "../apps/evenhub/sdk/log-store": logStore,
    "../apps/evenhub/sdk/running": { runningSdkApp: (id) => state.running.get(id) ?? null, runningSdkPackageIds: () => [...state.running.keys()] },
    "../apps/evenhub/sdk/host": hostModule,
    "./tool-registry": { toolRegistry: null },
  });
  const registered = new Map();
  toolsLoad("app/assistant/sdk-tools.ts").registerSdkTools({ launchApp() {} }, { registerSystemTool: (spec, handler) => registered.set(spec.name, { spec, handler }) });
  const call = (name, args) => registered.get(name).handler(args);
  assert.deepEqual([...registered.keys()].sort(), ["sdk.clear_log", "sdk.get_guide", "sdk.get_state", "sdk.install_app", "sdk.list_apps", "sdk.read_log", "sdk.screenshot", "sdk.send_input"]);
  for (const { spec } of registered.values()) assert.equal(spec.proactive, true);

  logStore.clearSdkLog("sdk.app.laps");
  assert.match(call("sdk.read_log", {}).error, /No SDK app matches/);
  logStore.appendSdkLog("sdk.app.laps", "error", "laps is not defined", Date.now());
  assert.match(call("sdk.read_log", {}).content, /error\] laps is not defined/);
  assert.match(call("sdk.read_log", { title: "Laps" }).content, /laps is not defined/);
  assert.equal(call("sdk.read_log", { title: "Other" }).content, "The log is empty.");
  assert.match(call("sdk.read_log", { title: "!!!" }).error, /not a valid app title/);
  assert.equal(call("sdk.clear_log", { title: "Laps" }).ok, true);
  assert.equal(logStore.readSdkLog("sdk.app.laps").length, 0);

  assert.match(call("sdk.screenshot", {}).error, /has not drawn anything/);
  assert.match(call("sdk.send_input", { input: "tap" }).error, /has not started/);
  const seen = [];
  await sdk.run({ event: (event) => seen.push(event) });
  sdk.begin(); sdk.fillRect(0, 0, 60, 60, 15); sdk.present();
  await settle();
  assert.match(call("sdk.get_state", {}).content, /canvas 576 x 452; frames drawn: 1; no error showing/);
  assert.ok(call("sdk.screenshot", { title: "Laps" }).content.startsWith("@@@@@@@@@@"));
  assert.equal(call("sdk.send_input", { input: "double_tap" }).ok, true);
  assert.deepEqual(seen, [3]);
  assert.match(call("sdk.send_input", { input: "wave" }).error, /input must be one of/);
  assert.match(call("sdk.get_state", { title: "Other" }).error, /not running/);
  host.reportError("kaboom");
  assert.match(call("sdk.get_state", {}).content, /showing error: kaboom/);

  state.running.set("sdk.app.second", host);
  assert.match(call("sdk.get_state", {}).error, /More than one SDK app matches \(laps, second\)/);
  logStore.clearSdkLog("sdk.app.laps");
});
