// The app SDK's phone services: storage, microphone, dictation and the
// small wrappers in the page script (app/apps/evenhub/sdk/shim.ts), and the
// model call's consent, limits and rate limit in the host (sdk/host.ts).
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const load = loader({ Math, Number, Array, Infinity, Uint8Array });
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const hostModule = load("app/apps/evenhub/sdk/host.ts");
const { SdkHost } = hostModule;

function harness(options = {}) {
  const state = { stock: [], storage: new Map(), mic: false, micAllowed: options.micAllowed !== false, asked: [], confirms: 0, clock: 1000,
    tools: null, buzz: null, keepOn: null, quit: 0, voiceOpens: options.voiceOpens !== false, textListeners: [], compassListeners: [], lifecycleListeners: [] };
  const win = { console, JSON, Promise, Array, Object, Error, String, Math, Date, Int16Array,
    setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  const host = new SdkHost({ setAcceptsKeys() {},
    requestRender() {}, setTallCanvas() {}, record() {}, closeApp() {}, appName: "Test",
    pushEvent: (name, data) => win.__fcSdkEvent(name, data),
    fonts: () => ({ lineHeight: 6, measureLine: () => 0, drawText() {} }),
    askModel: async (request) => { state.asked.push(request); if (options.modelFails) throw new Error("model offline"); return `answer to ${request.prompt}`; },
    confirmModelUse: async () => { state.confirms++; return options.allowModel !== false; },
    now: () => state.clock,
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    Promise.resolve().then(() => host.call(String(args[0]), args.slice(1))).then(
      (result) => { if (id !== 0) win.__fcSdkResolve(id, true, result ?? null); },
      (error) => { if (id !== 0) win.__fcSdkResolve(id, false, error.message); },
    );
  } };
  // The stock bridge, as session.ts dispatch answers it.
  win.flutter_inappwebview = { callHandler(name, json) {
    assert.equal(name, "evenAppMessage");
    const { method, data } = JSON.parse(json);
    state.stock.push(method);
    if (method === "setLocalStorage") { state.storage.set(data.key, data.value); return Promise.resolve(true); }
    if (method === "getLocalStorage") return Promise.resolve(state.storage.get(data.key) ?? "");
    if (method === "getGlassesInfo") return Promise.resolve({ model: "g2", sn: "S1", status: { sn: "S1", connectType: "connected", batteryLevel: 81, isCharging: false } });
    if (method === "audioControl") { if (!state.micAllowed) return Promise.resolve(false); state.mic = data.isOpen; return Promise.resolve(true); }
    return Promise.resolve(null);
  } };
  const unsubscribe = (list, cb) => { list.push(cb); return () => list.splice(list.indexOf(cb), 1); };
  const ext = {
    addTextInputListener: (cb) => unsubscribe(state.textListeners, cb),
    startVoiceInput: () => Promise.resolve(state.voiceOpens),
    addCompassListener: (cb) => unsubscribe(state.compassListeners, cb),
    setAssistantTools: (list) => { state.tools = list; },
    playBuzzer: (steps) => { state.buzz = steps; return Promise.resolve(); },
    setKeepScreenOn: (on) => { state.keepOn = on; },
    addWindowLifecycleListener: (cb) => unsubscribe(state.lifecycleListeners, cb),
    quit: () => { state.quit++; },
  };
  win.getFaceclawExtensions = () => ext;
  if (options.pageListenerFirst) win._listenEvenAppMessage = options.pageListenerFirst;
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  return { win, sdk: win.faceclawSdk, host, state };
}

const audioEvent = (bytes) => ({ type: "listen_even_app_data", method: "evenHubEvent", data: { type: "audioEvent", jsonData: { audioPcm: bytes } } });

test("storage round trips; a missing or removed key reads as null", async () => {
  const { sdk } = harness();
  assert.equal(await sdk.store.get("laps"), null);
  assert.equal(await sdk.store.set("laps", 12), true);
  assert.equal(await sdk.store.get("laps"), "12");
  await sdk.store.remove("laps");
  assert.equal(await sdk.store.get("laps"), null);
});

test("the microphone delivers signed 16-bit frames with a running offset", async () => {
  const { sdk, win, state } = harness();
  const frames = [];
  const off = sdk.mic.onFrames((frame) => frames.push(frame));
  assert.deepEqual({ ...(await sdk.mic.start()) }, { sampleRate: 16000, channels: 1, format: "s16le" });
  assert.equal(state.mic, true);
  win._listenEvenAppMessage(audioEvent([0x01, 0x00, 0xff, 0xff, 0x00, 0x80]));
  win._listenEvenAppMessage(audioEvent([0xff, 0x7f]));
  assert.deepEqual(Array.from(frames[0].samples), [1, -1, -32768]);
  assert.equal(frames[0].sampleOffset, 0);
  assert.deepEqual(Array.from(frames[1].samples), [32767]);
  assert.equal(frames[1].sampleOffset, 3);
  assert.equal(frames[1].sampleRate, 16000);
  off();
  win._listenEvenAppMessage(audioEvent([0, 0]));
  assert.equal(frames.length, 2);
  assert.deepEqual({ ...(await sdk.mic.stop()) }, { ok: true });
  assert.equal(state.mic, false);
});

test("the microphone is refused without the permission", async () => {
  const { sdk } = harness({ micAllowed: false });
  await assert.rejects(sdk.mic.start(), /g2-microphone/);
});

test("a page's own stock listener still hears every host message, set before or after", () => {
  const early = [];
  const { win } = harness({ pageListenerFirst: (message) => early.push(message.method) });
  win._listenEvenAppMessage(audioEvent([0, 0]));
  assert.deepEqual(early, ["evenHubEvent"]);
  const late = [];
  win._listenEvenAppMessage = (message) => late.push(message.method);
  win._listenEvenAppMessage({ method: "deviceStatusChanged", data: {} });
  assert.deepEqual(late, ["deviceStatusChanged"]);
  assert.equal(early.length, 1);
});

test("dictate resolves with the spoken text and listens only once", async () => {
  const { sdk, state } = harness();
  const pending = sdk.voice.dictate();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.textListeners.length, 1);
  state.textListeners[0]({ text: "buy milk" });
  assert.equal(await pending, "buy milk");
  assert.equal(state.textListeners.length, 0);
  const closed = harness({ voiceOpens: false });
  await assert.rejects(closed.sdk.voice.dictate(), /not available/);
  assert.equal(closed.state.textListeners.length, 0);
});

test("tools, compass, buzzer, screen and quit pass through to the extensions", async () => {
  const { sdk, state } = harness();
  const tool = { name: "add_lap", description: "Add a lap", handler() {} };
  sdk.tools([tool]);
  assert.equal(state.tools[0].name, "add_lap");
  const off = sdk.compass(() => {});
  assert.equal(state.compassListeners.length, 1);
  off();
  assert.equal(state.compassListeners.length, 0);
  await sdk.buzz([{ freq: 2000, ms: 50 }]);
  assert.equal(state.buzz[0].freq, 2000);
  sdk.keepScreenOn(1);
  assert.equal(state.keepOn, true);
  sdk.quit();
  assert.equal(state.quit, 1);
});

test("device() and onDevice() report the glasses in the SDK's own words", async () => {
  const { sdk, win } = harness();
  assert.deepEqual({ ...(await sdk.device()) }, { connected: true, worn: null, battery: 81, charging: false });
  const seen = [];
  const off = sdk.onDevice((status) => seen.push({ ...status }));
  win._listenEvenAppMessage({ method: "deviceStatusChanged", data: { sn: "S1", connectType: "disconnected", isWearing: false, isCharging: true } });
  assert.deepEqual(seen, [{ connected: false, worn: false, battery: null, charging: true }]);
  off();
  win._listenEvenAppMessage({ method: "deviceStatusChanged", data: { connectType: "connected" } });
  assert.equal(seen.length, 1);
});

test("onLifecycle passes the state name and can be stopped", () => {
  const { sdk, state } = harness();
  const seen = [];
  const off = sdk.onLifecycle((name) => seen.push(name));
  state.lifecycleListeners[0]({ type: "hidden" });
  state.lifecycleListeners[0]({ type: "visible" });
  assert.deepEqual(seen, ["hidden", "visible"]);
  off();
  assert.equal(state.lifecycleListeners.length, 0);
});

test("ai.ask asks the wearer once, then answers from the model with capped tokens", async () => {
  const { sdk, state } = harness();
  assert.equal(await sdk.ai.ask("capital of France?", { system: "One word.", maxTokens: 99999 }), "answer to capital of France?");
  assert.equal(await sdk.ai.ask("and Spain?"), "answer to and Spain?");
  assert.equal(state.confirms, 1);
  assert.deepEqual({ ...state.asked[0] }, { prompt: "capital of France?", system: "One word.", maxTokens: hostModule.SDK_AI_MAX_TOKENS });
  assert.equal(state.asked[1].maxTokens, hostModule.SDK_AI_DEFAULT_MAX_TOKENS);
  assert.equal(state.asked[1].system, "");
});

test("ai.ask is refused when the wearer says no, and the model is never called", async () => {
  const { sdk, state } = harness({ allowModel: false });
  await assert.rejects(sdk.ai.ask("hello"), /did not allow/);
  await assert.rejects(sdk.ai.ask("hello again"), /did not allow/);
  assert.equal(state.confirms, 1);
  assert.equal(state.asked.length, 0);
});

test("ai.ask checks sizes on the page and again in the host", async () => {
  const { sdk, host, state } = harness();
  await assert.rejects(sdk.ai.ask(""), /needs a prompt/);
  await assert.rejects(sdk.ai.ask("x".repeat(sdk.ai.LIMITS.promptLength + 1)), /over 8000/);
  await assert.rejects(sdk.ai.ask("x", { system: "y".repeat(sdk.ai.LIMITS.systemLength + 1) }), /system text/);
  assert.equal(state.confirms, 0);
  await assert.rejects(host.call("aiAsk", [{ prompt: "x".repeat(hostModule.SDK_AI_MAX_PROMPT_LENGTH + 1) }]), /over 8000/);
  await assert.rejects(host.call("aiAsk", [{ prompt: "ok", system: "y".repeat(hostModule.SDK_AI_MAX_SYSTEM_LENGTH + 1) }]), /system text/);
  await assert.rejects(host.call("aiAsk", ["not an object"]), /needs a prompt/);
  assert.equal(state.asked.length, 0);
  assert.deepEqual({ ...sdk.ai.LIMITS }, { promptLength: hostModule.SDK_AI_MAX_PROMPT_LENGTH,
    systemLength: hostModule.SDK_AI_MAX_SYSTEM_LENGTH, maxTokens: hostModule.SDK_AI_MAX_TOKENS });
});

test("ai.ask is rate limited per minute, and a model error reaches the app", async () => {
  const { sdk, state } = harness();
  for (let i = 0; i < hostModule.SDK_AI_RATE_LIMIT; i++) await sdk.ai.ask(`q${i}`);
  await assert.rejects(sdk.ai.ask("one too many"), /in a minute/);
  state.clock += hostModule.SDK_AI_RATE_WINDOW_MS;
  assert.equal(await sdk.ai.ask("later"), "answer to later");
  const failing = harness({ modelFails: true });
  await assert.rejects(failing.sdk.ai.ask("hi"), /model offline/);
});
