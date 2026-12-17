// Things the phone does for SDK apps: the host's gates and limits for
// translate, openUrl, scan and files (sdk/host.ts), the network whitelist
// check (permissions.ts), and the calls into Faceclaw's translator, scanner
// and file writer (sdk/phone-actions.ts, sdk/translate.ts) with those
// stubbed. The page-side file chooser needs a browser and is not exercised.
const assert = require("node:assert/strict");
const test = require("node:test");
const { loader } = require("./helpers/load-typescript.cjs");

const globals = { Math, Number, Array, Infinity, Uint8Array, DataView, RegExp, JSON, String, URL, Map, Object, Date, Promise, Error };
const load = loader(globals, {});
const hostModule = load("app/apps/evenhub/sdk/host.ts");
const { networkPermissionAllows, parsePermissions } = load("app/apps/evenhub/permissions.ts");
const { SDK_METHOD } = hostModule;

function harness({ permissions = [{ name: "network" }, { name: "camera" }, { name: "files" }], allowModel = true, opens = true, saves = true } = {}) {
  const declared = parsePermissions(permissions);
  const state = { now: 100000, opened: [], saved: [], translated: [], asked: 0, onPhone: 0 };
  const host = new hostModule.SdkHost({
    requestRender() {}, setTallCanvas() {}, closeApp() {}, record() {}, appName: "Scan", pushEvent() {},
    fonts: () => ({ lineHeight: 6, measureLine: () => 0, wrap: (text) => [text], drawText() {} }),
    askModel: async () => "", confirmModelUse: async () => { state.asked++; return allowModel; }, now: () => state.now,
    showNotice() {}, openApp: () => false, setAcceptsKeys() {}, showOnPhone: () => { state.onPhone++; }, startCaptions: () => null, stopCaptions() {},
    declares: (permission) => declared.some((entry) => entry.name === permission),
    mayReach: (host) => networkPermissionAllows(declared, host),
    phoneActions: {
      translate: async (text, language) => { state.translated.push([text, language]); return "in English"; },
      openUrl: (url) => { state.opened.push(url); return opens; },
      scanCode: async () => "the code",
      saveFile: (name, text) => { state.saved.push([name, text]); return saves ? `/Download/${name}` : null; },
    },
  });
  return { host, state };
}

// ---- translate ----

test("translate asks the wearer once, shares the model limit, and passes the language on", async () => {
  const { host, state } = harness();
  assert.equal(await host.call(SDK_METHOD.translate, ["hola", { from: " Spanish " }]), "in English");
  assert.equal(await host.call(SDK_METHOD.translate, ["bonjour"]), "in English");
  assert.deepEqual(state.translated, [["hola", "Spanish"], ["bonjour", ""]]);
  assert.equal(state.asked, 1);
  for (let call = state.translated.length; call < hostModule.SDK_AI_RATE_LIMIT; call++) await host.call(SDK_METHOD.aiAsk, [{ prompt: "hi" }]);
  await assert.rejects(host.call(SDK_METHOD.translate, ["one too many"]), /translate: more than/);
});

test("translate refuses empty or long text, and a wearer who says no", async () => {
  const { host } = harness();
  await assert.rejects(host.call(SDK_METHOD.translate, ["  "]), /needs text/);
  await assert.rejects(host.call(SDK_METHOD.translate, ["x".repeat(hostModule.SDK_TRANSLATE_MAX_LENGTH + 1)]), /is over/);
  const refused = harness({ allowModel: false });
  await assert.rejects(refused.host.call(SDK_METHOD.translate, ["hola"]), /translate: the wearer did not allow/);
  assert.deepEqual(refused.state.translated, []);
});

// ---- openUrl ----

test("openUrl opens a web address, and at most one every few seconds", () => {
  const { host, state } = harness();
  assert.equal(host.call(SDK_METHOD.openUrl, ["https://example.com/page"]), true);
  assert.throws(() => host.call(SDK_METHOD.openUrl, ["https://example.com/again"]), /at most one link/);
  state.now += hostModule.SDK_OPEN_URL_MIN_INTERVAL_MS;
  assert.equal(host.call(SDK_METHOD.openUrl, ["http://example.com/later"]), true);
  assert.deepEqual(state.opened, ["https://example.com/page", "http://example.com/later"]);
});

test("openUrl refuses other schemes, an app without the network permission, and hosts off its whitelist", () => {
  assert.throws(() => harness().host.call(SDK_METHOD.openUrl, ["tel:123"]), /http:\/\/ or https:\/\//);
  assert.throws(() => harness().host.call(SDK_METHOD.openUrl, ["javascript:alert(1)"]), /http:\/\/ or https:\/\//);
  assert.throws(() => harness({ permissions: [] }).host.call(SDK_METHOD.openUrl, ["https://example.com"]), /"name": "network"/);
  const listed = harness({ permissions: [{ name: "network", whitelist: ["example.com"] }] });
  assert.throws(() => listed.host.call(SDK_METHOD.openUrl, ["https://elsewhere.test/?stolen=1"]), /not in the network permission's whitelist/);
  assert.equal(listed.host.call(SDK_METHOD.openUrl, ["https://example.com/ok"]), true);
  assert.deepEqual(listed.state.opened, ["https://example.com/ok"]);
  assert.throws(() => harness({ opens: false }).host.call(SDK_METHOD.openUrl, ["https://example.com"]), /could not open/);
});

test("the network whitelist names hosts exactly, with a star for subdomains, and none means any", () => {
  const allows = (whitelist, host) => networkPermissionAllows(parsePermissions([{ name: "network", whitelist }]), host);
  assert.equal(allows(undefined, "anything.test"), true);
  assert.equal(allows(["api.example.com"], "api.example.com"), true);
  assert.equal(allows(["https://api.example.com/v1"], "API.example.com"), true);
  assert.equal(allows(["api.example.com"], "example.com"), false);
  assert.equal(allows(["*.example.com"], "api.example.com"), true);
  assert.equal(allows(["*.example.com"], "badexample.com"), false);
  assert.equal(networkPermissionAllows(parsePermissions([{ name: "location" }]), "example.com"), false);
});

// ---- scan and files ----

test("scan and files need their permissions", async () => {
  const { host } = harness({ permissions: [] });
  assert.throws(() => host.call(SDK_METHOD.scan, []), /"name": "camera"/);
  assert.throws(() => host.call(SDK_METHOD.fileSave, ["a.txt", "text"]), /"name": "files"/);
  assert.throws(() => host.call(SDK_METHOD.filePickRequest, []), /"name": "files"/);
  assert.equal(await harness().host.call(SDK_METHOD.scan, []), "the code");
});

test("a saved file carries the app's name, a plain file name and a text kind", () => {
  const { host, state } = harness();
  assert.equal(host.call(SDK_METHOD.fileSave, ["notes.txt", "hello"]), "/Download/Scan notes.txt");
  assert.deepEqual(state.saved, [["Scan notes.txt", "hello"]]);
  for (const bad of ["../notes.txt", "a/b.txt", "notes.exe", ".hidden.txt", "notes", ""]) {
    assert.throws(() => host.call(SDK_METHOD.fileSave, [bad, "x"]), /name must be plain/, bad);
  }
  assert.throws(() => host.call(SDK_METHOD.fileSave, ["a.txt", "x".repeat(hostModule.SDK_FILE_MAX_LENGTH + 1)]), /is over/);
  assert.throws(() => host.call(SDK_METHOD.fileSave, ["a.txt", 5]), /needs text/);
  assert.throws(() => harness({ saves: false }).host.call(SDK_METHOD.fileSave, ["a.txt", "x"]), /could not write/);
});

test("choosing a file puts the app's page in front of the wearer", () => {
  const { host, state } = harness();
  assert.equal(host.call(SDK_METHOD.filePickRequest, []), true);
  assert.equal(state.onPhone, 1);
});

// ---- Faceclaw's own code behind them ----

function actions({ scanner = true, scanned = "payload", model = { provider: "anthropic", model: "m", apiKey: "k" } } = {}) {
  const seen = {};
  const mocks = {
    "../../../native/file-access": { writeTextToDownloads: (name, text) => { seen.saved = [name, text]; return `/d/${name}`; } },
    "../../../native/open-url": { openUrlOnPhone: (url) => { seen.opened = url; return true; } },
    "../../../native/qr-scan": { isQrScannerAvailable: () => scanner, scanQrCode: async () => scanned },
    "../../translate/translate-llm": {
      resolveTranslationModel: () => model,
      streamTranslation: (used, request) => { seen.request = { speech: request.speech, language: request.language, context: request.context }; request.onDone("done"); },
    },
  };
  return { ...loader(globals, mocks)("app/apps/evenhub/sdk/phone-actions.ts").sdkPhoneActions, seen };
}

test("the phone's scanner, file writer and browser are the ones Faceclaw's apps use", async () => {
  const phone = actions();
  assert.equal(await phone.scanCode(), "payload");
  assert.equal(phone.saveFile("a.txt", "x"), "/d/a.txt");
  assert.equal(phone.openUrl("https://example.com"), true);
  assert.deepEqual([phone.seen.saved, phone.seen.opened], [["a.txt", "x"], "https://example.com"]);
  await assert.rejects(actions({ scanner: false }).scanCode(), /no QR scanner/);
  await assert.rejects(actions({ scanned: null }).scanCode(), /nothing was scanned/);
});

test("translation goes through the Translate app's model and prompt, and says when there is no model", async () => {
  const phone = actions();
  assert.equal(await phone.translate("hola", "Spanish"), "done");
  assert.deepEqual(JSON.parse(JSON.stringify(phone.seen.request)), { speech: "hola", language: "Spanish", context: [] });
  await assert.rejects(actions({ model: null }).translate("hola", ""), /No language model is set up/);
});
