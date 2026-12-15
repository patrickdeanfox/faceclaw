#!/usr/bin/env node
// Builds sdk/simulator/index.html: a page that runs a one-file SDK app in a
// browser, with no phone or glasses. It embeds
//   - the real page-side SDK script from app/apps/evenhub/sdk/shim.ts,
//   - the real host, drawing and text-layout code (ENTRY_MODULES and what
//     they import), compiled from TypeScript as it stands,
//   - the font the phone draws SDK text with,
// so the simulator cannot drift from the phone app. Only the platform edge is
// replaced (PLATFORM_MODULES, answered by sdk/simulator/platform.js).
// Run after changing any of those; `--check` exits 1 if the built file is
// stale (tests/sdk-simulator.test.cjs runs that).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { bundleFaceclaw, faceclawFontsScript } from "./build-faceclaw-simulator.mjs";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHIM_SOURCE = join(root, "app/apps/evenhub/sdk/shim.ts");
const TEMPLATE = join(root, "sdk/simulator/template.html");
const PLATFORM = join(root, "sdk/simulator/platform.js");
const TTF_METRICS = join(root, "scripts/sdk-sim/ttf-metrics.mjs");
const FONT = join(root, "app/fonts/ttf/Roboto-Regular.ttf");
const OUTPUT = join(root, "sdk/simulator/index.html");
const SHIM_PLACEHOLDER = "/*__FACECLAW_SDK_SHIM__*/";
const BUNDLE_PLACEHOLDER = "/*__FACECLAW_SIM_BUNDLE__*/";
const EXAMPLES_PLACEHOLDER = "/*__FACECLAW_SIM_EXAMPLES__*/";
const UI_FONTS_PLACEHOLDER = "/*__FACECLAW_SIM_UI_FONTS__*/";
const EXAMPLES_DIR = join(root, "sdk/examples");
/** The page's own typefaces (not the glasses'), embedded so the page needs no network. */
const UI_FONTS = [
  { family: "IBM Plex Sans", weight: "400 600", file: "sdk/simulator/fonts/IBMPlexSans-latin.woff2" },
  { family: "IBM Plex Mono", weight: "400", file: "sdk/simulator/fonts/IBMPlexMono-Regular-latin.woff2" },
];

/** The phone modules the page asks for by path; their imports come along. */
export const ENTRY_MODULES = [
  "app/apps/evenhub/sdk/host.ts",
  "app/apps/evenhub/sdk/canvas.ts",
  "app/apps/evenhub/sdk/log-store.ts",
  "app/apps/evenhub/fonts.ts",
  "app/graphics/image.ts",
  "app/apps/evenhub/fake-location.ts",
  "app/apps/evenhub/permissions.ts",
  "app/apps/evenhub/captions.ts",
  "app/ui/sound-effects.ts",
];
/** Modules replaced by SIM_PLATFORM in sdk/simulator/platform.js: packages by name, files by repo path. */
export const PLATFORM_MODULES = [
  "@nativescript/core",
  "app/native/font-renderer.ts",
  "app/graphics/installed-fonts.ts",
  "app/graphics/evenhub-font.ts",
];

/** The SDK page script, as the phone injects it. */
export function shimSource() {
  const source = readFileSync(SHIM_SOURCE, "utf8");
  const match = /export const FACECLAW_SDK_SCRIPT = `([\s\S]*?)`;\n/.exec(source);
  if (!match) throw new Error("FACECLAW_SDK_SCRIPT not found in shim.ts");
  // The template literal's only escapes are doubled backslashes.
  return match[1].replace(/\\\\/g, "\\");
}

/**
 * Compile the entry modules and everything they import into one script that
 * defines SIM_REQUIRE(repoPath). Each module keeps its own scope; an import
 * of a platform module gets SIM_PLATFORM's stand-in.
 */
export function bundlePhoneModules() {
  const ts = require("typescript");
  const modules = new Map();
  const queue = [...ENTRY_MODULES];
  while (queue.length) {
    const id = queue.shift();
    if (modules.has(id)) continue;
    const file = join(root, id);
    const code = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const imports = {};
    for (const match of code.matchAll(/\brequire\("([^"]+)"\)/g)) {
      const name = match[1];
      if (!name.startsWith(".")) {
        if (!PLATFORM_MODULES.includes(name)) throw new Error(`${id} imports the package ${name}, which the simulator has no stand-in for`);
        imports[name] = name;
        continue;
      }
      const target = relative(root, resolve(dirname(file), `${name}.ts`)).split("\\").join("/");
      if (!PLATFORM_MODULES.includes(target) && !existsSync(join(root, target))) throw new Error(`${id} imports ${name}, which is not a .ts file`);
      imports[name] = target;
      if (!PLATFORM_MODULES.includes(target)) queue.push(target);
    }
    modules.set(id, { code, imports });
  }
  const ids = [...modules.keys()].sort();
  const parts = ids.map((id) => {
    const { code, imports } = modules.get(id);
    return `${JSON.stringify(id)}: { imports: ${JSON.stringify(imports)}, run: function (exports, require, global) {\n${code}\n} }`;
  });
  return `var SIM_REQUIRE = (function () {
  var modules = {\n${parts.join(",\n")}\n  };
  var loaded = {};
  // What phone code reads from the platform's global object.
  var platformGlobal = { isAndroid: false, isIOS: true };
  function load(id) {
    if (SIM_PLATFORM.hasOwnProperty(id)) return SIM_PLATFORM[id];
    if (loaded.hasOwnProperty(id)) return loaded[id];
    var module = modules[id];
    if (!module) throw new Error("simulator bundle has no module " + id);
    var exports = loaded[id] = {};
    module.run(exports, function (name) { return load(module.imports[name]); }, platformGlobal);
    return exports;
  }
  return load;
})();`;
}

export function buildSimulator() {
  const template = readFileSync(TEMPLATE, "utf8");
  for (const placeholder of [SHIM_PLACEHOLDER, BUNDLE_PLACEHOLDER, EXAMPLES_PLACEHOLDER, UI_FONTS_PLACEHOLDER]) {
    if (!template.includes(placeholder)) throw new Error(`${placeholder} missing from template.html`);
  }
  // Text that goes inside the page's <script> must not be able to end it.
  const inScript = (text) => text.replace(/<\/script/gi, "<\\/script");
  const bundle = [
    `var SIM_FONT_BASE64 = "${readFileSync(FONT).toString("base64")}";`,
    faceclawFontsScript(),
    readFileSync(TTF_METRICS, "utf8").replace(/^export /gm, ""),
    readFileSync(PLATFORM, "utf8"),
    bundlePhoneModules(),
    // Faceclaw's own shell and apps, for "Faceclaw itself"; nothing in it runs until that is opened.
    bundleFaceclaw().script,
  ].join("\n");
  // The example apps, so the page can load them when opened straight from a file.
  const examples = {};
  for (const name of readdirSync(EXAMPLES_DIR).filter((entry) => entry.endsWith(".html")).sort()) {
    examples[name] = readFileSync(join(EXAMPLES_DIR, name), "utf8");
  }
  const uiFonts = UI_FONTS.map((font) =>
    `@font-face { font-family: "${font.family}"; font-weight: ${font.weight}; font-style: normal; font-display: block; ` +
    `src: url(data:font/woff2;base64,${readFileSync(join(root, font.file)).toString("base64")}) format("woff2"); }`).join("\n");
  // The SDK script is embedded as a JSON string, since it is injected into the app's frame as text.
  return template
    .replace(UI_FONTS_PLACEHOLDER, () => uiFonts)
    .replace(EXAMPLES_PLACEHOLDER, () => JSON.stringify(examples).replace(/</g, "\\u003c"))
    .replace(SHIM_PLACEHOLDER, () => JSON.stringify(shimSource()).replace(/</g, "\\u003c"))
    .replace(BUNDLE_PLACEHOLDER, () => inScript(bundle));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const built = buildSimulator();
  if (process.argv.includes("--check")) {
    let current = "";
    try { current = readFileSync(OUTPUT, "utf8"); } catch { /* missing counts as stale */ }
    if (current !== built) {
      console.error("sdk/simulator/index.html is stale: run node scripts/build-sdk-simulator.mjs");
      process.exit(1);
    }
  } else {
    writeFileSync(OUTPUT, built);
    console.log(`wrote ${OUTPUT}`);
  }
}
