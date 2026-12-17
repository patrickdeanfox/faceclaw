import {
  getInstalledEvenHubApps,
  installedEvenHubAppId,
} from "../apps/evenhub/installed-apps";
import { closeRunningPackage } from "../apps/evenhub/manager";
import { SDK_GUIDE } from "../apps/evenhub/sdk/guide";
import { installSingleFileApp } from "../apps/evenhub/sdk/install";
import { parseSingleFileApp } from "../apps/evenhub/sdk/single-file";
import { type EvenHubPermission } from "../apps/evenhub/permissions";
import { SDK_PACKAGE_ID_PREFIX, singleFilePackageId } from "../apps/evenhub/sdk/package-id";
import { clearSdkLog, formatSdkLog, readSdkLog, sdkLogPackageIds } from "../apps/evenhub/sdk/log-store";
import { runningSdkApp, runningSdkPackageIds } from "../apps/evenhub/sdk/running";
import { SDK_INPUT, SDK_INSTALL_PROMPT_TIMEOUT_MS } from "../apps/evenhub/sdk/host";
import { toolRegistry, type ToolRegistry, type ToolResult } from "./tool-registry";

/**
 * sdk.* assistant tools: how an assistant makes a glasses app on request. It
 * reads the guide, writes a one-file app (apps/evenhub/sdk/single-file.ts),
 * and installs it, which also opens it. Installing the same title again
 * replaces the app, which is how it is edited.
 *
 * After installing, the assistant can check its own work: sdk.get_state and
 * sdk.screenshot show what the app is drawing, sdk.send_input makes a gesture,
 * and sdk.read_log returns what the app printed and any error it hit.
 *
 * An app that declares permissions is installed only after the user allows
 * them on the glasses, at the same prompt the Files app shows
 * (apps/evenhub/sdk/install-prompt.ts). An app without the network
 * permission is packed with a policy that keeps it offline.
 */

/** Installing unpacks and opens the app, which can outlast the default tool timeout. */
const INSTALL_TIMEOUT_MS = 20000;

export type SdkToolsOptions = {
  launchApp: (appId: string) => Promise<void> | void;
  /** Ask the user to allow an app's permissions; false when they cancel or do not answer. */
  confirmPermissions: (packageId: string, title: string, permissions: EvenHubPermission[]) => Promise<boolean>;
};

let registered = false;

export function registerSdkTools(options: SdkToolsOptions, registry: ToolRegistry = toolRegistry): void {
  if (registered) return;
  registered = true;

  registry.registerSystemTool(
    {
      name: "sdk.get_guide",
      description:
        "Get the rules and API for writing a glasses app as one HTML file. The user may call such an app a quip (a quick app): asked to make or change a quip, build an app, not a joke. Read this before writing or changing an app for sdk.install_app.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      proactive: true,
    },
    () => ok(SDK_GUIDE),
  );

  registry.registerSystemTool(
    {
      name: "sdk.install_app",
      description:
        "Install a glasses app from the full text of its one HTML file (written to the rules from sdk.get_guide) and open it. Use when the user asks for a new app or a change to one you made; installing a file with the same manifest title replaces that app. An app that declares permissions waits for the user to allow them on the glasses.",
      inputSchema: {
        type: "object",
        properties: { html: { type: "string", description: "The complete HTML file, manifest tag included." } },
        required: ["html"],
        additionalProperties: false,
      },
      proactive: true,
      timeoutMs: SDK_INSTALL_PROMPT_TIMEOUT_MS + INSTALL_TIMEOUT_MS,
    },
    async (args) => {
      const html = typeof args?.html === "string" ? args.html : "";
      if (!html.trim()) return err("install_app requires the app's HTML in `html`.");
      try {
        const app = parseSingleFileApp(html);
        if (app.card) {
          return err(
            "This app declares a home-board card, which makes the phone fetch an address on a timer. " +
              "Only the user can allow that: remove the card, or have the user install the file from the Files app.",
          );
        }
        if (app.permissions.length > 0 && !(await options.confirmPermissions(app.packageId, app.title, app.permissions))) {
          return err(
            `The user did not allow this app's permissions (${app.permissions.map((permission) => permission.name).join(", ")}), so it was not installed. ` +
              "Ask before trying again, or remove the permissions the app can do without.",
          );
        }
        const installed = installSingleFileApp(html);
        closeRunningPackage(installed.packageId);
        await options.launchApp(installedEvenHubAppId(installed.packageId));
        return ok(`Installed and opened "${installed.name}" (version ${installed.version}).`);
      } catch (error) {
        return err(error instanceof Error ? error.message : String(error));
      }
    },
  );

  registerInspectionTools(registry);

  registry.registerSystemTool(
    {
      name: "sdk.list_apps",
      description: "List the installed glasses apps that were made as one-file SDK apps, with their titles and versions.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      proactive: true,
    },
    () => {
      const apps = getInstalledEvenHubApps().filter((app) => app.packageId.startsWith(SDK_PACKAGE_ID_PREFIX));
      if (apps.length === 0) return ok("No SDK apps are installed.");
      return ok(apps.map((app) => `${app.name} (version ${app.version}, installed ${app.installedAt})`).join("\n"));
    },
  );
}

/** Input names sdk.send_input accepts. Values are the numbers an app's event callback receives. */
const INPUT_NAMES: Record<string, number> = {
  tap: SDK_INPUT.tap,
  previous: SDK_INPUT.previous,
  next: SDK_INPUT.next,
  double_tap: SDK_INPUT.doubleTap,
  long_press: SDK_INPUT.longPress,
  hold_end: SDK_INPUT.holdEnd,
};

/** The optional `title` argument every inspection tool takes. */
const TITLE_PROPERTY = {
  title: { type: "string", description: "The app's manifest title. May be left out when only one SDK app is running." },
} as const;

/**
 * The package ID a tool call means: from its title, or the one candidate when
 * no title is given. Returns an error string when it cannot tell.
 */
function resolvePackage(args: any, candidates: string[]): { packageId: string } | { problem: string } {
  const title = typeof args?.title === "string" ? args.title.trim() : "";
  if (title) {
    const packageId = singleFilePackageId(title);
    return packageId ? { packageId } : { problem: `"${title}" is not a valid app title.` };
  }
  if (candidates.length === 1) return { packageId: candidates[0]! };
  if (candidates.length === 0) return { problem: "No SDK app matches. Install or open one first, or pass its title." };
  return { problem: `More than one SDK app matches (${candidates.map((id) => id.slice(SDK_PACKAGE_ID_PREFIX.length)).join(", ")}). Pass a title.` };
}

function registerInspectionTools(registry: ToolRegistry): void {
  registry.registerSystemTool(
    {
      name: "sdk.read_log",
      description:
        "Read an SDK app's log: what it printed with console.log, errors it threw, drawing calls that were skipped and SDK calls that were refused. Use after installing an app, or when one misbehaves, to find out why.",
      inputSchema: { type: "object", properties: TITLE_PROPERTY, additionalProperties: false },
      proactive: true,
    },
    (args) => {
      const target = resolvePackage(args, sdkLogPackageIds());
      if ("problem" in target) return err(target.problem);
      const entries = readSdkLog(target.packageId);
      return ok(entries.length ? formatSdkLog(entries, Date.now()) : "The log is empty.");
    },
  );

  registry.registerSystemTool(
    {
      name: "sdk.clear_log",
      description: "Empty an SDK app's log, so the next sdk.read_log shows only what happens from now on.",
      inputSchema: { type: "object", properties: TITLE_PROPERTY, additionalProperties: false },
      proactive: true,
    },
    (args) => {
      const target = resolvePackage(args, sdkLogPackageIds());
      if ("problem" in target) return err(target.problem);
      clearSdkLog(target.packageId);
      return ok("Cleared.");
    },
  );

  registry.registerSystemTool(
    {
      name: "sdk.get_state",
      description:
        "Get a running SDK app's state: canvas size, how many frames it has drawn, and the error it is showing, if any. Zero frames after a few seconds means the app never drew.",
      inputSchema: { type: "object", properties: TITLE_PROPERTY, additionalProperties: false },
      proactive: true,
    },
    (args) => {
      const target = resolvePackage(args, runningSdkPackageIds());
      if ("problem" in target) return err(target.problem);
      const host = runningSdkApp(target.packageId);
      if (!host) return err("That app is not running.");
      const state = host.state();
      return ok(
        `canvas ${state.canvas.width} x ${state.canvas.height}; frames drawn: ${state.frames}; ` +
          (state.error === null ? "no error showing" : `showing error: ${state.error}`),
      );
    },
  );

  registry.registerSystemTool(
    {
      name: "sdk.screenshot",
      description:
        "See what a running SDK app is drawing on the glasses, as a picture made of text characters (space is off, @ is brightest). Use it to check layout and that text fits.",
      inputSchema: { type: "object", properties: TITLE_PROPERTY, additionalProperties: false },
      proactive: true,
    },
    (args) => {
      const target = resolvePackage(args, runningSdkPackageIds());
      if ("problem" in target) return err(target.problem);
      const host = runningSdkApp(target.packageId);
      if (!host) return err("That app is not running.");
      const picture = host.screenshotText();
      return picture === null ? err("The app has not drawn anything yet. Check sdk.read_log.") : ok(picture);
    },
  );

  registry.registerSystemTool(
    {
      name: "sdk.send_input",
      description:
        "Make a gesture in a running SDK app, as if the wearer had: tap, previous (scroll up), next (scroll down), double_tap, long_press or hold_end. The app sees the source \"assistant\". Follow with sdk.screenshot to see the result.",
      inputSchema: {
        type: "object",
        properties: {
          ...TITLE_PROPERTY,
          input: { type: "string", enum: Object.keys(INPUT_NAMES), description: "The gesture to make." },
        },
        required: ["input"],
        additionalProperties: false,
      },
      proactive: true,
    },
    (args) => {
      const number = INPUT_NAMES[String(args?.input ?? "")];
      if (number === undefined) return err(`input must be one of: ${Object.keys(INPUT_NAMES).join(", ")}.`);
      const target = resolvePackage(args, runningSdkPackageIds());
      if ("problem" in target) return err(target.problem);
      const host = runningSdkApp(target.packageId);
      if (!host) return err("That app is not running.");
      return host.injectInput(number) ? ok("Sent.") : err("The app has not started its canvas yet.");
    },
  );
}

function ok(content: string): ToolResult {
  return { ok: true, content };
}

function err(error: string): ToolResult {
  return { ok: false, error };
}
