// The sdk.* assistant tools (app/assistant/sdk-tools.ts) and the guide they
// hand a model (app/apps/evenhub/sdk/guide.ts).
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const globals = { Math, Number, Array, DataView, RegExp, JSON, String, URL, Map, Object, Infinity };
const real = loader(globals, { fzstd: require("fzstd"), "upng-js": require("upng-js") });
const { SDK_GUIDE } = real("app/apps/evenhub/sdk/guide.ts");
const { FACECLAW_SDK_SCRIPT } = real("app/apps/evenhub/sdk/shim.ts");
const single = real("app/apps/evenhub/sdk/single-file.ts");
const ehpk = real("app/apps/evenhub/ehpk.ts");
const { SdkHost } = real("app/apps/evenhub/sdk/host.ts");

const exampleHtml = SDK_GUIDE.slice(SDK_GUIDE.indexOf("<!doctype html>"), SDK_GUIDE.lastIndexOf("</html>") + "</html>".length);

/** The tools, registered against stand-ins for the installed-app store and the shell. */
function tools(allow = false) {
  const state = { installed: [], closed: [], launched: [], asked: [] };
  const load = loader(globals, {
    fzstd: require("fzstd"), "upng-js": require("upng-js"),
    "../apps/evenhub/installed-apps": {
      getInstalledEvenHubApps: () => state.installed,
      installedEvenHubAppId: (packageId) => `evenhub:${packageId}`,
    },
    "../apps/evenhub/manager": { closeRunningPackage: (packageId) => state.closed.push(packageId) },
    "../apps/evenhub/sdk/install": {
      installSingleFileApp(html) {
        const app = single.parseSingleFileApp(html);
        const manifest = ehpk.parseManifest(ehpk.utf8Decode(ehpk.parseEhpk(single.packSingleFileApp(html, app)).files.get("app.json")));
        const entry = { packageId: manifest.packageId, name: manifest.name, version: manifest.version, installedAt: "2026-12-12T00:00:00.000Z" };
        state.installed = state.installed.filter((existing) => existing.packageId !== entry.packageId).concat(entry);
        return entry;
      },
    },
    "./tool-registry": { toolRegistry: null },
  });
  const registered = new Map();
  const registry = { registerSystemTool: (spec, handler) => registered.set(spec.name, { spec, handler }) };
  load("app/assistant/sdk-tools.ts").registerSdkTools({
    launchApp: async (appId) => { state.launched.push(appId); },
    confirmPermissions: async (packageId, title, permissions) => {
      state.asked.push({ packageId, title, names: Array.from(permissions, (permission) => permission.name) });
      return allow;
    },
  }, registry);
  return { registered, state, call: (name, args) => registered.get(name).handler(args) };
}

test("the guide names every function the page script offers", () => {
  const body = FACECLAW_SDK_SCRIPT.slice(FACECLAW_SDK_SCRIPT.indexOf("var sdk = {"));
  const core = body.slice(0, body.indexOf("\n  };"));
  const members = [...core.matchAll(/^ {4}(\w+): function/gm)].map((match) => match[1]);
  assert.ok(members.length >= 15, `found ${members.length} functions`);
  for (const member of members.concat(["start"])) assert.ok(SDK_GUIDE.includes(`sdk.${member}(`), `sdk.${member} is not in the guide`);
  const services = [...body.matchAll(/^ {2}sdk\.(\w+) = (\{|function)/gm)].map((match) => match[1]);
  assert.deepEqual(services.sort(), ["ai", "attention", "buzz", "calendar", "captions", "compass", "device", "even", "files", "input", "keepScreenOn", "location", "media", "mic", "motion", "notifications", "notify", "onDevice", "onLifecycle", "openApp", "openUrl", "photo", "quit", "scan", "sound", "store", "supports", "tools", "translate", "ui", "voice", "weather"]);
  for (const call of ["sdk.ai.ask(", "sdk.voice.dictate(", "sdk.store.get(", "sdk.store.set(", "sdk.store.remove(", "sdk.tools(",
    "sdk.compass(", "sdk.buzz(", "sdk.sound.say(", "sdk.sound.guide(", "sdk.keepScreenOn(", "sdk.quit(", "sdk.mic.start(", "sdk.mic.stop(", "sdk.mic.onFrames(",
    "sdk.ui.list(", "sdk.ui.reader(", "sdk.ui.confirm(", "sdk.ui.progress(", "sdk.ui.close(", "sdk.ui.onIdle(", "sdk.supports(",
    "sdk.device(", "sdk.onDevice(", "sdk.onLifecycle(", "sdk.notify(", "sdk.attention(", "sdk.openApp(", "sdk.even.moves(", "sdk.even.do(",
    "sdk.input.directional(", "sdk.input.onKey(", "sdk.input.onText(",
    "sdk.motion.start(", "sdk.motion.stop(", "sdk.motion.onSample(", "sdk.motion.onGesture(",
    "sdk.location.get(", "sdk.location.watch(", "sdk.photo.pick(", "sdk.photo.fromRgba(",
    "sdk.captions.start(", "sdk.captions.stop(", "sdk.captions.onLine(",
    "sdk.weather.get(", "sdk.calendar.upcoming(", "sdk.notifications.list(", "sdk.media.now(", "sdk.media.playPause(", "sdk.media.next(", "sdk.media.previous(",
    "sdk.translate(", "sdk.openUrl(", "sdk.scan(", "sdk.files.save(", "sdk.files.pick("]) {
    assert.ok(SDK_GUIDE.includes(call), `${call} is not in the guide`);
  }
  for (const constant of ["sdk.FONTS", "sdk.ALIGN", "sdk.EVENT", "sdk.LIMITS", "sdk.canvas"]) assert.ok(SDK_GUIDE.includes(constant), constant);
  assert.ok(SDK_GUIDE.includes(single.SDK_MANIFEST_SCRIPT_TYPE));
});

test("the guide's example is a valid app that draws and reacts to a tap", async () => {
  assert.equal(single.parseSingleFileApp(exampleHtml).title, "Counter");
  const script = exampleHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
  const win = { console, JSON, Promise, Array, Object, Error, String, Math, Date, setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  let renders = 0;
  const host = new SdkHost({ setAcceptsKeys() {},
    requestRender: () => { renders++; }, setTallCanvas() {}, record() {}, closeApp() {}, appName: "Counter",
    pushEvent: (name, data) => win.__fcSdkEvent(name, data),
    fonts: () => ({ lineHeight: 6, measureLine: (text) => text.length * 4, drawText(image, x, y, text, value) { image.fillRect(x, y, text.length * 4, 6, value); } }),
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    const result = host.call(String(args[0]), args.slice(1));
    if (id !== 0) win.__fcSdkResolve(id, true, result ?? null);
  } };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  vm.runInContext(script, win);
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  const lit = (image) => { let n = 0; for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) if (image.getPixel(x, y)) n++; return n; };
  const first = lit(host.paint({ width: 576, height: 452 }));
  assert.ok(first > 500, `first frame lit ${first} pixels`);
  const before = renders;
  for (let i = 0; i < 10; i++) host.handleGesture({ type: "click", source: "ring" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(renders > before);
  // "10" is one character wider than "0" in the stand-in font.
  assert.notEqual(lit(host.paint({ width: 576, height: 452 })), first);
});

test("the tools are always on and usable outside a voice turn", () => {
  const { registered } = tools();
  assert.deepEqual([...registered.keys()].sort(), ["sdk.clear_log", "sdk.get_guide", "sdk.get_state", "sdk.install_app",
    "sdk.list_apps", "sdk.read_log", "sdk.screenshot", "sdk.send_input"]);
  for (const { spec } of registered.values()) {
    assert.equal(spec.proactive, true);
    assert.equal(spec.inputSchema.type, "object");
  }
  assert.ok(registered.get("sdk.install_app").spec.timeoutMs > 10000);
  assert.match(registered.get("sdk.get_guide").spec.description, /quip/);
  assert.match(SDK_GUIDE, /quip/);
});

test("get_guide returns the guide; list_apps shows only SDK apps", async () => {
  const { call, state } = tools();
  assert.equal((await call("sdk.get_guide", {})).content, SDK_GUIDE);
  assert.match((await call("sdk.list_apps", {})).content, /No SDK apps/);
  state.installed = [
    { packageId: "com.other.app", name: "Other", version: "3", installedAt: "x" },
    { packageId: "sdk.app.counter", name: "Counter", version: "1", installedAt: "2026-12-12T00:00:00.000Z" },
  ];
  const listed = (await call("sdk.list_apps", {})).content;
  assert.match(listed, /Counter \(version 1/);
  assert.ok(!listed.includes("Other"));
});

test("install_app installs, closes the old run, opens the app, and replaces by title", async () => {
  const { call, state } = tools();
  const result = await call("sdk.install_app", { html: exampleHtml });
  assert.equal(result.ok, true, result.error);
  assert.match(result.content, /Installed and opened "Counter"/);
  assert.deepEqual(state.closed, ["sdk.app.counter"]);
  assert.deepEqual(state.launched, ["evenhub:sdk.app.counter"]);
  await call("sdk.install_app", { html: exampleHtml.replace('"sdk": 1', '"sdk": 1, "version": "2"') });
  assert.equal(state.installed.length, 1);
  assert.equal(state.installed[0].version, "2");
});

test("install_app refuses empty input, bad files, and apps whose permissions the user does not allow", async () => {
  const { call, state } = tools();
  assert.equal((await call("sdk.install_app", {})).ok, false);
  assert.equal((await call("sdk.install_app", { html: 42 })).ok, false);
  const noManifest = await call("sdk.install_app", { html: "<html><body>hi</body></html>" });
  assert.equal(noManifest.ok, false);
  assert.match(noManifest.error, /manifest/);
  const greedy = await call("sdk.install_app", {
    html: exampleHtml.replace('"sdk": 1', '"sdk": 1, "permissions": [{ "name": "network" }, { "name": "g2-microphone" }]'),
  });
  assert.equal(greedy.ok, false);
  assert.match(greedy.error, /network, g2-microphone/);
  assert.match(greedy.error, /did not allow/);
  assert.deepEqual(state.asked, [{ packageId: "sdk.app.counter", title: "Counter", names: ["network", "g2-microphone"] }]);
  assert.equal(state.installed.length, 0);
  assert.equal(state.launched.length, 0);
});

test("install_app installs an app with permissions once the user allows them, and asks nothing for an app without any", async () => {
  const { call, state } = tools(true);
  assert.equal((await call("sdk.install_app", { html: exampleHtml })).ok, true);
  assert.equal(state.asked.length, 0);
  const result = await call("sdk.install_app", {
    html: exampleHtml.replace('"sdk": 1', '"sdk": 1, "permissions": [{ "name": "location" }]'),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(state.asked.map((asked) => asked.names), [["location"]]);
  assert.deepEqual(state.launched, ["evenhub:sdk.app.counter", "evenhub:sdk.app.counter"]);
});
