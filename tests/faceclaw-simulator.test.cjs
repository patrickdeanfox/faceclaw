// "Faceclaw itself" in the SDK simulator: the bundle of the phone app's shell
// and built-in apps (scripts/build-faceclaw-simulator.mjs) and its place in
// the built page. Whether the shell then paints and takes gestures needs a
// browser, which these tests do not have.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const root = path.join(__dirname, "..");
const STAND_IN_DIR = "sdk/simulator/faceclaw/native";
const importBuild = () => import(pathToFileURL(path.join(root, "scripts/build-faceclaw-simulator.mjs")).href);

test("the bundle holds the shell, the launcher and every built-in app", async () => {
  const { bundleFaceclaw, FACECLAW_ENTRY } = await importBuild();
  const built = bundleFaceclaw();
  for (const needed of [FACECLAW_ENTRY, "app/ui/shell/shell.ts", "app/apps/launcher/launcher-app.ts", "app/apps/all-apps.ts", "app/apps/timer/index.ts"]) {
    assert.ok(built.modules.includes(needed), `${needed} is missing from the bundle`);
  }
  assert.match(built.script, /^var FACECLAW_REQUIRE = /);
});

test("every stand-in file replaces a phone file of the same name, and is used", async () => {
  const { bundleFaceclaw } = await importBuild();
  const used = bundleFaceclaw().standIns;
  const files = fs.readdirSync(path.join(root, STAND_IN_DIR)).filter((name) => name.endsWith(".ts")).sort();
  assert.deepEqual(used.map((id) => path.basename(id)), files, "a stand-in nothing imports is dead code");
  for (const name of files) assert.ok(fs.existsSync(path.join(root, "app/native", name)), `${name} has no phone file to stand in for`);
});

test("a stand-in exports every name its phone file exports", () => {
  const exported = (source) => [...source.matchAll(/^export (?:async )?(?:function|const|let|class|type) (\w+)/gm)].map((match) => match[1]);
  for (const name of fs.readdirSync(path.join(root, STAND_IN_DIR)).filter((entry) => entry.endsWith(".ts"))) {
    const phone = exported(fs.readFileSync(path.join(root, "app/native", name), "utf8"));
    const standIn = exported(fs.readFileSync(path.join(root, STAND_IN_DIR, name), "utf8"));
    for (const member of phone) assert.ok(standIn.includes(member), `${name}: the stand-in lacks ${member}`);
  }
});

test("the shell's fonts are built into the page for the font stand-in", async () => {
  const { FACECLAW_FONTS, faceclawFontsScript } = await importBuild();
  const script = faceclawFontsScript();
  assert.match(script, /^var SIM_EXTRA_FONTS = \[/);
  for (const font of FACECLAW_FONTS) {
    assert.ok(fs.existsSync(path.join(root, "app/fonts/ttf", font.path)), font.path);
    assert.ok(script.includes(`"path":"${font.path}"`), font.path);
  }
});

test("the built page offers Faceclaw itself and carries its bundle", () => {
  const page = fs.readFileSync(path.join(root, "sdk/simulator/index.html"), "utf8");
  assert.ok(page.includes('id="faceclawMode"'));
  assert.ok(page.includes("var FACECLAW_REQUIRE = "));
});
