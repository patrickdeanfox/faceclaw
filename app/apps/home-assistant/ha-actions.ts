import { truncateText } from "../../graphics/textwrap";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import { type LayerContext } from "../../ui/layers";
import { openModalMenu } from "../../ui/menu";
import { shell } from "../../ui/shell/shell";
import { playSignal } from "../../ui/signals";
import { homeAssistant } from "./ha-client";
import { climateModes, errorText, rowKind, tapAction, wordLabel, type HaDevice, type HaTapAction } from "./ha-model";
import { doneKey, failedKey, type HomeMotion } from "./ha-motion";

/** What every page of the Home app does to devices, and what it shows and sounds like. */

/** The confirm menu opens on Cancel. */
const CONFIRM_CANCEL_INDEX = 1;
/** The widest a device's name may be in a menu's title. */
const TITLE_MAX_PX = 240;
const CONFIRM_LABELS: Record<string, string> = { unlock: "Unlock", toggle: "Open" };

function menuTitle(device: HaDevice): string {
  return truncateText(getDefaultSmallFont(), device.name, TITLE_MAX_PX);
}

/** Do it, unless the server or account that supplied the rows has changed since (`key`). */
export async function runAction(devices: readonly HaDevice[], action: HaTapAction, key: number, motion: HomeMotion): Promise<void> {
  if (key !== homeAssistant.configKey()) {
    shell.showAlert("Home Assistant changed. Select the device again.");
    return;
  }
  const error = await homeAssistant.act(action, devices.map((device) => device.id));
  for (const device of devices) motion.mark(error ? failedKey(device.id) : doneKey(device.id));
  if (error) {
    void playSignal("no");
    shell.showAlert(errorText(error));
    return;
  }
  // What a switch does can be seen. A scene or a lock may be out of sight.
  if (devices.some((device) => rowKind(device) === "scene" || device.domain === "lock")) void playSignal("yes");
}

/** Do what a tap on the device means; letting somebody in asks first. */
export function tapDevice(ctx: LayerContext, device: HaDevice, key: number, motion: HomeMotion): void {
  const action = tapAction(device);
  if (!action) return;
  if (!action.confirm) {
    void runAction([device], action, key, motion);
    return;
  }
  openModalMenu(ctx, menuTitle(device), [
    {
      label: CONFIRM_LABELS[action.service]!,
      onSelect: (confirmCtx) => {
        confirmCtx.stack.pop();
        void runAction([device], action, key, motion);
      },
    },
    { label: "Cancel", onSelect: (confirmCtx) => confirmCtx.stack.pop() },
  ], CONFIRM_CANCEL_INDEX);
}

/** Choose what a thermostat does: off, heat, auto. */
export function openClimateModes(ctx: LayerContext, device: HaDevice, key: number, motion: HomeMotion): void {
  const modes = climateModes(device);
  if (modes.length === 0) return;
  openModalMenu(ctx, menuTitle(device), modes.map((mode) => ({
    label: wordLabel(mode),
    marked: () => mode === device.state,
    onSelect: (menuCtx) => {
      menuCtx.stack.pop();
      void runAction([device], { domain: "climate", service: "set_hvac_mode", confirm: false, data: { hvac_mode: mode } }, key, motion);
    },
  })), Math.max(0, modes.indexOf(device.state)));
}
