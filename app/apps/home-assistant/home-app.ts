import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import { type GrayImage } from "../../graphics/image";
import { truncateText } from "../../graphics/textwrap";
import { type InputEvent } from "../../ui/gestures";
import { haloFont, HALO_BRIGHT, HALO_DIM, HALO_SEPARATOR } from "../../ui/halo/halo";
import { type Layer, type LayerContext, type PaintBelow } from "../../ui/layers";
import {
  drawRightValueMenuItem,
  drawSubmenuIndicator,
  drawToggleMenuItem,
  MenuLayer,
  menuRowTextValue,
  type MenuItem,
  type MenuItemRenderArgs,
} from "../../ui/menu";
import { LIST_ROW_TEXT_INSET } from "../../ui/metrics";
import { onAnySettingChanged } from "../../ui/dashboard-settings";
import { openHomeSettings } from "./ha-settings";
import {
  createInProcessWindow,
  YieldAtRootLayer,
  type InProcessAppOptions,
  type InProcessWindow,
} from "../../ui/shell/in-process-window";
import { shell } from "../../ui/shell/shell";
import { openClimateModes, runAction, tapDevice } from "./ha-actions";
import { HomeAdjustLayer } from "./ha-adjust";
import { HomeAnswerLayer } from "./ha-answer";
import { homeAssistant } from "./ha-client";
import { plainLook, roomIcon, type HomeIconName, type IconLook } from "./ha-icons";
import { drawIcon, drawSummary, movingLook, shake, type SummaryPart } from "./ha-look";
import {
  climateModes,
  concerns,
  concernText,
  countOn,
  degrees,
  errorText,
  groupDevices,
  isOn,
  levelOf,
  levelText,
  lightsOn,
  nameInRoom,
  rowKind,
  stateLabel,
  tapAction,
  warmth,
  type HaDevice,
  type HaError,
  type HaGroups,
} from "./ha-model";
import { doneKey, HomeMotion } from "./ha-motion";

export const HOME_WINDOW_ID = "home-assistant";
export const HOME_SURFACE_ID = "window:home-assistant";

const ROOT_TITLE = "Home";
const CONCERNS_TITLE = "Needs a look";
const SCENES_TITLE = "Scenes";
const OTHER_TITLE = "Other";
/** Pages that are no room: their line says only what they are. */
const PLAIN_TITLES: Record<string, HomeIconName> = { [CONCERNS_TITLE]: "triangle-alert", [SCENES_TITLE]: "sparkles" };

/** Icons of a row and of the line over the rows, and the gap after a row's. */
const ROW_ICON_PX = 18;
const ROW_ICON_GAP_PX = 10;
const SUMMARY_ICON_PX = 16;
/** Room a row keeps free for its switch, its submenu triangle, and a gap before its value. */
const TOGGLE_RESERVE_PX = 48;
const ARROW_RESERVE_PX = 20;
const VALUE_GAP_PX = 12;
const MIN_LABEL_WIDTH_PX = 80;
/** The most of a row its value takes: a song's title can be long. */
const VALUE_SHARE = 0.5;
/** How long a scene's row says that it ran. */
const DONE_MS = 1_500;

type Rows = { items: MenuItem[]; keys: string[] };
type Pick = (groups: HaGroups, devices: readonly HaDevice[]) => HaDevice[];

/**
 * One page of the Home app: the rooms (when `pick` is null) or one group's
 * devices. It rebuilds its rows whenever the shared snapshot changes, keeping
 * the highlight on the same row.
 */
class HomeListLayer implements Layer {
  private menu: MenuLayer | null = null;
  private keys: string[] = [];
  private builtVersion = -1;

  constructor(
    readonly heading: string,
    private readonly pick: Pick | null,
    private readonly motion: HomeMotion,
  ) {
    motion.arrive();
  }

  /** What this page is about: one room's devices, or all of them. */
  devices(): HaDevice[] {
    const { devices } = homeAssistant.snapshot();
    return this.pick ? this.pick(groupDevices(devices), devices) : devices;
  }

  /** The device the highlight is on, if it is on one. */
  selectedDevice(): HaDevice | null {
    const index = this.menu?.selectedIndex ?? null;
    return this.pick && index !== null ? this.devices().find((device) => device.id === this.keys[index]) ?? null : null;
  }

  private current(): MenuLayer {
    const { version } = homeAssistant.snapshot();
    if (!this.menu || version !== this.builtVersion) {
      const { items, keys } = this.pick ? this.deviceRows() : this.roomRows();
      const selectedKey = this.menu?.selectedIndex != null ? this.keys[this.menu.selectedIndex] : undefined;
      const index = keys.indexOf(selectedKey!);
      this.keys = keys;
      this.builtVersion = version;
      if (!this.menu) this.menu = new MenuLayer(this.heading, items, { page: true, drawTitle: (image, x, y, width) => this.drawTitle(image, x, y, width) });
      else this.menu.setItems(items, index >= 0 ? index : undefined);
    }
    return this.menu;
  }

  private roomRows(): Rows {
    const snapshot = homeAssistant.snapshot();
    if (!snapshot.loaded) return statusRows("Loading...");
    if (snapshot.error === "not-configured") {
      return rows([{ label: "Set up Home Assistant", onSelect: (ctx) => openHomeSettings(ctx) }], ["setup"]);
    }
    const groups = groupDevices(snapshot.devices);
    const result: Rows = { items: [], keys: [] };
    const add = (title: string, look: IconLook, value: string, pick: Pick) => {
      result.items.push(this.groupRow(title, look, value, pick));
      result.keys.push(`group:${title}`);
    };
    const found = concerns(snapshot.devices);
    if (found.length > 0) {
      add(CONCERNS_TITLE, plainLook(found[0]!.kind === "alert" ? "siren" : "door-open"),
        found.length === 1 ? concernText(found[0]!) : `${found.length}`, (_, devices) => concerns(devices).map((concern) => concern.device));
    }
    for (const room of groups.rooms) {
      const on = countOn(room.devices);
      add(room.name, plainLook(roomIcon(room.name), on > 0), roomValue(room.devices),
        (all) => all.rooms.find((candidate) => candidate.name === room.name)?.devices ?? []);
    }
    if (groups.scenes.length > 0) add(SCENES_TITLE, plainLook("sparkles", false), "", (all) => all.scenes);
    if (groups.other.length > 0) add(OTHER_TITLE, plainLook("house", countOn(groups.other) > 0), roomValue(groups.other), (all) => all.other);
    if (result.items.length === 0 && !snapshot.error) return statusRows("No devices");
    return withErrorRow(result, snapshot.error);
  }

  private deviceRows(): Rows {
    const { error } = homeAssistant.snapshot();
    const devices = this.devices();
    const key = homeAssistant.configKey();
    if (devices.length === 0 && !error) return statusRows("No devices");
    return withErrorRow({ items: devices.map((device) => this.deviceRow(device, key)), keys: devices.map((device) => device.id) }, error);
  }

  /** The line over the rows: what is on, how warm it is, and at the top what stands open. */
  private drawTitle(image: GrayImage, x: number, y: number, width: number): void {
    const font = haloFont("caption");
    const devices = this.devices();
    const on = countOn(devices), warm = warmth(devices);
    const parts: SummaryPart[] = [{ look: plainLook("lightbulb", on > 0), text: on > 0 ? `${on} on` : "Nothing on", value: HALO_DIM }];
    if (warm !== null) parts.push({ look: plainLook("thermometer"), text: degrees(warm), value: HALO_DIM });
    const icon = !homeAssistant.snapshot().loaded || devices.length === 0 ? "house" : PLAIN_TITLES[this.heading];
    if (icon) parts.splice(0, parts.length, { look: plainLook(icon, false), text: this.heading, value: HALO_DIM });
    else if (this.pick) parts.unshift({ look: plainLook(roomIcon(this.heading)), text: this.heading, value: HALO_BRIGHT });
    drawSummary(image, font, parts, x, y + getDefaultSmallFont().lineHeight - font.lineHeight, width, SUMMARY_ICON_PX);
  }

  /** A row that opens a room's (or the scenes') page, with what is on there and how warm it is. */
  private groupRow(title: string, look: IconLook, value: string, pick: Pick): MenuItem {
    return {
      label: title,
      onSelect: (ctx) => ctx.stack.push(new HomeListLayer(title, pick, this.motion)),
      render: (args) => {
        const { image, x, y, width, height, selected, text } = args;
        const font = getDefaultSmallFont();
        const valueRight = x + width - ARROW_RESERVE_PX;
        const shown = value ? truncateText(font, value, (valueRight - x) * VALUE_SHARE) : "";
        const valueWidth = shown ? font.measureText(shown) + VALUE_GAP_PX : 0;
        const textX = this.drawRowIcon(args, look);
        image.drawText(font, textX, y + LIST_ROW_TEXT_INSET,
          truncateText(font, text, Math.max(MIN_LABEL_WIDTH_PX, valueRight - textX - valueWidth)), menuRowTextValue(selected, false));
        if (shown) image.drawText(font, valueRight - font.measureText(shown), y + LIST_ROW_TEXT_INSET, shown, HALO_DIM);
        drawSubmenuIndicator(image, font, x, y, width, height, menuRowTextValue(selected, false));
      },
    };
  }

  private deviceRow(device: HaDevice, key: number): MenuItem {
    const action = tapAction(device);
    const modes = climateModes(device);
    const dial = !action && levelOf(device) !== null;
    const kind = rowKind(device);
    return {
      label: device.name,
      disabled: !action && !dial && modes.length === 0,
      onSelect: (ctx) => {
        if (action) tapDevice(ctx, device, key, this.motion);
        else if (dial) this.openDial(ctx, device, key);
        else openClimateModes(ctx, device, key, this.motion);
      },
      render: (args) => {
        const { image, x, y, width, selected } = args;
        const font = getDefaultSmallFont();
        const textX = this.drawRowIcon(args, movingLook(device, this.motion), shake(device, this.motion));
        const room = x + width - textX;
        const name = this.heading === device.area ? nameInRoom(device) : device.name;
        if (kind === "toggle") {
          const level = isOn(device) ? levelOf(device) : null;
          const value = level ? levelText(level) : "";
          const valueWidth = value ? font.measureText(value) + VALUE_GAP_PX : 0;
          if (value) image.drawText(font, x + width - TOGGLE_RESERVE_PX - font.measureText(value), y + LIST_ROW_TEXT_INSET, value, HALO_DIM);
          // Its switch does not slide by itself (no motionKey): over the filled row that leaves a black box while it does. The icon moves.
          drawToggleMenuItem(image, font, textX, y, room, truncateText(font, name, room - TOGGLE_RESERVE_PX - valueWidth), isOn(device), selected);
          return;
        }
        const value = kind === "scene" ? (this.motion.since(doneKey(device.id), DONE_MS) === null ? "" : "Done")
          : truncateText(font, stateLabel(device), room * VALUE_SHARE);
        drawRightValueMenuItem(image, font, textX, y, room, truncateText(font, name, room - font.measureText(value) - VALUE_GAP_PX), value);
      },
    };
  }

  /** Draw a row's icon in the middle of its height; returns where its text starts. */
  private drawRowIcon({ image, x, y, height }: MenuItemRenderArgs, look: IconLook, aside = 0): number {
    drawIcon(image, look, x + aside, y + (height - ROW_ICON_PX) / 2, ROW_ICON_PX);
    return x + ROW_ICON_PX + ROW_ICON_GAP_PX;
  }

  openDial(ctx: LayerContext, device: HaDevice, key: number): void {
    ctx.stack.push(new HomeAdjustLayer(device.id, device.name, key, this.motion));
  }

  paint(ctx: LayerContext, paintBelow: PaintBelow): GrayImage {
    return this.current().paint(ctx, paintBelow);
  }

  async handleInput(event: InputEvent, ctx: LayerContext): Promise<void> {
    await this.current().handleInput(event, ctx);
  }
}

/** What a room's row says: "3 on · 20.5°". */
function roomValue(devices: readonly HaDevice[]): string {
  const on = countOn(devices), warm = warmth(devices);
  return [on > 0 ? `${on} on` : "", warm === null ? "" : degrees(warm)].filter(Boolean).join(HALO_SEPARATOR);
}

function rows(items: MenuItem[], keys: string[]): Rows {
  return { items, keys };
}

/** One dimmed row of text with nothing to do. */
function statusRows(text: string): Rows {
  return rows([{ label: text, disabled: true, onSelect: () => {} }], ["status"]);
}

/** Add the last failure as a final row; tapping it opens the settings, where the cause usually is. */
function withErrorRow(result: Rows, error: HaError | null): Rows {
  if (!error) return result;
  return rows(
    [...result.items, { label: errorText(error), onSelect: (ctx) => openHomeSettings(ctx) }],
    [...result.keys, "error"],
  );
}

/** App-specific entries for the window's context menu: for the device under the highlight, then the page, then the app. */
function homeMenuItems(page: HomeListLayer | null, motion: HomeMotion): MenuItem[] {
  const items: MenuItem[] = [];
  // Each pops the menu first, so that what it opens goes over the page, and closing that lands back on it.
  const add = (label: string, act: (ctx: LayerContext) => void | Promise<void>) => items.push({
    label,
    onSelect: (ctx) => {
      ctx.stack.pop();
      return act(ctx);
    },
  });
  const key = homeAssistant.configKey();
  const device = page?.selectedDevice() ?? null;
  if (page && device && levelOf(device)) add("Adjust", (ctx) => page.openDial(ctx, device, key));
  if (device && climateModes(device).length > 0) add("Mode", (ctx) => openClimateModes(ctx, device, key, motion));
  const lights = page ? lightsOn(page.devices()) : [];
  if (lights.length > 0) add(`Lights off (${lights.length})`, () => runAction(lights, { domain: "light", service: "turn_off", confirm: false }, key, motion));
  add("Say a command", () => { shell.startVoiceInput(); });
  add("Refresh", () => homeAssistant.refresh());
  add("Settings", (ctx) => openHomeSettings(ctx));
  return items;
}

/** The Home app: rooms, then their devices, then a device's dial; kept up to date while it is in front. */
export function createHomeAppWindow(options: InProcessAppOptions): InProcessWindow {
  let created: InProcessWindow | null = null;
  let stopWatching: (() => void) | null = null;
  let foreground = true;
  let screenOn = true;
  let configKey = homeAssistant.configKey();
  const motion = new HomeMotion(() => created?.requestRender());
  const root = new HomeListLayer(ROOT_TITLE, null, motion);

  const syncWatching = () => {
    const active = foreground && screenOn;
    if (active) stopWatching ??= homeAssistant.watch();
    else {
      stopWatching?.();
      stopWatching = null;
      motion.stop();
    }
  };

  const unsubscribers = [
    homeAssistant.onChange(() => created?.requestRender()),
    // Discard the previous account’s rows before the new request finishes.
    onAnySettingChanged(() => {
      const key = homeAssistant.configKey();
      if (key === configKey) return;
      configKey = key;
      created?.requestRender();
      void homeAssistant.refresh();
    }),
  ];

  /** The page of this app on top of its window, or null under a menu or a dialog. */
  const topPage = (): HomeListLayer | HomeAdjustLayer | HomeAnswerLayer | null => {
    let page: HomeListLayer | HomeAdjustLayer | HomeAnswerLayer | null = null;
    if (created?.stack.isAtBase()) return root;
    created?.stack.topMatches((layer) => {
      if (layer instanceof HomeListLayer || layer instanceof HomeAdjustLayer || layer instanceof HomeAnswerLayer) page = layer;
      return false;
    });
    return page;
  };

  created = createInProcessWindow({
    appId: "home-assistant",
    windowId: HOME_WINDOW_ID,
    title: ROOT_TITLE,
    iconLetter: "Ha",
    icon: "house",
    closeable: true,
    menuItems: () => {
      const page = topPage();
      return homeMenuItems(page instanceof HomeListLayer ? page : null, motion);
    },
    where: () => {
      const page = topPage();
      return page && page !== root ? `${ROOT_TITLE}${HALO_SEPARATOR}${page.heading}` : ROOT_TITLE;
    },
    // Words typed or said into the app go to the house.
    receiveTextInput: (text) => {
      if (!text.trim() || !created) return;
      created.stack.popIfTop((layer) => layer instanceof HomeAnswerLayer);
      created.stack.push(new HomeAnswerLayer(text.trim(), created.requestRender));
      created.requestRender();
    },
    actions: options.actions,
    baseLayer: new YieldAtRootLayer(root),
    submitFrame: options.submitFrame,
    setSurfaceVisible: options.setSurfaceVisible,
    removeSurface: options.removeSurface,
    reconfigureSurface: options.reconfigureSurface,
    onForegroundChanged: (isForeground) => {
      foreground = isForeground;
      syncWatching();
    },
    setScreenOn: (on) => {
      screenOn = on;
      syncWatching();
    },
    onClosed: () => {
      foreground = false;
      syncWatching();
      for (const unsubscribe of unsubscribers) unsubscribe();
      options.onClosed();
    },
  });
  syncWatching();
  return created;
}
