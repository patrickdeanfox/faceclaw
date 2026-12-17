// Head motion for SDK apps (app/apps/evenhub/sdk/shim.ts): the tilt stream
// the host delivers as stock IMU events, turned into pitch and roll, and the
// nod found in it. The stream itself and the nod thresholds are untested on
// the glasses.
const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const { FACECLAW_SDK_SCRIPT } = loader({ Math, Number, Array, Object })("app/apps/evenhub/sdk/shim.ts");
const sessionSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../app/apps/evenhub/session.ts"), "utf8");

const IMU_EVENT = Number(/const IMU_DATA_REPORT_EVENT = (\d+);/.exec(sessionSource)[1]);
const RADIANS = Math.PI / 180;
/** Milliseconds between the stand-in samples. */
const STEP_MS = 50;

function harness({ available = true } = {}) {
  const state = { clock: 1000, calls: [] };
  const win = { JSON, Promise, Array, Object, Error, String, Math, Number, Int16Array,
    Date: { now: () => state.clock },
    console: { log() {}, info() {}, warn() {}, error() {} }, setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  win.__faceclawEvenHub = { postMessage() {} };
  win.flutter_inappwebview = { callHandler(name, json) {
    const message = JSON.parse(json);
    state.calls.push(message);
    return Promise.resolve(message.method === "imuControl" ? available : null);
  } };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  /** One accelerometer sample for a head pitched and rolled by these degrees, as the host sends it. */
  const tilt = (pitch, roll = 0) => {
    state.clock += STEP_MS;
    const p = pitch * RADIANS, r = roll * RADIANS;
    win._listenEvenAppMessage({ method: "evenHubEvent", data: { type: "sysEvent",
      jsonData: { eventType: IMU_EVENT, iMUData: { x: Math.sin(p), y: Math.cos(p) * Math.sin(r), z: Math.cos(p) * Math.cos(r) } } } });
  };
  return { sdk: win.faceclawSdk, win, state, tilt };
}
const hold = (tilt, pitch, samples) => { for (let i = 0; i < samples; i++) tilt(pitch); };

test("start asks the host for the stream at the firmware's pace code, and stop ends it", async () => {
  const { sdk, state } = harness();
  assert.equal(await sdk.motion.start(), true);
  assert.equal(await sdk.motion.stop(), true);
  assert.deepEqual(state.calls, [
    { method: "imuControl", data: { isOpen: true, reportFrq: 200 } },
    { method: "imuControl", data: { isOpen: false } },
  ]);
  assert.equal(sdk.supports("motion"), true);
});

test("start rejects on a phone that gives web apps no motion", async () => {
  const { sdk } = harness({ available: false });
  await assert.rejects(sdk.motion.start(), /not available on this phone/);
});

test("a sample becomes pitch and roll in degrees, in the phone's axes", () => {
  const { sdk, tilt } = harness();
  const seen = [];
  sdk.motion.onSample((sample) => seen.push(sample));
  tilt(45);
  assert.ok(Math.abs(seen[0].pitch - 45) < 0.001, "looking up is positive pitch");
  assert.ok(Math.abs(seen[0].roll) < 0.001);
  const side = harness();
  const rolled = [];
  side.sdk.motion.onSample((sample) => rolled.push(sample));
  side.tilt(0, 45);
  assert.ok(Math.abs(rolled[0].roll - 45) < 0.001, "the head tilted to the right is positive roll");
  assert.ok(Math.abs(rolled[0].x) < 0.001 && Math.abs(rolled[0].y - Math.SQRT1_2) < 0.001);
});

test("pitch is smoothed, and all-zero samples are ignored", () => {
  const { sdk, tilt, win } = harness();
  const seen = [];
  sdk.motion.onSample((sample) => seen.push(sample.pitch));
  tilt(0);
  tilt(30);
  assert.ok(seen[1] > 5 && seen[1] < 15, `one sample moves the reading part of the way (${seen[1]})`);
  win._listenEvenAppMessage({ method: "evenHubEvent", data: { type: "sysEvent", jsonData: { eventType: IMU_EVENT } } });
  assert.equal(seen.length, 2);
});

test("a dip and return is one nod", () => {
  const { sdk, tilt } = harness();
  const gestures = [];
  sdk.motion.onGesture((gesture) => gestures.push(gesture));
  hold(tilt, 0, 10);
  hold(tilt, -25, 6);
  hold(tilt, 0, 10);
  assert.deepEqual(gestures, ["nod"]);
});

test("looking down and staying there, small wobbles and looking up are not nods", () => {
  for (const [name, move] of [
    ["stays down", (tilt) => { hold(tilt, 0, 10); hold(tilt, -25, 60); hold(tilt, 0, 10); }],
    ["wobble", (tilt) => { hold(tilt, 0, 10); hold(tilt, -4, 6); hold(tilt, 0, 10); }],
    ["looks up", (tilt) => { hold(tilt, 0, 10); hold(tilt, 25, 6); hold(tilt, 0, 10); }],
  ]) {
    const { sdk, tilt } = harness();
    const gestures = [];
    sdk.motion.onGesture((gesture) => gestures.push(gesture));
    move(tilt);
    assert.deepEqual(gestures, [], name);
  }
});

test("a nod works from a head that rests tilted, and two nods are two", () => {
  const { sdk, tilt } = harness();
  const gestures = [];
  sdk.motion.onGesture((gesture) => gestures.push(gesture));
  hold(tilt, 15, 20);
  hold(tilt, -10, 6);
  hold(tilt, 15, 14);
  hold(tilt, -10, 6);
  hold(tilt, 15, 14);
  assert.deepEqual(gestures, ["nod", "nod"]);
});
