import { type GrayImage } from "../../../graphics/image";
import { truncateText } from "../../../graphics/textwrap";
import { ALL_NOTIFICATIONS, onAndroidNotificationsChanged, readActiveNotifications } from "../../../native/notification-icons";
import { Companion } from "../../../ui/companion/companion";
import { shouldPopUpNewNotification } from "../../../ui/dashboard-settings";
import { timerEngine } from "../../timer/timer-engine";
import { timerDisplayName } from "../../timer/timer-model";
import { glanceFont } from "../glance-font";
import { type GlanceCard, type GlanceWidget } from "../widget";

/** In a double-height slot it would otherwise fill the board, and take long to draw. */
const MAX_SIZE = 200;
const LABEL_VALUE = 200;

/** When the wearer last had it in view, on any board: what came after that is new to them. */
let seenAtMs = Date.now();

/**
 * The companion, asleep until something happened that the wearer has not
 * seen here: it is up while a timer or an alarm has rung and is not yet
 * dismissed, and glad about notifications that came since it was last in
 * view. A line under it says what woke it.
 */
export class CompanionWidget implements GlanceWidget {
  private companion: Companion | null = null;
  private unsubscribe: (() => void)[] = [];

  start(requestRender: () => void): void {
    this.stop();
    this.companion = new Companion(requestRender);
    this.unsubscribe = [timerEngine.onChange(requestRender), onAndroidNotificationsChanged(requestRender)];
  }

  stop(): void {
    if (!this.companion) return;
    this.companion.stop();
    this.companion = null;
    for (const unsubscribe of this.unsubscribe) unsubscribe();
    this.unsubscribe = [];
    seenAtMs = Date.now();
  }

  /** The name of what rings, or "" when nothing does. */
  private ringing(): string {
    const item = timerEngine.ringingItems()[0];
    if (!item) return "";
    return item.kind === "timer" ? timerDisplayName(item.timer) : item.alarm.label || "Alarm";
  }

  /** Whom the notifications since the last look are from, or how many they are; "" for none. */
  private news(): string {
    const fresh = readActiveNotifications(ALL_NOTIFICATIONS).filter((one) =>
      one.postTime > seenAtMs && !one.foregroundService && shouldPopUpNewNotification(one.packageName));
    if (fresh.length > 1) return `${fresh.length} new`;
    return fresh.length ? fresh[0]!.title || fresh[0]!.appName : "";
  }

  paint(image: GrayImage, card: GlanceCard): void {
    if (!this.companion) return;
    const ringing = this.ringing();
    const label = ringing || this.news();
    this.companion.feel(ringing ? "surprised" : label ? "happy" : "sleepy");
    const font = glanceFont.small();
    const { width, height } = image;
    const room = height - 2 * card.padding;
    // The line keeps its place while it sleeps, so that it does not move as it wakes.
    const size = Math.min(MAX_SIZE, room - font.lineHeight, width - 2 * card.padding);
    const top = card.padding + ((room - font.lineHeight - size) >> 1);
    this.companion.paint(image, (width - size) >> 1, top, size);
    if (!label) return;
    const text = truncateText(font, label, width - 2 * card.padding);
    image.drawText(font, Math.round((width - font.measureText(text)) / 2), top + size, text, LABEL_VALUE);
  }
}
