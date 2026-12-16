// The robot voice and the beeping guides of the app SDK (app/apps/evenhub/sdk/shim.ts, host.ts).
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

function harness() {
  const timers = new Map(), played = [];
  let id = 0, now = 100000;
  const globals = { Math, Number, Array, Infinity, Uint8Array, DataView, RegExp, JSON, String, URL, Map, Object,
    Date: { now: () => now }, setInterval: (run) => { timers.set(++id, run); return id; }, clearInterval: (key) => timers.delete(key) };
  const load = loader(globals, { fzstd: require("fzstd"), "upng-js": require("upng-js") });
  const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
  const win = { JSON, Promise, Array, Object, Error, String, Math, Date, Int16Array,
    console: { log() {}, info() {}, warn() {}, error() {} }, setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  const host = new (load("app/apps/evenhub/sdk/host.ts").SdkHost)({ appName: "T", now: () => now, playSound: (kind, payload) => played.push({ kind, payload }) });
  win.__faceclawEvenHub = { postMessage(_handler, argsJson, callId) {
    const args = JSON.parse(argsJson);
    let ok = true; let result;
    try { result = host.call(String(args[0]), args.slice(1)); } catch (error) { ok = false; result = error.message; }
    if (callId !== 0) win.__fcSdkResolve(callId, ok, result ?? null);
  } };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  const { MOODS } = load("app/ui/voice-moods.ts"), { GUIDE_KINDS } = load("app/ui/guides/guide-voice.ts");
  const { SIGNALS, signalSteps } = load("app/ui/signals.ts");
  const { payloadSteps } = load("app/ui/sound-effects.ts");
  return { sdk: win.faceclawSdk, host, played, timers, MOODS, GUIDE_KINDS, SIGNALS, signalSteps, payloadSteps, pitch: () => payloadSteps(played.at(-1).payload)[0].freq,
    pass: (ms) => { for (const end = now + ms; now < end;) { now += 100; for (const run of [...timers.values()]) run(); } } };
}

test("the page knows the same moods and guides as the phone, and can say each mood", async () => {
  const { sdk, played, MOODS, GUIDE_KINDS } = harness();
  assert.deepEqual([...sdk.sound.MOODS], [...MOODS]);
  for (const mood of sdk.sound.MOODS) await sdk.sound.say(mood);
  assert.equal(played.length, MOODS.length);
  assert.ok(played.every((one) => one.kind === "voice"));
  await assert.rejects(sdk.sound.say("grumpy"), /no mood "grumpy"/);
  for (const kind of GUIDE_KINDS) sdk.sound.guide(kind).stop();
  assert.throws(() => sdk.sound.guide("smell"), /bearing or nearness/);
  assert.equal(sdk.supports("sound"), true);
});

test("the page knows the same signals as the phone, and each plays as it is, an alert above the voice", async () => {
  const { sdk, played, SIGNALS, signalSteps, payloadSteps } = harness();
  assert.deepEqual([...sdk.sound.SIGNALS], [...SIGNALS]);
  for (const signal of sdk.sound.SIGNALS) {
    await sdk.sound.signal(signal);
    assert.equal(JSON.stringify(payloadSteps(played.at(-1).payload)), JSON.stringify(signalSteps(signal)), signal);
    assert.equal(played.at(-1).kind, signal === "alert" ? "notification" : "voice");
  }
  await assert.rejects(sdk.sound.signal("maybe"), /no signal "maybe"/);
});

test("a bearing guide says which way to turn, the short way round, and falls silent with old readings", () => {
  const { sdk, played, pass, pitch } = harness();
  const guide = sdk.sound.guide("bearing");
  pass(1000);
  assert.equal(played.length, 0);
  guide.set(350); pass(500);
  assert.equal(played.length, 0, "350 is 10 degrees to the left: facing it");
  guide.set(300); pass(200);
  const right = pitch();
  guide.set(60); pass(800);
  assert.ok(right > pitch(), "high to turn right, low to turn left");
  assert.equal(played.at(-1).kind, "guide");
  pass(3000);
  const count = played.length;
  pass(5000);
  assert.equal(played.length, count);
  guide.set(60); guide.set(null); pass(3000);
  assert.equal(played.length, count);
});

test("one guide at a time: the old one's handle no longer does anything, and closing the app ends the last", () => {
  const { sdk, host, played, timers, pass } = harness();
  const old = sdk.sound.guide("bearing");
  const now = sdk.sound.guide("nearness");
  assert.equal(timers.size, 1);
  old.set(90); pass(2000);
  assert.equal(played.length, 0);
  old.stop();
  now.set(0.5); pass(200);
  assert.equal(played.length, 1);
  host.dispose();
  assert.equal(timers.size, 0);
});
