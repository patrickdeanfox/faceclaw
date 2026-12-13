// The browser simulator (sdk/simulator/): the built page is current with its
// sources, embeds the SDK script exactly, and the phone code compiled into it
// (the host, the drawing code, text layout) behaves as the same code loaded
// directly. What only a browser can check (glyph shapes, the page's own
// controls) is not covered here.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { loader } = require("./helpers/load-typescript.cjs");

const root = path.join(__dirname, "..");
const built = fs.readFileSync(path.join(root, "sdk/simulator/index.html"), "utf8");
const globals = { Math, Number, Array, Infinity, Uint8Array, DataView, RegExp, JSON, String, URL, Map, Object, Date };
const load = loader(globals);
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const canvas = load("app/apps/evenhub/sdk/canvas.ts");
const geometrySource = fs.readFileSync(path.join(root, "app/ui/shell/geometry.ts"), "utf8");
const gesturesSource = fs.readFileSync(path.join(root, "app/ui/gestures.ts"), "utf8");
const fontFile = fs.readFileSync(path.join(root, "app/fonts/ttf/Roboto-Regular.ttf"));

const script = built.match(/<script>([\s\S]*)<\/script>\s*<\/body>/)[1];
const importBuild = () => import(pathToFileURL(path.join(root, "scripts/build-sdk-simulator.mjs")).href);
const importMetrics = () => import(pathToFileURL(path.join(root, "scripts/sdk-sim/ttf-metrics.mjs")).href);

/** Run the bundle the page embeds, with a stand-in platform, and return its module loader. */
async function bundledModules() {
  const { bundlePhoneModules } = await importBuild();
  const context = vm.createContext({
    ...globals, console,
    SIM_PLATFORM: {
      "@nativescript/core": {},
      "app/native/font-renderer.ts": { fontRenderer: {} },
      "app/graphics/installed-fonts.ts": { listInstalledFonts: () => [] },
      "app/graphics/evenhub-font.ts": { EvenHubFont: { get() { throw new Error("no stock font"); } } },
    },
  });
  vm.runInContext(bundlePhoneModules(), context);
  return context.SIM_REQUIRE;
}

const stubFont = () => ({ lineHeight: 6, measureLine: () => 0, wrap: (text) => [text], drawText() {} });

test("the built simulator is current with its sources", () => {
  execFileSync(process.execPath, [path.join(root, "scripts/build-sdk-simulator.mjs"), "--check"], { stdio: "pipe" });
});

test("the simulator embeds the SDK script exactly, and its own code parses", () => {
  new vm.Script(script);
  const embedded = JSON.parse(script.match(/var SDK_SHIM = (".*");\n/)[1]);
  assert.equal(embedded, FACECLAW_SDK_SCRIPT);
  new vm.Script(embedded);
});

test("the simulator's copied constants match the phone's", () => {
  const { SDK_BRIDGE_HANDLER } = load("app/apps/evenhub/sdk/host.ts");
  assert.ok(script.includes(`var CHANNEL = "${SDK_BRIDGE_HANDLER}";`));
  const constant = (name) => Number(new RegExp(`export const ${name} = (\\d+);`).exec(geometrySource)[1]);
  assert.ok(script.includes(`var TOP_BAR_HEIGHT = ${constant("TOP_BAR_HEIGHT")};`));
  assert.ok(script.includes(`var SIDEBAR_WIDTH = ${constant("SIDEBAR_WIDTH")};`));
  assert.ok(script.includes(`var GRAY_PER_LEVEL = ${load("app/graphics/image.ts").nibbleToGray(1)};`));
  const fallback = JSON.parse(script.match(/var SWIPE_FALLBACK = (\{.*\});/)[1]);
  for (const [swipe, becomes] of Object.entries(fallback)) {
    assert.match(gesturesSource, new RegExp(`case "${swipe}":\\s+return \\{ \\.\\.\\.base, type: "${becomes}"`), swipe);
  }
});

test("every gesture button sends an input event the host knows", async () => {
  const hostModule = (await bundledModules())("app/apps/evenhub/sdk/host.ts");
  const sent = [];
  const host = new hostModule.SdkHost({
    requestRender() {}, setTallCanvas() {}, closeApp() {}, record() {}, appName: "T", showNotice() {}, openApp: () => false, setAcceptsKeys() {},
    pushEvent: (name, data) => sent.push(data.event), fonts: stubFont, askModel: async () => "", confirmModelUse: async () => true, now: () => 0,
  });
  host.call("start", []);
  const types = [...script.matchAll(/var (?:GESTURES|SWIPES) = (\[[\s\S]*?\]\]);/g)].flatMap((match) => JSON.parse(match[1]).map((entry) => entry[1]));
  assert.equal(types.length, 10);
  for (const type of types) host.handleGesture({ type, source: "watch", timestampMs: 0 });
  assert.equal(sent.length, types.length, "each button's event type reached the app");
  assert.deepEqual([...new Set(sent)].sort((a, b) => a - b), Object.values(hostModule.SDK_INPUT).sort((a, b) => a - b));
});

test("the bundled host and drawing code paint the same pixels as the phone's", async () => {
  const bundled = (await bundledModules())("app/apps/evenhub/sdk/canvas.ts");
  const op = canvas.SDK_OP;
  const frame = [
    [op.fillRect, 10, 10, 60, 40, 9], [op.strokeRect, 5, 5, 100, 80, 2, 15], [op.fillRoundRect, 120, 10, 80, 50, 12, 7], [op.strokeRoundRect, 120, 70, 80, 50, 12, 3, 11],
    [op.fillCircle, 60, 150, 30, 13], [op.strokeCircle, 160, 150, 30, 4, 5], [op.fillTriangle, 220, 20, 300, 60, 240, 120, 10], [op.line, 0, 199, 319, 0, 5, 15],
    [op.bitmap1, 250, 150, 8, 2, "/4E=", 12],
  ];
  const size = { width: 320, height: 200 };
  const ours = bundled.paintSdkFrame(bundled.parseSdkFrame(JSON.parse(JSON.stringify(frame))), size, stubFont);
  const theirs = canvas.paintSdkFrame(canvas.parseSdkFrame(frame), size, stubFont);
  assert.equal(theirs.skipped, 0);
  assert.equal(ours.skipped, 0);
  assert.ok(theirs.image.pixels.some((value) => value !== 0), "the frame draws something");
  assert.equal(Buffer.compare(Buffer.from(ours.image.pixels), Buffer.from(theirs.image.pixels)), 0);
});

test("the bundle takes in only the modules it names as platform stand-ins", async () => {
  const { PLATFORM_MODULES, ENTRY_MODULES, bundlePhoneModules } = await importBuild();
  const bundle = bundlePhoneModules();
  for (const id of ENTRY_MODULES) assert.ok(bundle.includes(`"${id}": { imports:`), id);
  for (const id of PLATFORM_MODULES) assert.ok(!bundle.includes(`"${id}": { imports:`), `${id} must come from the platform file`);
  const platform = fs.readFileSync(path.join(root, "sdk/simulator/platform.js"), "utf8");
  for (const id of PLATFORM_MODULES) assert.ok(platform.includes(`"${id}":`), `platform.js has no stand-in for ${id}`);
});

test("the font reader gives the bundled font's real line metrics and widths", async () => {
  const { parseTtfMetrics } = await importMetrics();
  const font = parseTtfMetrics(fontFile);
  assert.equal(font.unitsPerEm, 2048);
  // Roboto's hhea table: ascender 1900, descender -500.
  assert.equal(JSON.stringify(Array.from(canvas.SDK_FONT_SIZES, (size) => [font.ascent(size), font.descent(size)])), "[[22,6],[17,4],[30,8],[37,10],[13,3],[67,18]]");
  // Roboto's "A" is 1336 units wide and "m" 1796.
  assert.equal(font.advance(65, 2048), 1336);
  assert.equal(font.advance(109, 2048), 1796);
  assert.equal(font.advanceFixed(65, 24), Math.round((1336 * 24 / 2048) * 64));
  assert.equal(font.hasGlyph(233), true);
  assert.equal(font.hasGlyph(0x4e2d), false);
});

test("the bundled examples are valid one-file apps without permissions", () => {
  const single = loader({ Math, Number, Array, DataView, RegExp, JSON, String, URL, Map, Object }, { fzstd: require("fzstd"), "upng-js": require("upng-js") })("app/apps/evenhub/sdk/single-file.ts");
  for (const name of ["hello.html", "ask.html", "notes.html"]) {
    const app = single.parseSingleFileApp(fs.readFileSync(path.join(root, "sdk/examples", name), "utf8"));
    assert.equal(app.permissions.length, 0, name);
  }
  const where = single.parseSingleFileApp(fs.readFileSync(path.join(root, "sdk/examples/where.html"), "utf8"));
  assert.equal(where.permissions.map((permission) => permission.name).join(), "location");
  const photo = single.parseSingleFileApp(fs.readFileSync(path.join(root, "sdk/examples/photo.html"), "utf8"));
  assert.equal(photo.permissions.map((permission) => permission.name).join(), "album");
  const listen = single.parseSingleFileApp(fs.readFileSync(path.join(root, "sdk/examples/listen.html"), "utf8"));
  assert.equal(listen.permissions.map((permission) => permission.name).join(), "g2-microphone");
});
