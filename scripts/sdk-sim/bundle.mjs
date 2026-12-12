// Compiles TypeScript modules of the phone app, and everything they import,
// into one browser script that defines a loader function. Used by the
// simulator builds. Each module keeps its own scope.
//
// A module is replaced when a stand-in exists for it: a file with the same
// name in `standInDir` for anything under `standInFor`, or an entry of the
// page's SIM_PLATFORM object (sdk/simulator/platform.js) by repo path or
// package name.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative, resolve } from "node:path";

const require = createRequire(import.meta.url);
/** Import prefix the app's tsconfig maps to app/. Keep in sync with tsconfig.json "paths". */
const APP_ALIAS = "~/";
const APP_DIR = "app";

/** The repo path a relative or aliased import names, or null for a package. */
function resolveImport(root, fromFile, name) {
  const base = name.startsWith(APP_ALIAS) ? join(root, APP_DIR, name.slice(APP_ALIAS.length))
    : name.startsWith(".") ? resolve(dirname(fromFile), name) : null;
  if (!base) return null;
  for (const candidate of [`${base}.ts`, join(base, "index.ts")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return relative(root, candidate).split("\\").join("/");
  }
  throw new Error(`${relative(root, fromFile)} imports ${name}, which is not a .ts file`);
}

/**
 * @param {{ root: string, entries: string[], loaderName: string, platformIds: string[],
 *   standInDir: string, standInFor: string, platformGlobal: object, packages: Record<string, string> }} options
 *   `packages` maps a package name to its CommonJS file in the repo, for packages that run in a browser as they are.
 *   `standInFiles` (optional) maps a single module, by repo path, to the file that stands in for it.
 *   `sharedModules` (optional) lists modules every worker shares with the page instead of getting its own
 *   copy: the stand-ins for what is one native object per process on the phone.
 *   `platformGlobalFor` (optional) gives named modules their own platform object in place of `platformGlobal`.
 * @returns {{ script: string, modules: string[], standIns: string[] }}
 */
/** A line only an ES module has. */
const ES_MODULE_EXPORT = /^export\s/m;

export function bundleModules(options) {
  const ts = require("typescript");
  const { root, entries, loaderName, platformIds, standInDir, standInFor, platformGlobal, packages, platformGlobalFor = {}, standInFiles = {}, sharedModules = [] } = options;
  const modules = new Map();
  const standIns = new Set();
  /** The file that provides a module: its stand-in if there is one. */
  const sourceOf = (id) => {
    if (standInFiles[id]) { standIns.add(id); return standInFiles[id]; }
    const standIn = join(standInDir, basename(id));
    if (id.startsWith(standInFor) && existsSync(join(root, standIn))) { standIns.add(id); return standIn; }
    return id;
  };
  const queue = [...entries];
  while (queue.length) {
    const id = queue.shift();
    if (modules.has(id)) continue;
    const file = join(root, sourceOf(id));
    const source = readFileSync(file, "utf8");
    // TypeScript, and packages written as ES modules, become CommonJS; other packages run as they are.
    const code = file.endsWith(".ts") || ES_MODULE_EXPORT.test(source) ? ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText : source;
    const imports = {};
    // A worker the module starts (new Worker("./name.worker")) is compiled in too, and run in the page (see SimWorker below).
    const workers = {};
    for (const match of code.matchAll(/\bnew Worker\("([^"]+)"\)/g)) {
      workers[match[1]] = resolveImport(root, file, match[1]);
      queue.push(workers[match[1]]);
    }
    for (const match of code.matchAll(/\brequire\("([^"]+)"\)/g)) {
      const name = match[1];
      // A package's sub-paths ("@nativescript/core/http") get the package's own stand-in.
      const platformPackage = platformIds.find((id) => name.startsWith(`${id}/`));
      const target = packages[name] ?? platformPackage ?? resolveImport(root, file, name) ?? name;
      if (target === name && !platformIds.includes(name)) throw new Error(`${id} imports the package ${name}, which the simulator has no stand-in for`);
      imports[name] = target;
      if (!platformIds.includes(target)) queue.push(target);
    }
    modules.set(id, { code, imports, workers });
  }
  const ids = [...modules.keys()].sort();
  const parts = ids.map((id) => {
    const { code, imports, workers } = modules.get(id);
    return `${JSON.stringify(id)}: { imports: ${JSON.stringify(imports)}, workers: ${JSON.stringify(workers)}, run: function (exports, require, global, module, Worker) {\n${code}\n} }`;
  });
  const script = `var ${loaderName} = (function () {
  var modules = {\n${parts.join(",\n")}\n  };
  // What phone code reads from the platform's global object.
  var platformGlobal = ${JSON.stringify(platformGlobal)};
  var platformGlobalFor = ${JSON.stringify(platformGlobalFor)};
  var sharedModules = ${JSON.stringify(sharedModules)};
  // The modules this bundle takes from the page's platform stand-ins (SIM_PLATFORM); another bundle on the page may carry its own.
  var platformIds = ${JSON.stringify(platformIds)};
  // One set of module instances per isolate: the page, and each worker. A worker's shared modules come from the page's.
  function makeLoader(scopeGlobal, shared) {
    var loaded = {};
    function load(id) {
      if (platformIds.indexOf(id) >= 0) return SIM_PLATFORM[id];
      if (shared && sharedModules.indexOf(id) >= 0) return shared(id);
      if (loaded.hasOwnProperty(id)) return loaded[id].exports;
      var module = modules[id];
      if (!module) throw new Error("simulator bundle has no module " + id);
      var record = loaded[id] = { exports: {} };
      var ownGlobal = platformGlobalFor[id] ? Object.assign(Object.create(scopeGlobal), platformGlobalFor[id]) : scopeGlobal;
      module.run(record.exports, function (name) { return load(module.imports[name]); }, ownGlobal, record, workerClass(module));
      return record.exports;
    }
    return load;
  }
  // The Worker a module sees. The worker's code runs in this page, on the page's own thread, with its own
  // module instances and its own global object to hang onmessage and postMessage on, as an isolate has on the phone.
  function workerClass(module) {
    return function SimWorker(name) {
      var main = this;
      var alive = true;
      var scope = Object.assign({}, platformGlobal);
      function deliver(target, data) {
        setTimeout(function () {
          if (!alive || typeof target.onmessage !== "function") return;
          try { target.onmessage({ data: structuredClone(data) }); } catch (error) { fail(error); }
        }, 0);
      }
      function fail(error) {
        if (typeof main.onerror === "function") main.onerror({ message: String(error && error.message || error), error: error });
        else console.error(error);
      }
      main.onmessage = null;
      main.onerror = null;
      main.postMessage = function (data) { deliver(scope, data); };
      main.terminate = function () { alive = false; };
      scope.postMessage = function (data) { deliver(main, data); };
      scope.close = function () { alive = false; };
      setTimeout(function () {
        try { makeLoader(scope, rootLoad)(module.workers[name]); } catch (error) { fail(error); }
      }, 0);
    };
  }
  var rootLoad = makeLoader(platformGlobal, null);
  return rootLoad;
})();`;
  return { script, modules: ids, standIns: [...standIns].sort() };
}
