#!/usr/bin/env node
// Builds the part of the simulator that runs Faceclaw's own shell, launcher
// and windows in a browser: sdk/simulator/faceclaw/ compiled together with
// the phone code it imports, phone-only modules replaced by the stand-ins in
// sdk/simulator/faceclaw/native/ and sdk/simulator/platform.js.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleModules } from "./sdk-sim/bundle.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FACECLAW_ENTRY = "sdk/simulator/faceclaw/controller.ts";
/** Answered by SIM_PLATFORM in sdk/simulator/platform.js. Keep in sync with PLATFORM_MODULES in build-sdk-simulator.mjs. */
export const FACECLAW_PLATFORM_IDS = ["@nativescript/core", "app/native/font-renderer.ts", "app/graphics/installed-fonts.ts"];

const STAND_IN_DIR = "sdk/simulator/faceclaw/native";
const FACECLAW_WORLD = "sdk/simulator/faceclaw/world.ts";

/** Phone files outside app/native/ that the simulator replaces, each with its stand-in. */
export const FACECLAW_STAND_IN_FILES = {
  "app/apps/evenhub/sdk/ai.ts": "sdk/simulator/faceclaw/evenhub/ai.ts",
  "app/apps/evenhub/sdk/translate.ts": "sdk/simulator/faceclaw/evenhub/translate.ts",
};

export function bundleFaceclaw() {
  return bundleModules({
    root, entries: [FACECLAW_ENTRY], loaderName: "FACECLAW_REQUIRE", platformIds: FACECLAW_PLATFORM_IDS,
    standInDir: STAND_IN_DIR, standInFor: "app/native/", standInFiles: FACECLAW_STAND_IN_FILES,
    // One copy for the page and every worker, as the phone has one native object behind each: the stand-ins,
    // and the file through which they reach the page.
    sharedModules: [FACECLAW_WORLD, ...readdirSync(join(root, STAND_IN_DIR)).filter((name) => name.endsWith(".ts")).map((name) => `app/native/${name}`),
      ...Object.keys(FACECLAW_STAND_IN_FILES)],
    // Neither phone: code that asks which one it is on takes its "not here" path.
    platformGlobal: { isAndroid: false, isIOS: false },
    // The font files and TTF modules only work "on a phone", but everything they need is the font renderer, which the
    // page stands in for (platform.js). Telling them they are on one is what lets the shell use its real fonts.
    platformGlobalFor: { "app/native/font-files.ts": { isAndroid: false, isIOS: true }, "app/graphics/ttf-font.ts": { isAndroid: false, isIOS: true } },
    // Plain JavaScript packages that run in a browser as they are: unpacking installed app packages
    // (app/apps/evenhub/ehpk.ts), reading PNG files (app/graphics/imagefile.ts) and the Terminal app's screen model.
    packages: { fzstd: "node_modules/fzstd/lib/index.js", "upng-js": "node_modules/upng-js/UPNG.js", pako: "node_modules/pako/dist/pako.js",
      "@xterm/headless": "node_modules/@xterm/headless/lib-headless/xterm-headless.js",
      // The glasses' own text measuring, which the stock font (app/graphics/evenhub-font.ts) lays text out with.
      "@evenrealities/pretext": "node_modules/@evenrealities/pretext/dist/font_measure.js" },
  });
}

/** Fonts the shell can be set to, beyond the one SDK text uses: built into the page for sdk/simulator/platform.js. */
export const FACECLAW_FONTS = [
  { path: "Roboto-Light.ttf", family: "Roboto", style: "Light", weight: 300 },
  { path: "Roboto-Bold.ttf", family: "Roboto", style: "Bold", weight: 700 },
];
const FONT_DIR = "app/fonts/ttf";

/** The app's own bundled files the shell and built-in apps read at run time, relative to app/: built into the page for platform.js. */
export const FACECLAW_APP_FILES = [
  "fonts/terminus/ter-u12n.bdf", "fonts/terminus/ter-u16n.bdf", "fonts/terminus/ter-u24n.bdf", "fonts/terminus/ter-u32n.bdf",
  "fonts/terminusv/terv12n.bdf",
  "images/faceclaw-logo.png", "images/faceclaw-logo-dashboard.png", "images/EvenRealitiesLogo.png",
];

/**
 * Bundled files of which the page carries only the first bytes. The glasses' Chinese, Japanese and Korean font is
 * 6 MB; its header gives the stock font its real line metrics (sdk/simulator/faceclaw/native/lvgl-font.ts HEADER_BYTES).
 */
export const FACECLAW_APP_FILE_HEADS = [
  { path: "fonts/source-han-sans/SourceHanSansSC-Light-20.lvgl.bin", bytes: 0x40 },
];

/** The script lines that hand those fonts and files to platform.js. */
export function faceclawFontsScript() {
  const fonts = FACECLAW_FONTS.map((font) => ({ ...font, base64: readFileSync(join(root, FONT_DIR, font.path)).toString("base64") }));
  const files = FACECLAW_APP_FILES.map((path) => ({ path, base64: readFileSync(join(root, "app", path)).toString("base64") }))
    .concat(FACECLAW_APP_FILE_HEADS.map(({ path, bytes }) => ({ path, base64: readFileSync(join(root, "app", path)).subarray(0, bytes).toString("base64") })));
  return `var SIM_EXTRA_FONTS = ${JSON.stringify(fonts)};\nvar SIM_APP_FILES = ${JSON.stringify(files)};`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const built = bundleFaceclaw();
  if (process.argv.includes("--list")) console.log(JSON.stringify({ modules: built.modules.length, standIns: built.standIns }, null, 1));
  else process.stdout.write(built.script);
}
