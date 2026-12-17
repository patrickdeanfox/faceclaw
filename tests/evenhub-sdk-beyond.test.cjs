// Reach beyond the app: notices, the attention dot and opening another SDK
// app (app/apps/evenhub/sdk/shim.ts, host.ts), and a one-file app's
// home-board card (sdk/single-file.ts), which the assistant may not install.
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const globals = { Math, Number, Array, Infinity, Uint8Array, DataView, RegExp, JSON, String, URL, Map, Object, Date };
const load = loader(globals, { fzstd: require("fzstd"), "upng-js": require("upng-js") });
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const hostModule = load("app/apps/evenhub/sdk/host.ts");
const single = load("app/apps/evenhub/sdk/single-file.ts");
const ehpk = load("app/apps/evenhub/ehpk.ts");
const moves = load("app/ui/companion/moves.ts");

function harness(installedTitles = ["Timer"]) {
  const state = { notices: [], opened: [], attention: null, clock: 100000 };
  const win = { JSON, Promise, Array, Object, Error, String, Math, Date, Int16Array,
    console: { log() {}, info() {}, warn() {}, error() {} }, setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  const host = new hostModule.SdkHost({ setAcceptsKeys() {},
    requestRender() {}, setTallCanvas() {}, closeApp() {}, record() {}, appName: "Laps",
    pushEvent: (name, data) => win.__fcSdkEvent(name, data),
    fonts: () => ({ lineHeight: 6, measureLine: () => 0, wrap: (text) => [text], drawText() {} }),
    askModel: async () => "", confirmModelUse: async () => true, now: () => state.clock,
    showNotice: (text) => state.notices.push(text),
    openApp: (title) => { if (!installedTitles.includes(title)) return false; state.opened.push(title); return true; },
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    let ok = true; let result;
    try { result = host.call(String(args[0]), args.slice(1)); } catch (error) { ok = false; result = error.message; }
    if (id !== 0) win.__fcSdkResolve(id, ok, result ?? null);
  } };
  win.getFaceclawExtensions = () => ({ setAttention: (on) => { state.attention = on; } });
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  return { sdk: win.faceclawSdk, host, state };
}

const text = (id, name, x, y, width, height, content = "") =>
  ({ containerID: id, containerName: name, xPosition: x, yPosition: y, width, height, content });
const cardLayout = () => ({
  card: { containerTotalNum: 1, textObject: [text(1, "summary", 16, 16, 320, 84)], imageObject: [] },
  expanded: { containerTotalNum: 1, textObject: [text(1, "summary", 24, 16, 528, 196)], imageObject: [] },
});
const cardManifest = () => ({
  layout: "whatever.json",
  data: { interval: 300, endpoint: "https://api.example.com/card", request: { method: "GET" }, responseMap: { summary: "$.summary" } },
  defaultData: { response: { summary: "Loading" } },
  bindings: { summary: { from: "data.summary" } },
});
const page = (manifest) => `<!doctype html><html><head><script type="application/faceclaw-manifest+json">${JSON.stringify(manifest)}</script></head><body></body></html>`;

test("notify shows a notice with the app's name, at most one every ten seconds", async () => {
  const { sdk, state } = harness();
  assert.equal(await sdk.notify("Lap 3 done"), true);
  assert.deepEqual(state.notices, ["Laps: Lap 3 done"]);
  await assert.rejects(sdk.notify("too soon"), /one notice every 10 seconds/);
  state.clock += hostModule.SDK_NOTIFY_MIN_INTERVAL_MS;
  await sdk.notify("later");
  assert.equal(state.notices.length, 2);
  state.clock += hostModule.SDK_NOTIFY_MIN_INTERVAL_MS;
  await assert.rejects(sdk.notify("   "), /needs text/);
  await assert.rejects(sdk.notify("x".repeat(hostModule.SDK_NOTIFY_MAX_LENGTH + 1)), /over 200 characters/);
  assert.equal(state.notices.length, 2, "a refused notice does not use up the interval");
  await sdk.notify("still allowed");
  assert.equal(state.notices.length, 3);
});

test("openApp opens an installed app by title and says when there is none", async () => {
  const { sdk, state } = harness(["Timer"]);
  assert.equal(await sdk.openApp("Timer"), true);
  assert.deepEqual(state.opened, ["Timer"]);
  await assert.rejects(sdk.openApp("Settings"), /no installed app titled "Settings"/);
  await assert.rejects(sdk.openApp(""), /needs an app title/);
});

test("even.moves and even.do answer false and empty when nobody draws Even, as on the phone", async () => {
  const { sdk } = harness();
  assert.deepEqual([...await sdk.even.moves()], []);
  assert.equal(await sdk.even.do("pat"), false);
  assert.equal(await sdk.even.do("anything"), false, "no names to check against");
  assert.equal(sdk.supports("even"), true);
});

test("even.do plays a move of the registered creature, and says when it was not played", async () => {
  const { sdk, state } = harness();
  const played = [];
  let result = true;
  moves.setCompanionMoves({ names: () => ["pat", "hop"], perform: async (name) => { played.push(name); return result; } });
  try {
    assert.deepEqual([...await sdk.even.moves()], ["pat", "hop"]);
    assert.equal(await sdk.even.do("pat"), true);
    assert.deepEqual(played, ["pat"]);
    await assert.rejects(sdk.even.do("dance"), /no move "dance"; there are pat, hop/);
    assert.deepEqual(played, ["pat"], "an unknown name does nothing");
    state.clock += 1000;
    result = false;
    assert.equal(await sdk.even.do("hop"), false, "the creature refused");
    assert.deepEqual(played, ["pat", "hop"]);
  } finally { moves.setCompanionMoves(null); }
});

test("even.do lets an app ask for one move a second", async () => {
  const { sdk, state } = harness();
  const played = [];
  moves.setCompanionMoves({ names: () => ["pat"], perform: async (name) => { played.push(name); return true; } });
  try {
    assert.equal(await sdk.even.do("pat"), true);
    state.clock += 999;
    assert.equal(await sdk.even.do("pat"), false);
    state.clock += 1;
    assert.equal(await sdk.even.do("pat"), true);
    assert.equal(played.length, 2);
  } finally { moves.setCompanionMoves(null); }
});

test("even.bring, away, point and pat take a box inside the app's screen, share the one a second, and never reject for Even being away", async () => {
  const { sdk, state } = harness();
  const box = { x: 10, y: 10, w: 100, h: 50 };
  assert.equal(await sdk.even.bring(box, { by: "hang", from: "top" }), false, "nobody draws Even: false, not an error");
  const seen = [];
  moves.setCompanionMoves({ names: () => ["pat"], perform: async () => true, withBox: async (kind, b, by, edge) => { seen.push([kind, b.w, by, edge]); return true; } });
  try {
    state.clock += 1000;
    assert.equal(await sdk.even.bring(box, { by: "pull", from: "right" }), true);
    assert.equal(await sdk.even.away(box), false, "within the second");
    state.clock += 1000;
    assert.equal(await sdk.even.away(box, { by: "push", to: "top" }), true);
    state.clock += 1000;
    assert.equal(await sdk.even.point(box), true);
    state.clock += 1000;
    assert.equal(await sdk.even.pat(box), true);
    assert.deepEqual(seen, [["bring", 100, "pull", "right"], ["away", 100, "push", "top"], ["point", 100, "", ""], ["pat", 100, "", ""]]);
    state.clock += 1000;
    await assert.rejects(sdk.even.bring({ x: 0, y: 0, w: 99999, h: 10 }), /not inside the app's screen/);
    await assert.rejects(sdk.even.bring("box"), /needs a box/);
    await assert.rejects(sdk.even.bring(box, { by: "kick" }), /no way "kick"/);
    await assert.rejects(sdk.even.bring(box, { from: "left" }), /no edge "left"/);
  } finally { moves.setCompanionMoves(null); }
});

test("attention passes a boolean to the window, and the three features are announced", () => {
  const { sdk, state } = harness();
  sdk.attention(1);
  assert.equal(state.attention, true);
  sdk.attention(0);
  assert.equal(state.attention, false);
  for (const name of ["notify", "attention", "openApp"]) assert.equal(sdk.supports(name), true, name);
});

test("a card in the manifest is checked and packed where an EvenHub package keeps its card", () => {
  const html = page({ title: "Parcels", card: { manifest: cardManifest(), layout: cardLayout() } });
  const app = single.parseSingleFileApp(html);
  assert.ok(app.card);
  const archive = ehpk.parseEhpk(single.packSingleFileApp(html, app));
  assert.deepEqual([...archive.files.keys()].sort(), ["app.json", "dist/index.html", "dist/widget/layout.json", "dist/widget/manifest.json"]);
  const packed = JSON.parse(ehpk.utf8Decode(archive.files.get("dist/widget/manifest.json")));
  assert.equal(packed.layout, "layout.json", "the layout is stored under the default name");
  assert.equal(packed.data.endpoint, "https://api.example.com/card");
  assert.deepEqual(JSON.parse(ehpk.utf8Decode(archive.files.get("dist/widget/layout.json"))), cardLayout());
  assert.equal(single.parseSingleFileApp(page({ title: "Plain" })).card, null);
});

test("a malformed card is refused with the reason", () => {
  assert.throws(() => single.parseSingleFileApp(page({ title: "A", card: "yes" })), /card must be/);
  assert.throws(() => single.parseSingleFileApp(page({ title: "A", card: { manifest: cardManifest() } })), /card must be/);
  const broken = cardManifest();
  broken.bindings = { nosuch: { from: "data.summary" } };
  assert.throws(() => single.parseSingleFileApp(page({ title: "A", card: { manifest: broken, layout: cardLayout() } })), /card is not valid: /);
});

test("the assistant cannot install an app with a card", async () => {
  const toolsLoad = loader(globals, {
    fzstd: require("fzstd"), "upng-js": require("upng-js"),
    "../apps/evenhub/installed-apps": { getInstalledEvenHubApps: () => [], installedEvenHubAppId: (id) => id },
    "../apps/evenhub/manager": { closeRunningPackage() {} },
    "../apps/evenhub/sdk/install": { installSingleFileApp() { throw new Error("must not be reached"); } },
    "../apps/evenhub/sdk/running": { runningSdkApp: () => null, runningSdkPackageIds: () => [] },
    "./tool-registry": { toolRegistry: null },
  });
  const registered = new Map();
  toolsLoad("app/assistant/sdk-tools.ts").registerSdkTools({ launchApp() {} }, { registerSystemTool: (spec, handler) => registered.set(spec.name, handler) });
  const result = await registered.get("sdk.install_app")({ html: page({ title: "Parcels", card: { manifest: cardManifest(), layout: cardLayout() } }) });
  assert.equal(result.ok, false);
  assert.match(result.error, /home-board card/);
  assert.match(result.error, /Files app/);
});
