// More input for SDK apps: four-way input, hardware-keyboard keys and typed
// text, through the real page script and the real host.
const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const globals = { Math, Number, Array, Infinity, Uint8Array, DataView, RegExp, JSON, String, URL, Map, Object, Date };
const load = loader(globals, {});
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const hostModule = load("app/apps/evenhub/sdk/host.ts");
const { SDK_INPUT } = hostModule;

const NOW_MS = 1000;
const gesture = (type, source) => ({ type, source, timestampMs: NOW_MS });
const key = (name, phase = "down", extra = {}) => ({
  phase, key: name, code: name, repeat: false, timestampMs: NOW_MS,
  modifiers: { shift: false, ctrl: false, alt: false, meta: false }, ...extra,
});

function harness() {
  const state = { acceptsKeys: [], textListeners: [] };
  const win = { JSON, Promise, Array, Object, Error, String, Math, Date, Int16Array,
    console: { log() {}, info() {}, warn() {}, error() {} }, setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  const host = new hostModule.SdkHost({
    requestRender() {}, setTallCanvas() {}, closeApp() {}, record() {}, appName: "Grid",
    pushEvent: (name, data) => win.__fcSdkEvent(name, data),
    fonts: () => ({ lineHeight: 6, measureLine: () => 0, wrap: (text) => [text], drawText() {} }),
    askModel: async () => "", confirmModelUse: async () => true, now: () => NOW_MS,
    showNotice() {}, openApp: () => false,
    setAcceptsKeys: (accept) => state.acceptsKeys.push(accept),
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    let ok = true; let result;
    try { result = host.call(String(args[0]), args.slice(1)); } catch (error) { ok = false; result = error.message; }
    if (id !== 0) win.__fcSdkResolve(id, ok, result ?? null);
  } };
  win.getFaceclawExtensions = () => ({
    addTextInputListener: (cb) => { state.textListeners.push(cb); return () => state.textListeners.splice(state.textListeners.indexOf(cb), 1); },
  });
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  return { sdk: win.faceclawSdk, host, state };
}

async function started() {
  const made = harness();
  made.events = [];
  made.sdk.onEvent((event, source) => made.events.push([event, source]));
  await made.sdk.start();
  return made;
}

test("the host does not ask for swipes until the app asks for four-way input", async () => {
  const { sdk, host } = await started();
  assert.equal(host.wantsDirectional, false);
  await sdk.input.directional(true);
  assert.equal(host.wantsDirectional, true);
  await sdk.input.directional(false);
  assert.equal(host.wantsDirectional, false);
});

test("with four-way input, swipes arrive as previous, next, left and right from the watch", async () => {
  const { sdk, host, events } = await started();
  await sdk.input.directional(true);
  for (const type of ["swipe-up", "swipe-down", "swipe-left", "swipe-right"]) host.handleGesture(gesture(type, "watch"));
  assert.deepEqual(events, [
    [SDK_INPUT.previous, "watch"], [SDK_INPUT.next, "watch"], [SDK_INPUT.left, "watch"], [SDK_INPUT.right, "watch"],
  ]);
  assert.equal(sdk.EVENT.LEFT, SDK_INPUT.left);
  assert.equal(sdk.EVENT.RIGHT, SDK_INPUT.right);
});

test("an app showing its error screen does not ask for swipes", async () => {
  const { sdk, host } = await started();
  await sdk.input.directional(true);
  host.reportError("boom");
  assert.equal(host.wantsDirectional, false);
});

test("a ready-made screen treats right as select and left as back", async () => {
  const { sdk, host, events } = await started();
  await sdk.input.directional(true);
  const picked = [];
  let backs = 0;
  sdk.ui.list({ title: "Pick", items: ["a", "b"], onSelect: (index) => picked.push(index), onBack: () => { backs++; } });
  host.handleGesture(gesture("swipe-down", "watch"));
  host.handleGesture(gesture("swipe-right", "watch"));
  host.handleGesture(gesture("swipe-left", "watch"));
  assert.deepEqual(picked, [1]);
  assert.equal(backs, 1);
  assert.deepEqual(events, [], "the app's own listener waits while a screen shows");
});

test("keys reach the app only while it listens, and the window is told both ways", async () => {
  const { sdk, host, state } = await started();
  host.handleKey(key("a", "down", { text: "a" }));
  const seen = [];
  const stop = sdk.input.onKey((event) => seen.push(event));
  assert.deepEqual(state.acceptsKeys, [true]);
  host.handleKey(key("A", "down", { text: "A", code: "KeyA", modifiers: { shift: true, ctrl: false, alt: false, meta: false } }));
  host.handleKey(key("A", "up", { code: "KeyA" }));
  assert.equal(JSON.stringify(seen), JSON.stringify([
    { key: "A", code: "KeyA", down: true, repeat: false, text: "A", shift: true, ctrl: false, alt: false, meta: false },
    { key: "A", code: "KeyA", down: false, repeat: false, text: "", shift: false, ctrl: false, alt: false, meta: false },
  ]));
  stop();
  stop();
  assert.deepEqual(state.acceptsKeys, [true, false]);
  host.handleKey(key("b"));
  assert.equal(seen.length, 2);
});

test("two key listeners keep the window taking keys until the last one stops", async () => {
  const { sdk, state } = await started();
  const first = sdk.input.onKey(() => {});
  const second = sdk.input.onKey(() => {});
  first();
  assert.deepEqual(state.acceptsKeys, [true]);
  second();
  assert.deepEqual(state.acceptsKeys, [true, false]);
});

test("a ready-made screen still works from the keyboard while the app takes keys", async () => {
  const { sdk, host } = await started();
  const seen = [];
  sdk.input.onKey((event) => seen.push(event.key));
  const picked = [];
  let backs = 0;
  sdk.ui.list({ title: "Pick", items: ["a", "b", "c"], onSelect: (index) => picked.push(index), onBack: () => { backs++; } });
  host.handleKey(key("ArrowDown"));
  host.handleKey(key("ArrowDown", "up"));
  host.handleKey(key("ArrowDown"));
  host.handleKey(key("ArrowUp"));
  host.handleKey(key("Enter"));
  host.handleKey(key("x"));
  host.handleKey(key("Escape"));
  assert.deepEqual(picked, [1]);
  assert.equal(backs, 1);
  assert.deepEqual(seen, [], "the app's key listener waits while a screen shows");
});

test("typed text arrives with whether it was submitted", () => {
  const { sdk, state } = harness();
  const seen = [];
  const stop = sdk.input.onText((text, submit) => seen.push([text, submit]));
  state.textListeners[0]({ text: "milk" });
  state.textListeners[0]({ text: "eggs", submit: true });
  assert.deepEqual(seen, [["milk", false], ["eggs", true]]);
  stop();
  assert.equal(state.textListeners.length, 0);
});

test("the three input features are announced", () => {
  const { sdk } = harness();
  for (const name of ["input.directional", "input.keys", "input.text"]) assert.equal(sdk.supports(name), true, name);
});
