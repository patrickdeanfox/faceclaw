/**
 * The simulator's host for Faceclaw's own shell, launcher and windows: what
 * app/g2/dashboard-controller.ts is on Android and ios-preview-controller.ts
 * on iPhone, with no glasses, no Bluetooth and no native compositor. Windows
 * and the shell paint with the phone's own code; this file only lays their
 * pictures over each other and passes gestures in.
 */
import { shell } from "../../../app/ui/shell/shell";
import { createLauncherWindow, LAUNCHER_SURFACE_ID } from "../../../app/apps/launcher/launcher-app";
import { flattenPlanes, type Plane } from "../../../app/graphics/plane";
import { GrayImage, G2_LENS_WIDTH, G2_LENS_HEIGHT } from "../../../app/graphics/image";
import { appViewportRect } from "../../../app/ui/shell/geometry";
import { makeInputEvent, type InputEvent, type InputEventPayload, type InputSource } from "../../../app/ui/gestures";
import { acceptInput } from "../../../app/ui/input-monitor";
import { GLANCE_SURFACE_ID, GlanceHost, type GlanceDisplay } from "../../../app/g2/glance-host";
import { registerFindTools } from "../../../app/assistant/find-tools";
import { registerGuideTools } from "../../../app/assistant/guide-tools";
import { startAssistantVoice } from "../../../app/ui/assistant-voice";
import { noopLayerActions, type LayerActions } from "../../../app/ui/layers";
import { startNotificationSounds } from "../../../app/ui/notification-sounds";
import { soundDesk } from "../../../app/ui/sound-desk";
import type { ShellWindow } from "../../../app/ui/shell/shell";
import { ALL_APPS } from "../../../app/apps/all-apps";
import { EvenHubSession, EVENHUB_BRIDGE_INJECT_SCRIPT, buildFaceclawExtensionsScript } from "../../../app/apps/evenhub/session";
import { createEvenHubWindow } from "../../../app/apps/evenhub/evenhub-window";
import { parseManifest } from "../../../app/apps/evenhub/ehpk";
import { parseSingleFileApp } from "../../../app/apps/evenhub/sdk/single-file";
import { FACECLAW_SDK_SCRIPT } from "../../../app/apps/evenhub/sdk/shim";
import type { EvenHubDeviceStatusSource } from "../../../app/apps/evenhub/device-status";

import { voiceControlBridge } from "../../../app/native/voice-control";

import { readActiveNotifications, ALL_NOTIFICATIONS } from "../../../app/native/notification-icons";
import { shouldPopUpNewNotification } from "../../../app/ui/dashboard-settings";
import { wakeGestureDestination } from "../../../app/ui/wake-gesture-settings";
import { createNotificationsAppWindow, NOTIFICATIONS_SURFACE_ID, NOTIFICATIONS_WINDOW_ID } from "../../../app/apps/notifications/notifications-app";
import { simWorld } from "./world";
import { WorkerAppHost } from "../../../app/ui/shell/worker-window";
import { runningSdkApp } from "../../../app/apps/evenhub/sdk/running";
import { readSdkLog, type SdkLogEntry } from "../../../app/apps/evenhub/sdk/log-store";

export { simWorld, simVoice, simPhoneDataChanged } from "./world";
import type { AppContext, AppDefinition } from "../../../app/apps/app-definition";
import type { InProcessAppOptions, InProcessWindow } from "../../../app/ui/shell/in-process-window";

/** Frames reach the page at most this often. */
const FRAME_INTERVAL_MS = 33;

/** What a one-file app's page reports as the host's version (webview.ts sends "Faceclaw/" and the app's). */
const SIM_HOST_VERSION = "Faceclaw/simulator";
/** The one-file app's window and launcher ids in the simulator. Only one runs at a time. */
const ONE_FILE_WINDOW_ID = "evenhub:app:simulator";
const ONE_FILE_ENTRYPOINT = "index.html";
/** Marks messages between the simulator page and the app's frame. Keep in sync with SIM_TRANSPORT_SCRIPT. */
export const SIM_MESSAGE_KEY = "faceclawSim";

/**
 * The page side of the bridge, in place of the phone web view's message
 * port (webview.ts ANDROID_EVENHUB_TRANSPORT_SCRIPT): calls go to the
 * simulator page as messages, and script the host wants run arrives the
 * same way.
 */
const SIM_TRANSPORT_SCRIPT = `
(function () {
  if (window.__faceclawEvenHub) return;
  // The bridge script that follows replaces the page's timers with queues that only run when the host calls
  // window.__fcTick() (session.ts). On the phone the native host does that; here the page's real timers do,
  // kept from before they are replaced. __fcTick answers how long until it next has work, or -1 for none.
  var realSetTimeout = window.setTimeout.bind(window);
  var realClearTimeout = window.clearTimeout.bind(window);
  var pumpTimer = null;
  function pump() {
    pumpTimer = null;
    if (!window.__fcTick) return;
    var next = window.__fcTick();
    if (next >= 0) pumpTimer = realSetTimeout(pump, next);
  }
  window.__faceclawEvenHub = {
    postMessage: function (name, args, id) { parent.postMessage({ faceclawSim: "call", name: String(name), args: String(args), id: id }, "*"); },
    wakeTimers: function () {
      if (pumpTimer !== null) realClearTimeout(pumpTimer);
      pumpTimer = realSetTimeout(pump, 0);
    }
  };
  window.addEventListener("message", function (event) {
    var message = event.data;
    if (!message || message.faceclawSim !== "eval") return;
    try { (0, eval)(message.js); } catch (error) { console.error(error); }
  });
})();
`;

/** Everything a one-file app's page gets before its own scripts, as the phone's web view injects it. */
export function appPageScript(): string {
  return SIM_TRANSPORT_SCRIPT + EVENHUB_BRIDGE_INJECT_SCRIPT + buildFaceclawExtensionsScript(SIM_HOST_VERSION) + FACECLAW_SDK_SCRIPT;
}

/** The frame the simulator page runs a one-file app in. */
export type SimAppPage = {
  /** Run script in the app's page. */
  evaluateJs: (js: string) => void;
  /** The app closed: empty the frame. */
  destroy: () => void;
  /** The app asked for its page to be put in front of the wearer. */
  showOnPhone: () => void;
};

/** The simulator page's handle on a running one-file app. */
export type SimAppLink = {
  /** A call from the app's page (the three arguments of window.__faceclawEvenHub.postMessage). */
  call: (name: string, argsJson: string, id: number) => void;
  /** The app's page finished loading. */
  loaded: () => void;
  close: () => void;
  title: string;
  /** Whether the app's session is still open. */
  running: () => boolean;
  /** Frames drawn and the error on screen, from the SDK host; null until the app has made its first SDK call. */
  state: () => { frames: number; error: string | null } | null;
  /** The app's own log, as the phone keeps it. */
  log: () => readonly SdkLogEntry[];
  /** A text picture of the app's canvas; null before anything was painted. */
  screenshotText: () => string | null;
};

type Surface = { image: GrayImage | null; visible: boolean; rect: { x: number; y: number; width: number; height: number } };

export type SimControllerOptions = {
  /** The built-in apps to offer in the launcher. */
  apps: readonly AppDefinition[];
  /** The composited display: one gray byte per pixel, row by row. */
  onFrame: (pixels: Uint8Array, width: number, height: number) => void;
  onError: (message: string) => void;
  /** A line for the simulator's event list. */
  note: (text: string) => void;
  /** The glasses' state as the page's Glasses tab has it, for one-file apps. */
  deviceStatus: EvenHubDeviceStatusSource;
};

export class SimController {
  private readonly surfaces = new Map<string, Surface>();
  private readonly inProcessApps = new Map<string, InProcessWindow>();
  /** One host per app that runs in a worker; its windows share the worker. */
  private readonly workerHosts = new Map<string, WorkerAppHost>();
  private shellPlanes: Plane[] = [];
  private frameTimer: ReturnType<typeof setTimeout> | null = null;
  private oneFileSession: EvenHubSession | null = null;
  private inputQueue: Promise<void> = Promise.resolve();
  /** Windows that want continuous speech-to-text (Transcribe, a one-file app's captions); it runs while any does. */
  private readonly continuousClients = new Set<string>();
  private launcherWindowId = "";
  /** The Glanceboard draws on a surface of its own, which shows only while the shell sleeps (composite). */
  private readonly glanceDisplay: GlanceDisplay = {
    configureSurface: async (id, { x, y, width, height }) => { this.surfaces.set(id, { image: null, visible: false, rect: { x, y, width, height } }); },
    setSurfaceVisible: async (id, visible) => this.setSurfaceVisible(id, visible),
    setSurfaceDepth: async () => {},
    setScreenBlanked: async () => {},
    submitSurfaceFrame: async (id, buffer, { width, height }) => this.setSurfacePixels(id, new Uint8Array(buffer), width, height),
  };
  private readonly glance = new GlanceHost({
    getDisplay: () => this.glanceDisplay,
    getProvider: () => this.options.apps.find((app) => app.glanceboard)?.glanceboard ?? null,
    showsOnWakeGesture: (gesture) => wakeGestureDestination(gesture) === "glanceboard",
    canShow: () => true,
    ensureSessionActive: async () => true,
    onHiddenWhileAsleep: () => this.scheduleFrame(),
    onVisibilityChanged: () => this.scheduleFrame(),
    appendLog: (message) => this.options.note(message),
  });
  private readonly actions: LayerActions = {
    ...noopLayerActions,
    playBuzzerSequence: (payload) => this.options.note(`buzzer: ${payload.length} bytes of tones`),
    requestRender: () => this.requestShellRender(),
    // The shell's voice dialog. The words come from the page's Captions tab, through the speech stand-in.
    startVoiceCapture: () => voiceControlBridge.startPushToTalk({} as Parameters<typeof voiceControlBridge.startPushToTalk>[0]),
    stopVoiceCapture: () => voiceControlBridge.stopPushToTalk(),
    startContinuousVoiceCapture: (client) => {
      this.continuousClients.add(client);
      // The phone passes the glasses link and the engine's settings; the simulator's speech stand-in reads neither.
      voiceControlBridge.startContinuousCapture({} as Parameters<typeof voiceControlBridge.startContinuousCapture>[0]);
    },
    stopContinuousVoiceCapture: (client) => {
      if (this.continuousClients.delete(client) && this.continuousClients.size === 0) voiceControlBridge.stopContinuousCapture();
    },
  };

  constructor(private readonly options: SimControllerOptions) {
    simWorld.submitSurfaceFrame = (surfaceId, pixels, width, height) => this.setSurfacePixels(surfaceId, pixels, width, height);
    shell.configure({
      actions: this.actions,
      voiceInputEnabled: true,
      getScreenTimeoutMs: () => null,
      requestShellRender: () => this.requestShellRender(),
      onWindowsChanged: () => this.requestShellRender(),
      onSwitcherBarHeightChanged: () => {
        this.relayout();
        shell.foregroundWindow()?.requestRender();
        this.requestShellRender();
      },
      onScreenStateChanged: (on) => {
        // Any wake of the regular UI replaces a showing Glanceboard.
        if (on) this.glance.dismiss();
        this.requestShellRender();
      },
      openNotificationsWindow: () =>
        this.openInProcessApp(NOTIFICATIONS_WINDOW_ID, NOTIFICATIONS_SURFACE_ID,
          (windowOptions) => createNotificationsAppWindow(windowOptions, () => { void this.launchApp("settings"); }), false),
    });
    // Read at each sound: the page may put its own player in place of the action.
    soundDesk.setOutput((payload) => this.actions.playBuzzerSequence(payload));
    startAssistantVoice(shell);
    startNotificationSounds(shell);
    registerGuideTools();
    registerFindTools();
    // A notification just posted on the Phone data tab pops up over whatever is showing, as on the phones.
    simWorld.popUpNotification = (key) => {
      const notification = readActiveNotifications(ALL_NOTIFICATIONS).find((candidate) => candidate.key === key);
      if (!notification || !shouldPopUpNewNotification(notification.packageName)) return;
      const woke = !shell.isScreenOn() && shell.wake("sidebar");
      shell.openNotificationModal(key, woke);
      this.requestShellRender();
    };
    const launcher = createLauncherWindow({
      actions: this.actions,
      apps: () => options.apps
        .filter((app) => app.showInLauncher !== false && app.isSupported?.() !== false)
        .map((app) => ({ appId: app.appId, label: app.title, icon: app.icon, renderIcon: app.renderIcon })),
      launchApp: (id) => this.launchApp(id),
      uninstallApp: () => {},
      submitFrame: (planes) => this.submit(LAUNCHER_SURFACE_ID, planes),
      setSurfaceVisible: (visible) => this.setSurfaceVisible(LAUNCHER_SURFACE_ID, visible),
    });
    this.launcherWindowId = launcher.windowId;
    this.configureWindow(launcher);
    shell.registerWindow(launcher);
    shell.wake("window");
    shell.focusWindow(launcher.windowId);
    this.relayout();
    launcher.requestRender();
    this.requestShellRender();
  }

  /** A gesture by its input-event type ("click", "scroll-up", ...) and the device it came from. */
  gesture(type: string, source: InputSource = "ring"): void {
    this.inputQueue = this.inputQueue.then(async () => {
      const event = makeInputEvent({ type, source } as InputEventPayload);
      if (!acceptInput(event)) return;
      await this.receiveInput(event);
      this.options.note(`${type}: ${shell.describeInputTarget()}`);
    }).catch((error) => this.fail(error));
  }

  /**
   * An accepted input for whatever shows. As on the phones, the Glanceboard
   * sees the ones made while the display sleeps first; `headTilt` says that a
   * display-wake came from looking up.
   */
  async receiveInput(event: InputEvent, headTilt = false): Promise<void> {
    if (!shell.isScreenOn()) {
      const doubleTapWake = event.type === "display-wake" && event.doubleTap;
      const glanceEvent = this.glance.eventForGesture(headTilt ? "head-tilt" : doubleTapWake ? "double-click" : event.type);
      if (glanceEvent?.type === "dismiss") this.glance.dismiss();
      else if (glanceEvent) {
        await this.glance.handleEvent(glanceEvent, 0);
        return;
      }
    }
    await shell.receiveInput(event);
    this.requestShellRender();
  }

  /** The head came back down: ends a Glanceboard that looking up had shown. */
  async headDown(): Promise<void> {
    const glanceEvent = this.glance.eventForGesture("head-down");
    if (glanceEvent) await this.glance.handleEvent(glanceEvent, 0);
  }

  glanceboardShowing(): boolean {
    return this.glance.isVisible();
  }

  /** Whether the window in front takes typed text. */
  acceptsText(): boolean {
    return !!shell.foregroundWindow()?.receiveTextInput;
  }

  /** Text typed on the phone or a watch for the window in front, as the phones' remote input delivers it. */
  typeText(text: string, submit: boolean): void {
    if (!shell.isScreenOn()) shell.wake("window");
    shell.sendTextToForegroundWindow(text, { submit });
    this.requestShellRender();
  }

  /** Turn the display off as the idle timeout does, or on as a wake gesture does. */
  setScreenOn(on: boolean): void {
    if (on) shell.wake(shell.userWakeFocus());
    else shell.sleep();
    this.requestShellRender();
  }

  screenOn(): boolean {
    return shell.isScreenOn();
  }

  /** Put the one-file app's window in front, or the launcher instead, as the wearer switching apps does. */
  setOneFileAppInFront(front: boolean): void {
    shell.focusWindow(front ? ONE_FILE_WINDOW_ID : this.launcherWindowId);
    this.relayout();
    shell.foregroundWindow()?.requestRender();
    this.requestShellRender();
  }

  /** Whether the one-file app's window is the one in front. */
  oneFileAppInFront(): boolean {
    return shell.foregroundWindow()?.windowId === ONE_FILE_WINDOW_ID;
  }

  /** The windows open now, front first as the shell lists them. */
  windows(): { id: string; title: string; foreground: boolean }[] {
    const front = shell.foregroundWindow()?.windowId;
    return shell.getWindows().map((window) => ({ id: window.windowId, title: window.title, foreground: window.windowId === front }));
  }

  /** Each window's picture as the simulator holds it, for the page's state view. */
  surfaceStates(): { id: string; visible: boolean; painted: boolean; rect: Surface["rect"] }[] {
    return [...this.surfaces].map(([id, surface]) => ({ id, visible: surface.visible, painted: surface.image !== null, rect: surface.rect }));
  }

  private fail(error: unknown): void {
    this.options.onError(error instanceof Error ? error.stack ?? error.message : String(error));
  }

  // ---- windows ----

  private configureWindow(window: ShellWindow): void {
    const rect = appViewportRect(window.heightMode, window.appId);
    // As on the phones: a window's picture shows while it is the one in front.
    const visible = shell.foregroundWindow()?.windowId === window.windowId;
    const surface = this.surfaces.get(window.surfaceId);
    if (surface) { surface.rect = rect; surface.visible = visible; }
    else this.surfaces.set(window.surfaceId, { image: null, visible, rect });
  }

  private relayout(): void {
    for (const window of shell.getWindows()) this.configureWindow(window);
    this.scheduleFrame();
  }

  private setSurfaceVisible(id: string, visible: boolean): void {
    const surface = this.surfaces.get(id);
    if (surface) surface.visible = visible;
    this.scheduleFrame();
  }

  private setSurfacePixels(id: string, pixels: Uint8Array, width: number, height: number): void {
    const surface = this.surfaces.get(id);
    if (!surface) return;
    const image = new GrayImage(width, height, 0);
    image.pixels.set(pixels);
    surface.image = image;
    this.scheduleFrame();
  }

  private async submit(id: string, planes: Plane[]): Promise<void> {
    const surface = this.surfaces.get(id);
    if (!surface) return;
    surface.image = flattenPlanes(planes);
    this.scheduleFrame();
  }

  /**
   * Run a one-file app in a real Faceclaw window, with the phone's own
   * session code between its page and the glasses. A second app replaces
   * the first, as installing a file with the same title does on the phone.
   */
  async openOneFileApp(html: string, page: SimAppPage): Promise<SimAppLink> {
    this.oneFileSession?.close();
    const app = parseSingleFileApp(html);
    const manifest = parseManifest(JSON.stringify({
      package_id: app.packageId, name: app.title, version: app.version, entrypoint: ONE_FILE_ENTRYPOINT, permissions: app.rawPermissions,
    }));
    const session = new EvenHubSession(manifest, "", (message) => this.options.note(message), "",
      (payload) => this.options.note(`buzzer: ${payload.length} bytes of tones`), this.options.deviceStatus);
    this.oneFileSession = session;
    session.attachWebView({ evaluateJs: page.evaluateJs, destroy: page.destroy });
    await this.launchInProcessApp(ONE_FILE_WINDOW_ID, `window:${ONE_FILE_WINDOW_ID}`, (options) =>
      createEvenHubWindow(ONE_FILE_WINDOW_ID, ONE_FILE_WINDOW_ID, session, options, page.showOnPhone, () => this.requestShellRender(), () => false));
    this.options.note(`opened ${app.title} in a Faceclaw window`);
    return {
      call: (name, argsJson, id) => { if (!session.isClosed()) session.handleBridgeCall(name, argsJson, id); },
      loaded: () => session.webViewLoaded(),
      close: () => session.close(),
      title: app.title,
      running: () => !session.isClosed(),
      state: () => {
        const state = runningSdkApp(app.packageId)?.state();
        return state ? { frames: state.frames, error: state.error } : null;
      },
      log: () => readSdkLog(app.packageId),
      screenshotText: () => runningSdkApp(app.packageId)?.screenshotText() ?? null,
    };
  }

  /** Open a built-in app by its id, as choosing it in the launcher does. */
  launch(id: string): Promise<void> {
    return this.launchApp(id);
  }

  private async launchApp(id: string): Promise<void> {
    const app = this.options.apps.find((candidate) => candidate.appId === id);
    if (!app) { this.options.note(`no app "${id}" in the simulator`); return; }
    try {
      await app.launch(this.appContext(app));
      this.options.note(`launched ${id}`);
    } catch (error) { this.fail(error); }
  }

  private appContext(app: AppDefinition): AppContext {
    return {
      appId: app.appId, apps: this.options.apps, actions: this.actions,
      launchApp: (id) => this.launchApp(id), uninstallApp: async () => {},
      launchInProcessApp: (id, surface, create) => this.launchInProcessApp(id, surface, create),
      openInProcessAppInBackground: (id, surface, create) => this.openInProcessApp(id, surface, create, false),
      ensureWorkerHost: (create) => this.ensureWorkerHost(app.appId, create),
      submitWindowFrame: (id, planes) => this.submit(id, planes),
      setWindowSurfaceVisible: (id, visible) => this.setSurfaceVisible(id, visible),
      requestShellRender: () => this.requestShellRender(), appendLog: (message) => this.options.note(message),
      setTextEditorHost: () => {},
    };
  }

  /**
   * The host for an app that runs in a worker. The worker's code runs in this
   * page (scripts/sdk-sim/bundle.mjs SimWorker), and its frames arrive
   * through world.ts from the display stand-in.
   */
  private ensureWorkerHost(appId: string, create: () => Worker): WorkerAppHost {
    const existing = this.workerHosts.get(appId);
    if (existing) return existing;
    const host = new WorkerAppHost({
      appId, worker: create(),
      onStopping: () => { if (this.workerHosts.get(appId) === host) this.workerHosts.delete(appId); },
      playBuzzerSequence: (payload) => this.options.note(`buzzer: ${payload.length} bytes of tones`),
      openUrl: (url) => this.options.note(`asked to open ${url} on the phone`),
      configureSurface: async (id, visible, heightMode) => {
        const rect = appViewportRect(heightMode, appId);
        const surface = this.surfaces.get(id);
        const shown = typeof visible === "function" ? visible() : visible;
        if (surface) { surface.rect = rect; surface.visible = shown; }
        else this.surfaces.set(id, { image: null, visible: shown, rect });
        this.scheduleFrame();
      },
      setSurfaceVisible: (id, visible) => this.setSurfaceVisible(id, visible),
      removeSurface: (id) => { this.surfaces.delete(id); this.scheduleFrame(); },
      requestShellRender: () => this.requestShellRender(),
      openSettings: () => { void this.launchApp("settings"); },
      startTextSettingEdit: () => {},
      endTextSettingEdit: () => {},
    });
    this.workerHosts.set(appId, host);
    return host;
  }

  private async launchInProcessApp(windowId: string, surfaceId: string, create: (options: InProcessAppOptions) => InProcessWindow): Promise<void> {
    const { window } = this.openInProcessApp(windowId, surfaceId, create, true);
    window.requestRender();
    this.requestShellRender();
  }

  private openInProcessApp(windowId: string, surfaceId: string, create: (options: InProcessAppOptions) => InProcessWindow,
    focus: boolean): { window: InProcessWindow; opened: boolean } {
    const existing = this.inProcessApps.get(windowId);
    if (existing) {
      if (focus) shell.focusWindow(windowId);
      return { window: existing, opened: false };
    }
    const app = create({
      actions: this.actions,
      submitFrame: (planes) => this.submit(surfaceId, planes),
      setSurfaceVisible: (visible) => this.setSurfaceVisible(surfaceId, visible),
      removeSurface: () => { this.surfaces.delete(surfaceId); this.scheduleFrame(); },
      reconfigureSurface: () => {
        const window = shell.getWindows().find((candidate) => candidate.windowId === windowId);
        if (window) this.configureWindow(window);
        this.requestShellRender();
      },
      onClosed: () => { this.inProcessApps.delete(windowId); },
    });
    this.inProcessApps.set(windowId, app);
    this.configureWindow(app.window);
    shell.registerWindow(app.window);
    if (focus) shell.focusWindow(windowId);
    this.relayout();
    return { window: app, opened: true };
  }

  // ---- the picture ----

  private requestShellRender(): void {
    try {
      this.shellPlanes = shell.paintSurface();
    } catch (error) { this.fail(error); }
    this.scheduleFrame();
  }

  private scheduleFrame(): void {
    if (this.frameTimer !== null) return;
    this.frameTimer = setTimeout(() => {
      this.frameTimer = null;
      try {
        const frame = this.composite();
        this.options.onFrame(frame.pixels, frame.width, frame.height);
      } catch (error) { this.fail(error); }
    }, FRAME_INTERVAL_MS);
  }

  /**
   * Windows first, each in its place, then the shell's chrome over them (0 in the chrome is see-through).
   * While the shell sleeps, the Glanceboard or nothing.
   */
  private composite(): GrayImage {
    const screen = new GrayImage(G2_LENS_WIDTH, G2_LENS_HEIGHT, 0);
    const board = this.surfaces.get(GLANCE_SURFACE_ID);
    if (!shell.isScreenOn()) {
      if (board?.visible && board.image) screen.bitBlt(board.image, board.rect.x, board.rect.y);
      return screen;
    }
    for (const surface of this.surfaces.values()) {
      if (surface !== board && surface.visible && surface.image) screen.bitBlt(surface.image, surface.rect.x, surface.rect.y);
    }
    screen.bitBlt(flattenPlanes(this.shellPlanes, { width: G2_LENS_WIDTH, height: G2_LENS_HEIGHT }), 0, 0, { transparentZero: true });
    return screen;
  }
}

/** The built-in apps the simulator offers. */
export function simApps(): readonly AppDefinition[] {
  return ALL_APPS;
}
