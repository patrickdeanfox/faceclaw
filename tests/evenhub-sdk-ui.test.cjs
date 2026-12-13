// The SDK's ready-made screens (sdk.ui in app/apps/evenhub/sdk/shim.ts) and
// its contract: feature checks, and a frozen list of version 1's surface.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const load = loader({ Math, Number, Array, Infinity, Uint8Array, Map, Object, Date });
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const { SdkHost, SDK_INPUT, SDK_API_VERSION } = load("app/apps/evenhub/sdk/host.ts");

const GLYPH = 12;
const font = {
  lineHeight: 28,
  measureLine: (text) => text.length * GLYPH,
  wrap(text, maxWidth) {
    const lines = [];
    let line = "";
    for (const word of text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && next.length * GLYPH > maxWidth) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
    return lines;
  },
  drawText() {},
};

function harness() {
  const state = { frames: [], errors: [], timers: [] };
  const win = { JSON, Promise, Array, Object, Error, String, Math, Date, Int16Array,
    console: { log() {}, info() {}, warn() {}, error() {} },
    setInterval(fn) { state.timers.push(fn); return state.timers.length; }, clearInterval() {}, addEventListener() {} };
  win.window = win;
  const host = new SdkHost({ setAcceptsKeys() {},
    requestRender() {}, setTallCanvas() {}, closeApp() {}, appName: "T", fonts: () => font,
    pushEvent: (name, data) => win.__fcSdkEvent(name, JSON.parse(JSON.stringify(data))),
    record: (level, text) => { if (level === "error") state.errors.push(text); },
    askModel: async () => "", confirmModelUse: async () => true, now: Date.now,
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    if (args[0] === "present") state.frames.push(args[1]);
    let ok = true; let result;
    try { result = host.call(String(args[0]), args.slice(1)); } catch (error) { ok = false; result = error.message; }
    if (id !== 0) win.__fcSdkResolve(id, ok, result ?? null);
  } };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setImmediate(resolve)); };
  const input = async (number) => { host.injectInput(number); await settle(); };
  /** The text drawn in the latest frame, in order. */
  // The screens' content, without the hint line Halo keeps at the bottom.
  const texts = () => (state.frames.at(-1) || []).filter((op) => op[0] === "tx" && !isHint(op[9])).map((op) => op[9]);
  const hint = () => (state.frames.at(-1) || []).find((op) => op[0] === "tx" && isHint(op[9]))?.[9] ?? null;
  const textOp = (value) => (state.frames.at(-1) || []).find((op) => op[0] === "tx" && op[9] === value);
  // Halo marks the chosen row or button with sdk.highlight over it: the text whose box it covers.
  const chosen = () => {
    const frame = state.frames.at(-1) || [];
    const mark = frame.find((op) => op[0] === "hl");
    if (!mark) return null;
    const [, x, y, w, h] = mark;
    const inside = frame.filter((op) => op[0] === "tx" && op[1] >= x && op[2] >= y && op[1] < x + w && op[2] < y + h);
    return inside.length ? inside[0][9] : null;
  };
  return { win, sdk: win.faceclawSdk, host, state, settle, input, texts, hint, textOp, chosen };
}
const BRIGHT = 15;
/** Halo's hint lines name gestures in words, joined with " · ". */
const isHint = (text) => /^(Swipe|Tap|Double tap)\b/.test(String(text)) && String(text).includes(" to ");

test("a list shows its title and rows, moves with previous and next, and reports the tapped row", async () => {
  const { sdk, settle, input, texts, hint, textOp, chosen } = harness();
  const picked = [];
  sdk.ui.list({ title: "Fruit", items: ["Apple", { label: "Banana", detail: "3" }, "Cherry"], onSelect: (index, item) => picked.push([index, typeof item === "object" ? item.label : item]) });
  await settle();
  assert.deepEqual(texts(), ["Fruit", "Apple", "Banana", "3", "Cherry"]);
  assert.equal(hint(), "Swipe to move · Tap to choose · Double tap to go back");
  // Rows are bright; the title and a detail are dim; the chosen row is highlighted.
  assert.equal(textOp("Apple")[5], BRIGHT);
  assert.ok(textOp("Fruit")[5] < BRIGHT && textOp("3")[5] < BRIGHT);
  assert.equal(chosen(), "Apple");
  await input(SDK_INPUT.next);
  assert.equal(chosen(), "Banana");
  await input(SDK_INPUT.previous); await input(SDK_INPUT.previous);
  assert.equal(chosen(), "Apple", "stops at the first row");
  await input(SDK_INPUT.next); await input(SDK_INPUT.tap);
  assert.deepEqual(picked, [[1, "Banana"]]);
});

test("a long list scrolls to keep the selection in view", async () => {
  const { sdk, settle, input, texts } = harness();
  const items = Array.from({ length: 30 }, (_, i) => `Row ${i + 1}`);
  const list = sdk.ui.list({ items });
  await settle();
  const visible = texts().length;
  assert.ok(visible >= 5 && visible < 30, `shows ${visible} rows`);
  assert.equal(texts()[0], "Row 1");
  for (let i = 0; i < visible; i++) await input(SDK_INPUT.next);
  assert.equal(texts().at(-1), `Row ${visible + 1}`);
  assert.equal(texts()[0], "Row 2");
  list.setItems(["Only"], 0);
  await settle();
  assert.deepEqual(texts(), ["Only"]);
  list.setItems([]);
  await settle();
  assert.deepEqual(texts(), ["Nothing here"]);
});

test("a showing screen takes the input; the app's own handler and render wait, then resume", async () => {
  const { sdk, settle, input, state } = harness();
  const appEvents = [];
  let renders = 0;
  let idle = 0;
  await sdk.run({ event: (event) => appEvents.push(event), render: () => { renders++; } });
  sdk.ui.onIdle(() => { idle++; });
  await input(SDK_INPUT.tap);
  assert.deepEqual(appEvents, [0]);
  sdk.ui.list({ items: ["A"] });
  await settle();
  assert.equal(sdk.ui.active(), true);
  await input(SDK_INPUT.tap); await input(SDK_INPUT.next);
  assert.deepEqual(appEvents, [0], "the app did not see input meant for the list");
  state.timers.at(-1)();
  assert.equal(renders, 0, "the app's render did not run over the list");
  await input(SDK_INPUT.doubleTap);
  assert.equal(sdk.ui.active(), false);
  assert.equal(idle, 1);
  await input(SDK_INPUT.tap);
  assert.deepEqual(appEvents, [0, 0]);
  state.timers.at(-1)();
  assert.equal(renders, 1);
});

test("screens stack: closing the top one shows the one beneath, and onBack replaces the default", async () => {
  const { sdk, settle, input, texts } = harness();
  let backs = 0;
  sdk.ui.list({ title: "Menu", items: ["Open"] });
  await settle();
  sdk.ui.reader({ title: "Note", text: "hello there", onBack: () => { backs++; sdk.ui.close(); } });
  await settle();
  assert.deepEqual(texts(), ["Note", "hello there"]);
  await input(SDK_INPUT.doubleTap);
  assert.equal(backs, 1);
  assert.deepEqual(texts(), ["Menu", "Open"]);
  sdk.ui.closeAll();
  assert.equal(sdk.ui.active(), false);
});

test("confirm starts on No, switches with next and previous, and double tap means No", async () => {
  const yes = harness();
  const answers = [];
  yes.sdk.ui.confirm({ title: "Delete?", message: "This removes the note for good.", yes: "Delete", no: "Keep", onYes: () => answers.push("yes"), onNo: () => answers.push("no") });
  await yes.settle();
  assert.deepEqual(yes.texts(), ["Delete?", "This removes the note for good.", "Keep", "Delete"]);
  assert.equal(yes.chosen(), "Keep");
  await yes.input(SDK_INPUT.tap);
  assert.deepEqual(answers, ["no"]);
  assert.equal(yes.sdk.ui.active(), false);

  yes.sdk.ui.confirm({ message: "Sure?", onYes: () => answers.push("yes"), onNo: () => answers.push("no") });
  await yes.settle();
  await yes.input(SDK_INPUT.next);
  assert.equal(yes.chosen(), "Yes");
  await yes.input(SDK_INPUT.tap);
  yes.sdk.ui.confirm({ message: "Again?", defaultYes: true, onNo: () => answers.push("no") });
  await yes.settle();
  await yes.input(SDK_INPUT.doubleTap);
  assert.deepEqual(answers, ["no", "yes", "no"]);
});

test("the reader wraps any length of text and pages through it with a page count", async () => {
  const { sdk, settle, input, texts, hint } = harness();
  // The page count ends the hint line: "... · 2 of 9".
  const page = () => /(\d+) of (\d+)$/.exec(hint() || "");
  const words = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
  const reader = sdk.ui.reader({ title: "Story", text: words, loading: "Loading..." });
  await settle();
  const firstPage = texts()[1];
  assert.ok(firstPage.startsWith("word0 "));
  const rows = firstPage.split("\n").length;
  assert.ok(rows >= 5, `${rows} rows a page`);
  const pages = Number(page()[2]);
  assert.ok(pages > 2 && page()[1] === "1");
  await input(SDK_INPUT.next);
  assert.equal(page()[1], "2");
  assert.notEqual(texts()[1], firstPage);
  await input(SDK_INPUT.previous); await input(SDK_INPUT.previous);
  assert.equal(texts()[1], firstPage);
  for (let i = 0; i < pages + 3; i++) await input(SDK_INPUT.tap);
  assert.equal(Number(page()[1]), pages, "stops at the last page");
  assert.ok(texts()[1].includes("word399"));
  await reader.setText("short");
  await settle();
  assert.deepEqual(texts(), ["Story", "short"]);
  assert.equal(hint(), null, "one page needs no hint");
});

test("progress draws a bar that grows, clamps its value, and closes", async () => {
  const { sdk, settle, state, texts } = harness();
  const progress = sdk.ui.progress({ title: "Sync", message: "Starting" });
  await settle();
  const bars = () => state.frames.at(-1).filter((op) => op[0] === "frr");
  assert.equal(bars().length, 1, "track only at 0");
  assert.deepEqual(texts(), ["Sync", "0%", "Starting"]);
  progress.set(0.5, "Halfway");
  await settle();
  assert.equal(bars().length, 2);
  assert.equal(bars()[1][3], Math.round(bars()[0][3] / 2));
  assert.deepEqual(texts(), ["Sync", "50%", "Halfway"]);
  progress.set(7);
  await settle();
  assert.equal(texts()[1], "100%");
  progress.close();
  assert.equal(sdk.ui.active(), false);
});

test("an error thrown by a screen's callback is reported, not lost", async () => {
  const { sdk, settle, input, state } = harness();
  sdk.ui.list({ items: ["A"], onSelect() { throw new Error("select broke"); } });
  await settle();
  await input(SDK_INPUT.tap);
  assert.deepEqual(state.errors, ["select broke"]);
});

test("supports() answers for known features and no others", () => {
  const { sdk } = harness();
  for (const name of ["canvas", "ui", "ai.ask", "mic", "log"]) assert.equal(sdk.supports(name), true, name);
  assert.equal(sdk.supports("camera"), false);
  assert.equal(sdk.supports(), false);
  sdk.features.push("camera");
  assert.equal(sdk.supports("camera"), false, "the public list is a copy");
});

test("version 1's surface is frozen: nothing listed in the fixture may disappear", () => {
  const { sdk } = harness();
  const fixturePath = path.join(__dirname, "fixtures/sdk-v1-surface.json");
  const surface = (object, prefix = "") => Object.keys(object).sort().flatMap((key) => {
    const value = object[key];
    const name = prefix + key;
    return value && typeof value === "object" && !Array.isArray(value) && !/^[A-Z]+$/.test(key) && key !== "canvas"
      ? [name, ...surface(value, name + ".")] : [name];
  });
  const current = { apiVersion: sdk.apiVersion, members: surface(sdk), features: [...sdk.features].sort(),
    events: { ...sdk.EVENT }, fonts: { ...sdk.FONTS }, align: { ...sdk.ALIGN } };
  if (process.env.UPDATE_SDK_SURFACE === "1") fs.writeFileSync(fixturePath, JSON.stringify(current, null, 2) + "\n");
  const frozen = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
  assert.equal(sdk.apiVersion, SDK_API_VERSION);
  assert.equal(frozen.apiVersion, 1);
  for (const member of frozen.members) assert.ok(current.members.includes(member), `${member} was removed from version 1`);
  for (const feature of frozen.features) assert.ok(current.features.includes(feature), `feature ${feature} was removed`);
  assert.deepEqual(current.events, frozen.events, "event numbers must not change");
  assert.deepEqual(current.fonts, frozen.fonts, "font numbers must not change");
  assert.deepEqual(current.align, frozen.align, "align numbers must not change");
  // Additions are allowed, and must be recorded: run with UPDATE_SDK_SURFACE=1 and note them in sdk/CHANGELOG.md.
  assert.deepEqual(current.members, frozen.members, "the surface grew: update the fixture and sdk/CHANGELOG.md");
});
