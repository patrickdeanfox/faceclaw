// The app SDK end to end without a phone: the injected page script
// (app/apps/evenhub/sdk/shim.ts) talking to the real host (sdk/host.ts)
// over a stand-in for the WebView bridge.
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const load = loader({ Math, Number, Array, Infinity, Uint8Array });
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const hostModule = load("app/apps/evenhub/sdk/host.ts");
const canvasModule = load("app/apps/evenhub/sdk/canvas.ts");
const { SdkHost, SDK_BRIDGE_HANDLER, SDK_API_VERSION, SDK_INPUT } = hostModule;

const blockFont = {
  lineHeight: 6,
  // Stand-in wrapping: one word per line, so the test can tell the call went through.
  wrap: (text, maxWidth) => text.split(" ").filter((word) => word.length * 4 <= maxWidth),
  measureLine: (text) => text.length * 4,
  drawText(image, x, y, text, value) { image.fillRect(x, y, text.length * 4, 6, value); },
};

/** A page with the SDK script loaded, wired to a host the way session.ts wires them. */
function harness() {
  const log = [];
  const state = { renders: 0, tall: null, timers: [] };
  const win = {
    console, JSON, Promise, Array, Object, Error, String, Math, Date,
    setInterval(fn, ms) { state.timers.push({ fn, ms }); return state.timers.length; },
    clearInterval(id) { state.timers[id - 1] = null; },
    addEventListener() {},
  };
  win.window = win;
  const host = new SdkHost({
    requestRender: () => { state.renders++; },
    setTallCanvas: (tall) => { state.tall = tall; },
    pushEvent: (name, data) => win.__fcSdkEvent(name, JSON.parse(JSON.stringify(data))),
    record: (level, text) => log.push(`${level}: ${text}`),
    closeApp: () => { state.closed = (state.closed || 0) + 1; },
    appName: "Test App",
    fonts: () => blockFont,
  });
  win.__faceclawEvenHub = {
    postMessage(handler, argsJson, id) {
      assert.equal(handler, SDK_BRIDGE_HANDLER);
      const args = JSON.parse(argsJson);
      let ok = true;
      let result;
      try { result = host.call(String(args[0]), args.slice(1)); } catch (error) { ok = false; result = error.message; }
      if (id !== 0) win.__fcSdkResolve(id, ok, result ?? null);
    },
  };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  return { win, sdk: win.faceclawSdk, host, state, log };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test("the script and the host agree on names, numbers and limits", () => {
  const { sdk } = harness();
  assert.equal(sdk.apiVersion, SDK_API_VERSION);
  assert.deepEqual({ ...sdk.EVENT }, {
    TAP: SDK_INPUT.tap, PREVIOUS: SDK_INPUT.previous, NEXT: SDK_INPUT.next,
    DOUBLE_TAP: SDK_INPUT.doubleTap, LONG_PRESS: SDK_INPUT.longPress, HOLD_END: SDK_INPUT.holdEnd,
    LEFT: SDK_INPUT.left, RIGHT: SDK_INPUT.right,
  });
  assert.deepEqual({ ...sdk.LIMITS }, {
    ops: canvasModule.SDK_MAX_OPS, textOps: canvasModule.SDK_MAX_TEXT_OPS, imageOps: canvasModule.SDK_MAX_IMAGE_OPS,
    imagePixels: canvasModule.SDK_MAX_IMAGE_PIXELS, textLength: canvasModule.SDK_MAX_TEXT_LENGTH,
  });
  assert.equal(Object.keys(sdk.FONTS).length, canvasModule.SDK_FONT_SIZES.length);
  const opNames = FACECLAW_SDK_SCRIPT.match(/var OP = \{([\s\S]*?)\};/)[1];
  for (const [key, value] of Object.entries(canvasModule.SDK_OP)) {
    assert.ok(opNames.includes(`${key}: "${value}"`), `operation ${key}`);
  }
});

test("an app that never calls the SDK leaves the session alone", () => {
  const { host } = harness();
  assert.equal(host.active, false);
  assert.equal(host.handleGesture({ type: "click", source: "ring" }), false);
});

test("run() starts the canvas, calls init, and ticks render", async () => {
  const { sdk, host, state } = harness();
  const calls = [];
  const canvas = await sdk.run({ init: (c) => calls.push(["init", c.width, c.height]), render: (ms) => calls.push(["render", typeof ms]) });
  assert.equal(host.active, true);
  assert.equal(state.tall, true);
  assert.deepEqual([canvas.width, canvas.height], [576, 452]);
  assert.deepEqual(calls, [["init", 576, 452]]);
  const timer = state.timers.find(Boolean);
  assert.equal(timer.ms, 40);
  timer.fn();
  assert.deepEqual(calls[1], ["render", "number"]);
  assert.equal(sdk.setInterval(5), 20);
  assert.equal(sdk.setInterval(0), 0);
  assert.equal(state.timers.filter(Boolean).length, 0);
});

test("a frame drawn on the page is what the host paints", async () => {
  const { sdk, host, state } = harness();
  await sdk.start();
  const before = state.renders;
  sdk.begin();
  sdk.fillRect(10, 10, 20, 20, 15);
  sdk.text(0, 40, 100, 6, 15, sdk.FONTS.BODY, sdk.ALIGN.LEFT, 0, "hi");
  sdk.bitmap1(50, 0, 8, 1, [0xff], 15);
  sdk.present();
  await settle();
  assert.equal(state.renders, before + 1);
  const image = host.paint({ width: 576, height: 452 });
  assert.notEqual(image.getPixel(15, 15), 0);
  assert.notEqual(image.getPixel(1, 41), 0);
  assert.notEqual(image.getPixel(57, 0), 0);
  assert.equal(image.getPixel(40, 15), 0);

  // The same frame again is not re-sent.
  sdk.begin();
  sdk.fillRect(10, 10, 20, 20, 15);
  sdk.text(0, 40, 100, 6, 15, sdk.FONTS.BODY, sdk.ALIGN.LEFT, 0, "hi");
  sdk.bitmap1(50, 0, 8, 1, [0xff], 15);
  sdk.present();
  await settle();
  assert.equal(state.renders, before + 1);
});

test("drawing outside begin/present, and wrong image sizes, are errors on the page", async () => {
  const { sdk } = harness();
  assert.throws(() => sdk.fillRect(0, 0, 1, 1, 15), /begin/);
  assert.throws(() => sdk.present(), /begin/);
  sdk.begin();
  assert.throws(() => sdk.bitmap4(0, 0, 4, 2, [1, 2, 3]), /4 bytes/);
});

test("the page stops adding operations at the budget", () => {
  const { sdk } = harness();
  sdk.begin();
  let accepted = 0;
  for (let i = 0; i < sdk.LIMITS.ops + 10; i++) if (sdk.fillRect(0, 0, 1, 1, 15)) accepted++;
  assert.equal(accepted, sdk.LIMITS.ops);
});

test("gestures reach the app as numbered events with their source", async () => {
  const { sdk, host } = harness();
  const seen = [];
  await sdk.run({ event: (event, source) => seen.push([event, source]) });
  for (const [type, source] of [["click", "ring"], ["scroll-up", undefined], ["scroll-down", "watch"],
    ["double-click", "left-arm"], ["short-then-long-press", "ring"], ["long-press-release", "ring"]]) {
    assert.equal(host.handleGesture(source ? { type, source } : { type }), true);
  }
  assert.deepEqual(seen, [[0, "ring"], [1, null], [2, "watch"], [3, "left-arm"], [9, "ring"], [12, "ring"]]);
  // A gesture with no SDK number is still the app's, so stock handling does not also act on it.
  assert.equal(host.handleGesture({ type: "wakeword" }), true);
  assert.equal(seen.length, 6);
});

test("wrapText returns the host font's lines and refuses bad input", async () => {
  const { sdk, host } = harness();
  assert.deepEqual([...(await sdk.wrapText("one two three", sdk.FONTS.BODY, 100))], ["one", "two", "three"]);
  assert.throws(() => host.call("wrapText", [42, 0, 100]), /text is missing/);
  assert.throws(() => host.call("wrapText", ["a", 9, 100]), /unknown font/);
  assert.throws(() => host.call("wrapText", ["a", 0, 0]), /width/);
  const long = new Array(hostModule.SDK_WRAP_MAX_LINES + 50).fill("w").join(" ");
  assert.equal(host.call("wrapText", [long, 0, 100]).length, hostModule.SDK_WRAP_MAX_LINES);
});

test("a window resize updates the page's canvas", async () => {
  const { sdk, host } = harness();
  await sdk.start();
  const sizes = [];
  sdk.onResize((size) => sizes.push([size.width, size.height]));
  host.paint({ width: 640, height: 452 });
  assert.deepEqual(sizes, [[640, 452]]);
  assert.equal(sdk.canvas.width, 640);
  host.paint({ width: 640, height: 452 });
  assert.equal(sizes.length, 1);
});

test("the host refuses frames before start and unknown methods, and logs skipped operations once", async () => {
  const { host, log } = harness();
  assert.throws(() => host.call("present", [[]]), /before start/);
  assert.throws(() => host.call("format-disk", []), /unknown SDK method/);
  host.call("start", []);
  assert.throws(() => host.call("present", ["nope"]), /not a list/);
  host.call("present", [[["bogus"]]]);
  host.paint({ width: 576, height: 452 });
  host.paint({ width: 576, height: 452 });
  assert.equal(log.filter((line) => line.includes("skipped")).length, 1);
  assert.ok(log[0].startsWith("warn: "));
});
