// The offline app checker (scripts/validate-sdk-app.mjs) and the SDK's type
// file (sdk/faceclaw-sdk.d.ts).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { loader } = require("./helpers/load-typescript.cjs");

const root = path.join(__dirname, "..");
const example = (name) => fs.readFileSync(path.join(root, "sdk/examples", name), "utf8");
const validator = import(path.join(root, "scripts/validate-sdk-app.mjs"));
const validate = async (html) => (await validator).validateSdkApp(html);

const app = (script, manifest = '{ "title": "T", "sdk": 1 }', extraHead = "") =>
  `<!doctype html><html><head><script type="application/faceclaw-manifest+json">${manifest}</script>${extraHead}</head><body><p id="s"></p><script>${script}</script></body></html>`;
const GOOD = 'var sdk = window.faceclawSdk; function draw() { sdk.begin(); sdk.fillRect(0, 0, 20, 20, 15); sdk.present(); } sdk.run({ init: draw, event: draw });';

test("both bundled examples pass, with frames drawn and a picture", async () => {
  for (const name of ["hello.html", "ask.html"]) {
    const report = await validate(example(name));
    assert.deepEqual(report.errors, [], name);
    assert.equal(report.ok, true);
    assert.ok(report.frames >= 1, `${name} drew ${report.frames}`);
    assert.ok(report.picture.split("\n").some((row) => /\S/.test(row)), `${name} picture has ink`);
  }
});

test("the dry run exercises the app: the ask example dictates, asks and shows the answer", async () => {
  const report = await validate(example("ask.html"));
  assert.ok(report.frames >= 3, `drew ${report.frames}`);
});

test("a file that is not an app, or has a bad manifest, fails at the first check", async () => {
  assert.match((await validate("<html></html>")).errors[0], /manifest/);
  const report = await validate(app(GOOD, '{ "title": "" }'));
  assert.equal(report.ok, false);
  assert.match(report.errors[0], /title/);
});

test("syntax errors, modules and outside scripts are refused before anything runs", async () => {
  assert.match((await validate(app("var x = ;"))).errors.join("\n"), /syntax error/);
  const outside = await validate(app(GOOD, undefined, '<script src="https://cdn.example.com/lib.js"></script>'));
  assert.match(outside.errors.join("\n"), /loads from a src address/);
  assert.match(outside.errors.join("\n"), /declares no network permission/);
  assert.equal(outside.frames, 0);
});

test("a global the browser owns is an error, but the same name inside a function is fine", async () => {
  const clash = await validate(app("var top = 0, count = 1; " + GOOD));
  assert.match(clash.errors.join("\n"), /global named "top"/);
  const second = await validate(app("var a = 1, status = 2; " + GOOD));
  assert.match(second.errors.join("\n"), /global named "status"/);
  const inner = await validate(app('function f() { var top = 1; var name = "x"; return top + name; } var text = "var top = 3"; // var status\n' + GOOD));
  assert.deepEqual(inner.errors, []);
});

test("an app that throws, never starts, never draws, or draws badly fails with the reason", async () => {
  assert.match((await validate(app("laps.push(1);"))).errors.join("\n"), /failed while loading: laps is not defined/);
  assert.match((await validate(app("var sdk = window.faceclawSdk; sdk.run({ init: function () { missing(); } });"))).errors.join("\n"), /the app threw: missing is not defined/);
  assert.match((await validate(app("var quiet = 1;"))).errors.join("\n"), /never started the SDK canvas/);
  assert.match((await validate(app("window.faceclawSdk.run({});"))).errors.join("\n"), /never drew a frame/);
  const bad = "var sdk = window.faceclawSdk; sdk.run({ init: function () { sdk.begin(); sdk.fillRect(0, 0, 10, 10, 99); sdk.present(); } });";
  assert.match((await validate(app(bad))).errors.join("\n"), /1 drawing call\(s\) in the last frame were malformed/);
  const onTap = "var sdk = window.faceclawSdk; function d() { sdk.begin(); sdk.fillRect(0,0,5,5,15); sdk.present(); } sdk.run({ init: d, event: function (e) { if (e === sdk.EVENT.TAP) boom(); } });";
  assert.match((await validate(app(onTap))).errors.join("\n"), /the app threw: boom is not defined/);
});

test("network use without the permission warns; declared permissions warn that the assistant cannot install", async () => {
  const fetching = await validate(app(GOOD + ' function load() { return fetch("https://api.example.com"); }'));
  assert.equal(fetching.ok, true);
  assert.match(fetching.warnings.join("\n"), /fetch.*no network permission/);
  const declared = await validate(app(GOOD, '{ "title": "T", "permissions": [{ "name": "network" }] }'));
  assert.equal(declared.ok, true);
  assert.match(declared.warnings.join("\n"), /assistant cannot install/);
});

test("the command line prints a verdict and exits 0 or 1", () => {
  const script = path.join(root, "scripts/validate-sdk-app.mjs");
  const good = execFileSync(process.execPath, [script, path.join(root, "sdk/examples/hello.html")], { encoding: "utf8" });
  assert.match(good, /^PASS {3}"Hello"/m);
  const tmp = path.join(require("node:os").tmpdir(), `fc-sdk-bad-${process.pid}.html`);
  fs.writeFileSync(tmp, app("var top = 1;" + GOOD));
  try {
    assert.throws(() => execFileSync(process.execPath, [script, tmp], { encoding: "utf8", stdio: "pipe" }), (error) => error.status === 1 && /FAIL/.test(error.stdout));
  } finally { fs.unlinkSync(tmp); }
});

test("the type file names every member of the SDK object", () => {
  const { FACECLAW_SDK_SCRIPT } = loader({})("app/apps/evenhub/sdk/shim.ts");
  const types = fs.readFileSync(path.join(root, "sdk/faceclaw-sdk.d.ts"), "utf8");
  const body = types.slice(types.indexOf("interface FaceclawSdk {"), types.indexOf("interface Window"));
  const coreBlock = FACECLAW_SDK_SCRIPT.slice(FACECLAW_SDK_SCRIPT.indexOf("var sdk = {"));
  const core = coreBlock.slice(0, coreBlock.indexOf("\n  };"));
  const members = [...core.matchAll(/^ {4}(\w+):/gm)].map((match) => match[1]);
  const services = [...FACECLAW_SDK_SCRIPT.matchAll(/^ {2}sdk\.(\w+) = /gm)].map((match) => match[1]);
  assert.ok(members.length >= 20 && services.length >= 9);
  for (const member of members.concat(services)) assert.ok(new RegExp(`^ {2}(?:readonly )?${member}[(:]`, "m").test(body), `${member} is missing from the type file`);
  const nested = { store: ["get", "set", "remove"], mic: ["start", "stop", "onFrames"], voice: ["dictate"], ai: ["LIMITS", "ask"] };
  for (const [group, names] of Object.entries(nested)) {
    const block = body.slice(body.indexOf(`readonly ${group}: {`));
    for (const name of names) assert.ok(block.slice(0, block.indexOf("\n  };")).includes(`${name}`), `${group}.${name}`);
  }
});
