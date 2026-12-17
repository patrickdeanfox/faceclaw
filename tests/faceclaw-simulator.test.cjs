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

test("every stand-in file replaces a phone file, and is used", async () => {
  const { bundleFaceclaw, FACECLAW_STAND_IN_FILES } = await importBuild();
  const used = bundleFaceclaw().standIns;
  const files = fs.readdirSync(path.join(root, STAND_IN_DIR)).filter((name) => name.endsWith(".ts")).map((name) => `app/native/${name}`);
  assert.deepEqual(used, files.concat(Object.keys(FACECLAW_STAND_IN_FILES)).sort(), "a stand-in nothing imports is dead code");
  for (const id of used) assert.ok(fs.existsSync(path.join(root, id)), `${id} has no phone file to stand in for`);
});

/** Each stand-in with the phone file it replaces. */
async function standInPairs() {
  const { FACECLAW_STAND_IN_FILES } = await importBuild();
  const native = fs.readdirSync(path.join(root, STAND_IN_DIR)).filter((entry) => entry.endsWith(".ts")).map((name) => [`app/native/${name}`, `${STAND_IN_DIR}/${name}`]);
  return native.concat(Object.entries(FACECLAW_STAND_IN_FILES));
}

// Names a phone file exports that its stand-in leaves out, because they are one phone's own machinery and no other file in the app uses them.
const NOT_STOOD_IN = {
  "app/native/media-controller.ts": ["FaceclawMediaControllerBridge", "AndroidMediaSource", "chooseAndroidMediaSource", "AndroidMediaControllerBridge", "withSpotifyExtras"],
};

test("a name a stand-in leaves out is used by no other app file", () => {
  const appFiles = fs.readdirSync(path.join(root, "app"), { recursive: true }).filter((name) => name.endsWith(".ts")).map((name) => `app/${name}`);
  for (const [phoneFile, names] of Object.entries(NOT_STOOD_IN)) {
    const module = path.basename(phoneFile, ".ts");
    for (const file of appFiles) {
      // The phone file and its other-platform twins (name.ios.ts) are what the stand-in replaces.
      if (path.basename(file).split(".")[0] === module) continue;
      const source = fs.readFileSync(path.join(root, file), "utf8");
      for (const line of source.split("\n").filter((text) => text.includes(`/${module}"`))) {
        for (const name of names) assert.ok(!new RegExp(`\\b${name}\\b`).test(line), `${file} imports ${name}`);
      }
    }
  }
});

test("a stand-in exports every name its phone file exports", async () => {
  // Names declared in the file, and names passed on from another file in braces; a star re-export must be matched by one.
  const exported = (source) => [...source.matchAll(/^export (?:async )?(?:function|const|let|class|type) (\w+)/gm)].map((match) => match[1])
    .concat([...source.matchAll(/^export \{([^}]*)\}/gm)].flatMap((match) => match[1].split(",").map((name) => name.replace(/\btype\b/, "").trim().split(/\s+as\s+/).pop())).filter(Boolean));
  const stars = (source) => [...source.matchAll(/^export \* from "([^"]+)"/gm)].map((match) => path.basename(match[1]));
  for (const [phoneFile, standInFile] of await standInPairs()) {
    const phone = fs.readFileSync(path.join(root, phoneFile), "utf8");
    const standIn = fs.readFileSync(path.join(root, standInFile), "utf8");
    const leftOut = NOT_STOOD_IN[phoneFile] ?? [];
    for (const member of exported(phone)) assert.ok(leftOut.includes(member) || exported(standIn).includes(member), `${standInFile} lacks ${member}`);
    assert.deepEqual(stars(standIn), stars(phone), `${standInFile} passes on different files than ${phoneFile}`);
  }
});

test("stock EvenHub text uses the phone's own font code, with only the header of the 6 MB font file", async () => {
  const { bundleFaceclaw, FACECLAW_APP_FILE_HEADS, faceclawFontsScript } = await importBuild();
  assert.ok(bundleFaceclaw().modules.includes("app/graphics/evenhub-font.ts"), "the stock font module is not in the bundle");
  const files = JSON.parse(/^var SIM_APP_FILES = (.*);$/m.exec(faceclawFontsScript())[1]);
  for (const head of FACECLAW_APP_FILE_HEADS) {
    const file = files.find((entry) => entry.path === head.path);
    assert.ok(file, head.path);
    assert.equal(Buffer.from(file.base64, "base64").length, head.bytes);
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
