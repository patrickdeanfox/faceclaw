#!/usr/bin/env node
// Builds the part of the simulator that runs Faceclaw's own shell, launcher
// and windows in a browser: sdk/simulator/faceclaw/ compiled together with
// the phone code it imports, phone-only modules replaced by the stand-ins in
// sdk/simulator/faceclaw/native/ and sdk/simulator/platform.js.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundleModules } from "./sdk-sim/bundle.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const FACECLAW_ENTRY = "sdk/simulator/faceclaw/controller.ts";
/** Answered by SIM_PLATFORM in sdk/simulator/platform.js. Keep in sync with PLATFORM_MODULES in build-sdk-simulator.mjs. */
export const FACECLAW_PLATFORM_IDS = ["@nativescript/core", "app/native/font-renderer.ts", "app/graphics/installed-fonts.ts", "app/graphics/evenhub-font.ts"];

/** Phone files outside app/native/ that the simulator replaces, each with its stand-in. */
export const FACECLAW_STAND_IN_FILES = {
  "app/apps/evenhub/sdk/ai.ts": "sdk/simulator/faceclaw/evenhub/ai.ts",
};

export function bundleFaceclaw() {
  return bundleModules({
    root, entries: [FACECLAW_ENTRY], loaderName: "FACECLAW_REQUIRE", platformIds: FACECLAW_PLATFORM_IDS,
    standInDir: "sdk/simulator/faceclaw/native", standInFor: "app/native/", standInFiles: FACECLAW_STAND_IN_FILES,
    // Neither phone: code that asks which one it is on takes its "not here" path.
    platformGlobal: { isAndroid: false, isIOS: false },
    // The font files and TTF modules only work "on a phone", but everything they need is the font renderer, which the
    // page stands in for (platform.js). Telling them they are on one is what lets the shell use its real fonts.
    platformGlobalFor: { "app/native/font-files.ts": { isAndroid: false, isIOS: true }, "app/graphics/ttf-font.ts": { isAndroid: false, isIOS: true } },
    // Plain JavaScript packages that run in a browser as they are: unpacking installed app packages
    // (app/apps/evenhub/ehpk.ts) and reading PNG files (app/graphics/imagefile.ts).
    packages: { fzstd: "node_modules/fzstd/lib/index.js", "upng-js": "node_modules/upng-js/UPNG.js", pako: "node_modules/pako/dist/pako.js" },
  });
}

/** Fonts the shell can be set to, beyond the one SDK text uses: built into the page for sdk/simulator/platform.js. */
export const FACECLAW_FONTS = [
  { path: "Roboto-Light.ttf", family: "Roboto", style: "Light", weight: 300 },
  { path: "Roboto-Bold.ttf", family: "Roboto", style: "Bold", weight: 700 },
];
const FONT_DIR = "app/fonts/ttf";

/** The script line that hands those fonts to platform.js. */
export function faceclawFontsScript() {
  const fonts = FACECLAW_FONTS.map((font) => ({ ...font, base64: readFileSync(join(root, FONT_DIR, font.path)).toString("base64") }));
  return `var SIM_EXTRA_FONTS = ${JSON.stringify(fonts)};`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const built = bundleFaceclaw();
  if (process.argv.includes("--list")) console.log(JSON.stringify({ modules: built.modules.length, standIns: built.standIns }, null, 1));
  else process.stdout.write(built.script);
}
