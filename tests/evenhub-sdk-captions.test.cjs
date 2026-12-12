// Live captions for SDK apps: the speaker guess and line building
// (app/apps/evenhub/captions.ts), the host's permission gate (sdk/host.ts) and
// the page script's calls (sdk/shim.ts). The speech engine, the controllers'
// continuous capture and the window's wiring to them are not exercised here.
const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const globals = { Math, Number, Array, Infinity, Uint8Array, DataView, RegExp, JSON, String, URL, Map, Object, Date };
const load = loader(globals, {});
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const hostModule = load("app/apps/evenhub/sdk/host.ts");
const { CAPTIONS, CaptionTracker, SpeakerGuess } = load("app/apps/evenhub/captions.ts");

const LOUD = 0.75;
const QUIET = 0.35;
/** Feed a tracker one finished phrase spoken at `level`, and return its line. */
function say(tracker, text, level, readings = CAPTIONS.minVoicedReadings * 2) {
  for (let i = 0; i < readings; i++) tracker.level(level);
  return tracker.transcript({ text, isFinal: true, paragraphBreakAfter: true });
}

function harness({ permissions = ["g2-microphone"], refusal = null } = {}) {
  const state = { sink: null, starts: 0, stops: 0, lines: [] };
  const win = { JSON, Promise, Array, Object, Error, String, Math, Number, Date, Int16Array, Uint8Array, Float32Array, Infinity,
    document: { body: {}, documentElement: {}, createElement: () => ({ style: {} }) },
    console: { log() {}, info() {}, warn() {}, error() {} }, setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  const host = new hostModule.SdkHost({
    requestRender() {}, setTallCanvas() {}, closeApp() {}, record() {}, appName: "Talk",
    pushEvent: (name, data) => win.__fcSdkEvent(name, data),
    fonts: () => ({ lineHeight: 6, measureLine: () => 0, wrap: (text) => [text], drawText() {} }),
    askModel: async () => "", confirmModelUse: async () => true, now: () => 1000,
    showNotice() {}, openApp: () => false, setAcceptsKeys() {}, showOnPhone() {},
    declares: (permission) => permissions.includes(permission),
    startCaptions: (onLine) => { if (refusal) return refusal; state.starts++; state.sink = onLine; return null; },
    stopCaptions: () => { state.stops++; state.sink = null; },
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    let ok = true; let result;
    try { result = host.call(String(args[0]), args.slice(1)); } catch (error) { ok = false; result = error.message; }
    if (id !== 0) win.__fcSdkResolve(id, ok, result ?? null);
  } };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  return { sdk: win.faceclawSdk, state };
}

// ---- the speaker guess ----

test("no guess until a loud and a quiet phrase have both been heard", () => {
  const tracker = new CaptionTracker();
  assert.equal(say(tracker, "hello", LOUD).speaker, null, "one phrase is no comparison");
  assert.equal(say(tracker, "hello again", LOUD).speaker, null, "two alike are still none");
  assert.equal(say(tracker, "hi there", QUIET).speaker, "other");
  assert.equal(say(tracker, "good to see you", LOUD).speaker, "wearer");
});

test("voices too close in loudness get no guess", () => {
  const tracker = new CaptionTracker();
  const near = LOUD - CAPTIONS.minGroupGap / 2;
  for (const level of [LOUD, near, LOUD, near, LOUD]) assert.equal(say(tracker, "words", level).speaker, null);
});

test("the groups follow a voice that drifts, slowly", () => {
  const guess = new SpeakerGuess();
  for (const level of [LOUD, QUIET, LOUD, QUIET]) guess.learn(level);
  const middle = (LOUD + QUIET) / 2;
  assert.equal(guess.guess(middle + 0.01), "wearer");
  for (let i = 0; i < 30; i++) guess.learn(QUIET - 0.1);
  assert.equal(guess.guess(middle - 0.04), "wearer", "the quiet group moved down, so the middle did too");
});

test("a phone that reports no loudness gives null, not a wrong guess", () => {
  const tracker = new CaptionTracker();
  for (const text of ["one", "two", "three", "four"]) {
    const line = tracker.transcript({ text, isFinal: true });
    assert.deepEqual([line.speaker, line.loudness], [null, null]);
  }
});

test("gaps between words and too few readings are left out of a phrase's loudness", () => {
  const tracker = new CaptionTracker();
  for (let i = 0; i < 20; i++) tracker.level(CAPTIONS.silenceLevel / 2);
  assert.equal(tracker.transcript({ text: "quiet room", isFinal: true }).loudness, null);
  assert.equal(say(tracker, "short", LOUD, CAPTIONS.minVoicedReadings - 1).loudness, null);
  const line = say(tracker, "long enough", LOUD);
  assert.ok(Math.abs(line.loudness - LOUD) < 1e-9, "the short phrase's readings did not leak into this one");
});

// ---- lines ----

test("an unfinished phrase is passed on as it grows, and words-free events are dropped", () => {
  const tracker = new CaptionTracker();
  assert.equal(tracker.transcript({ text: "   ", isFinal: false }), null);
  assert.deepEqual({ ...tracker.transcript({ text: " how tall ", isFinal: false }) }, { text: "how tall", final: false, speaker: null, loudness: null, pauseAfter: false });
  const done = tracker.transcript({ text: "how tall is it", isFinal: true, paragraphBreakAfter: true });
  assert.deepEqual([done.text, done.final, done.pauseAfter], ["how tall is it", true, true]);
  assert.equal(tracker.transcript({ text: "", isFinal: true }), null);
});

test("an unfinished phrase is guessed without being learned from", () => {
  const tracker = new CaptionTracker();
  say(tracker, "a", LOUD); say(tracker, "b", QUIET); say(tracker, "c", LOUD);
  for (let i = 0; i < CAPTIONS.minVoicedReadings; i++) tracker.level(QUIET);
  assert.equal(tracker.transcript({ text: "so", isFinal: false }).speaker, "other");
  assert.equal(tracker.transcript({ text: "so then", isFinal: false }).speaker, "other");
});

// ---- the host and the page script ----

test("captions reach the app's listener through the page script", async () => {
  const { sdk, state } = harness();
  const heard = [];
  const off = sdk.captions.onLine((line) => heard.push(line));
  assert.equal(await sdk.captions.start(), true);
  assert.equal(state.starts, 1);
  state.sink({ text: "hello", final: true, speaker: "wearer", loudness: 0.7, pauseAfter: true });
  assert.deepEqual(heard.map((line) => ({ ...line })), [{ text: "hello", final: true, speaker: "wearer", loudness: 0.7, pauseAfter: true }]);
  off();
  state.sink({ text: "unheard", final: true, speaker: null, loudness: null, pauseAfter: false });
  assert.equal(heard.length, 1);
  assert.equal(await sdk.captions.stop(), true);
  assert.equal(state.stops, 1);
});

test("an app with no microphone permission is refused before anything listens", async () => {
  const { sdk, state } = harness({ permissions: ["location"] });
  await assert.rejects(sdk.captions.start(), /captions need \{ "name": "g2-microphone" \}/);
  assert.equal(state.starts, 0);
});

test("any of the microphone permissions will do", async () => {
  for (const permission of hostModule.SDK_CAPTIONS_PERMISSIONS) {
    const { sdk } = harness({ permissions: [permission] });
    assert.equal(await sdk.captions.start(), true, permission);
  }
});

test("a window that cannot listen says why", async () => {
  const { sdk } = harness({ refusal: "captions are not available here" });
  await assert.rejects(sdk.captions.start(), /captions are not available here/);
});

test("captions are a feature an app can test for", () => {
  assert.equal(harness().sdk.supports("captions"), true);
});
