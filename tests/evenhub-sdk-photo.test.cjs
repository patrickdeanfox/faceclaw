// A photo for SDK apps (app/apps/evenhub/sdk/shim.ts): the conversion to the
// display's grays, the host's permission gate, and the question the page puts
// on the phone, with a stand-in document. A real picker, a real picture
// decode and the phone's web view are not exercised here.
const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const globals = { Math, Number, Array, Infinity, Uint8Array, DataView, RegExp, JSON, String, URL, Map, Object, Date };
const load = loader(globals, {});
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const hostModule = load("app/apps/evenhub/sdk/host.ts");
const canvasSource = require("node:fs").readFileSync(require("node:path").join(__dirname, "../app/apps/evenhub/sdk/canvas.ts"), "utf8");

const SEE_THROUGH = Number(/SDK_BITMAP4_TRANSPARENT = (\d+)/.exec(canvasSource)[1]);
const TOP_LEVEL = SEE_THROUGH - 1;
const IMAGE_PIXELS = Number(/SDK_MAX_IMAGE_PIXELS = ([\d_ *]+);/.exec(canvasSource)[1].replace(/_/g, "").split("*").reduce((a, b) => a * Number(b), 1));
const WHITE = [255, 255, 255, 255];
const BLACK = [0, 0, 0, 255];
const filled = (color, count) => Array.from({ length: count }, () => color).flat();
/** The levels of a bitmap4 buffer, row by row. */
function levels(photo) {
  const rowBytes = (photo.width + 1) >> 1;
  const out = [];
  for (let y = 0; y < photo.height; y++) {
    for (let x = 0; x < photo.width; x++) {
      const packed = photo.pixels[y * rowBytes + (x >> 1)];
      out.push(x & 1 ? packed & 0x0f : packed >> 4);
    }
  }
  return out;
}

/** A stand-in for the bits of a page the photo question touches. */
function fakeDocument(state) {
  const element = (tag) => {
    const node = { tag, style: {}, children: [], listeners: {}, parentNode: null,
      appendChild(child) { child.parentNode = node; node.children.push(child); return child; },
      removeChild(child) { node.children.splice(node.children.indexOf(child), 1); child.parentNode = null; },
      addEventListener(name, fn) { node.listeners[name] = fn; },
      click() { state.clicks.push(node.tag + ":" + (node.type || "")); },
      getContext: () => ({
        drawImage(picture, x, y, w, h) { state.drawn = [w, h]; },
        getImageData: (x, y, w, h) => ({ data: new Uint8Array(filled(WHITE, w * h)) }),
      }) };
    return node;
  };
  const body = element("body");
  return { body, documentElement: body, createElement: element };
}

function harness({ permissions = ["album"], picture = { naturalWidth: 4000, naturalHeight: 3000 } } = {}) {
  const state = { shownOnPhone: 0, clicks: [], drawn: null, revoked: 0 };
  const document = fakeDocument(state);
  const win = { JSON, Promise, Array, Object, Error, String, Math, Number, Date, Int16Array, Uint8Array, Float32Array, Infinity, document,
    URL: { createObjectURL: () => "blob:1", revokeObjectURL: () => { state.revoked++; } },
    Image: function () {
      const image = this;
      Object.defineProperty(image, "src", { set() {
        Promise.resolve().then(() => {
          if (!picture) return image.onerror();
          image.naturalWidth = picture.naturalWidth;
          image.naturalHeight = picture.naturalHeight;
          return image.onload();
        });
      } });
    },
    console: { log() {}, info() {}, warn() {}, error() {} }, setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  const host = new hostModule.SdkHost({
    requestRender() {}, setTallCanvas() {}, closeApp() {}, record() {}, appName: "Album",
    pushEvent: (name, data) => win.__fcSdkEvent(name, data),
    fonts: () => ({ lineHeight: 6, measureLine: () => 0, wrap: (text) => [text], drawText() {} }),
    askModel: async () => "", confirmModelUse: async () => true, now: () => 1000,
    showNotice() {}, openApp: () => false, setAcceptsKeys() {},
    declares: (permission) => permissions.includes(permission),
    showOnPhone: () => { state.shownOnPhone++; },
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    let ok = true; let result;
    try { result = host.call(String(args[0]), args.slice(1)); } catch (error) { ok = false; result = error.message; }
    if (id !== 0) win.__fcSdkResolve(id, ok, result ?? null);
  } };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  /** The question on the phone page, once it is up: its text, buttons and file input. */
  const question = async () => {
    for (let turn = 0; turn < 10 && document.body.children.length === 0; turn++) await Promise.resolve();
    const cover = document.body.children[0];
    if (!cover) return null;
    const [text, choose, cancel, input] = cover.children;
    return { text, choose, cancel, input };
  };
  return { sdk: win.faceclawSdk, state, document, question };
}

// ---- the conversion ----

test("white becomes the brightest level that is not see-through, black becomes 0", () => {
  const { sdk } = harness();
  const white = sdk.photo.fromRgba(filled(WHITE, 6), 3, 2);
  assert.deepEqual([white.width, white.height, white.pixels.length], [3, 2, 4]);
  assert.deepEqual(levels(white), Array(6).fill(TOP_LEVEL));
  assert.deepEqual(levels(sdk.photo.fromRgba(filled(BLACK, 6), 3, 2)), Array(6).fill(0));
  assert.deepEqual(levels(sdk.photo.fromRgba(filled([255, 255, 255, 0], 4), 2, 2)), Array(4).fill(0), "a see-through pixel is black");
});

test("a mid gray is darkened for the display and dithered around its level", () => {
  const { sdk } = harness();
  const side = 32;
  const out = levels(sdk.photo.fromRgba(filled([128, 128, 128, 255], side * side), side, side));
  const wanted = Math.pow(128 / 255, 2.2) * TOP_LEVEL;
  const mean = out.reduce((sum, level) => sum + level, 0) / out.length;
  assert.ok(Math.abs(mean - wanted) < 0.1, `mean ${mean}, wanted ${wanted}`);
  assert.deepEqual([...new Set(out)].sort(), [Math.floor(wanted), Math.ceil(wanted)], "only the two nearest levels are used");
  assert.ok(out.every((level) => level !== SEE_THROUGH));
});

test("each row starts on a byte, with the left pixel in the high half", () => {
  const { sdk } = harness();
  const photo = sdk.photo.fromRgba([...WHITE, ...BLACK, ...WHITE, ...BLACK, ...WHITE, ...BLACK], 3, 2);
  assert.deepEqual([...photo.pixels], [TOP_LEVEL << 4, TOP_LEVEL << 4, TOP_LEVEL, 0]);
});

test("the wrong number of bytes is refused", () => {
  const { sdk } = harness();
  assert.throws(() => sdk.photo.fromRgba([1, 2, 3], 1, 1), /4 bytes per pixel/);
  assert.throws(() => sdk.photo.fromRgba([], 0, 0), /4 bytes per pixel/);
});

// ---- asking the wearer ----

test("pick brings the page up on the phone and waits for a touch before opening the picker", async () => {
  const { sdk, state, document, question } = harness();
  const pending = sdk.photo.pick({ prompt: "Pick a face" });
  const asked = await question();
  assert.equal(state.shownOnPhone, 1);
  assert.equal(asked.text.textContent, "Pick a face");
  assert.deepEqual([asked.input.type, asked.input.accept, asked.input.hidden], ["file", "image/*", true]);
  assert.deepEqual(state.clicks, [], "no picker until the wearer taps");
  asked.choose.onclick();
  assert.deepEqual(state.clicks, ["input:file"]);
  const file = { name: "face.jpg" };
  asked.input.files = [file];
  asked.input.onchange();
  const photo = await pending;
  assert.equal(document.body.children.length, 0, "the question is gone");
  assert.equal(photo.file, file);
  assert.equal(state.revoked, 1);
  // 4000 x 3000 into the 576 x 452 canvas, then under one frame's image budget, keeping 4:3.
  assert.deepEqual(state.drawn, [photo.width, photo.height]);
  assert.ok(photo.width <= 576 && photo.height <= 452 && photo.width * photo.height <= IMAGE_PIXELS);
  assert.ok(photo.width * photo.height > IMAGE_PIXELS * 0.98, "as large as the budget allows");
  assert.ok(Math.abs(photo.width / photo.height - 4 / 3) < 0.01);
  assert.equal(photo.pixels.length, ((photo.width + 1) >> 1) * photo.height);
  assert.equal(sdk.supports("photo"), true);
});

test("a size the app gives is the box the picture is fitted in, and a small picture is not enlarged", async () => {
  const boxed = harness();
  const pending = boxed.sdk.photo.pick({ width: 100, height: 100 });
  const asked = await boxed.question();
  asked.input.files = [{}];
  asked.input.onchange();
  const fitted = await pending;
  assert.deepEqual([fitted.width, fitted.height], [100, 75]);
  const small = harness({ picture: { naturalWidth: 40, naturalHeight: 20 } });
  const second = small.sdk.photo.pick();
  const again = await small.question();
  again.input.files = [{}];
  again.input.onchange();
  const kept = await second;
  assert.deepEqual([kept.width, kept.height], [40, 20]);
});

test("Cancel, a closed picker and a file that is not a picture all reject, and pick works again after", async () => {
  const { sdk, document, question } = harness();
  const first = sdk.photo.pick();
  await assert.rejects(sdk.photo.pick(), /already being chosen/);
  (await question()).cancel.onclick();
  await assert.rejects(first, /no photo was chosen/);
  assert.equal(document.body.children.length, 0);
  const second = sdk.photo.pick();
  (await question()).input.listeners.cancel();
  await assert.rejects(second, /no photo was chosen/);
  const broken = harness({ picture: null });
  const third = broken.sdk.photo.pick();
  const asked = await broken.question();
  asked.input.files = [{}];
  asked.input.onchange();
  await assert.rejects(third, /not a picture/);
  assert.equal(broken.state.revoked, 1);
});

test("an app without the album permission is refused before anything is shown", async () => {
  const { sdk, state, document } = harness({ permissions: [] });
  await assert.rejects(sdk.photo.pick(), /"name": "album"/);
  assert.equal(state.shownOnPhone, 0);
  assert.equal(document.body.children.length, 0);
  // Refused, not stuck: the next call is refused the same way rather than "already being chosen".
  await assert.rejects(sdk.photo.pick(), /"name": "album"/);
});
