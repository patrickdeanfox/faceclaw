import { GrayImage } from "../../graphics/image";
import { truncateText } from "../../graphics/textwrap";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import { ALL_NOTIFICATIONS, readActiveNotifications } from "../../native/notification-icons";
import { formatRelativeTime } from "../../util/date-util";
import type { InputEvent } from "../gestures";
import {
  drawHaloTimeLine, haloFont, HALO_BRIGHT, HALO_CARD_LINE, HALO_CARD_RADIUS, HALO_DIM, HALO_MARGIN, HALO_SEPARATOR,
} from "../halo/halo";
import { haloHint } from "../halo/intents";
import type { Layer, LayerContext, PaintBelow } from "../layers";
import { appViewportRect, SHELL_OPAQUE_BLACK } from "./geometry";

/** The card: its width, padding, gap between lines and distance below the band's top row. */
const CARD_WIDTH = 300;
const CARD_PADDING_X = 16;
const CARD_PADDING_Y = 12;
const CARD_LINE_GAP = 6;
const CARD_TOP = 12;
/** Black kept round the hint line under the card. */
const HINT_PAD = 3;
/** How often the time line is redrawn while it shrinks. */
const TIME_LINE_TICK_MS = 500;

export type HaloAlertOptions = {
  notificationKey: string;
  /** How long the card stays untouched before it closes, or null to stay. */
  timeoutMs: number | null;
  /** Tap: show the notification in full, with its actions. */
  open: () => void;
  /** Double tap: close the card; the notification stays on the phone. */
  dismiss: () => void;
  /** Repaint the shell (the time line moved). */
  requestRender: () => void;
  /** Any input reached the card (restarts its timeout). */
  input: () => void;
};

/**
 * Halo's new-notification card: top left over the band, outlined, with the
 * sender, the app and time, one line of the message, and a line that
 * shrinks over the time the card stays up. Tap opens the notification in
 * full; double tap dismisses the card.
 */
export class HaloAlertLayer implements Layer {
  private startedAt = Date.now();
  private ticker: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly options: HaloAlertOptions) {}

  paint(_ctx: LayerContext, paintBelow: PaintBelow): GrayImage {
    const image = paintBelow();
    const notification = readActiveNotifications(ALL_NOTIFICATIONS).find((item) => item.key === this.options.notificationKey);
    if (!notification) return image;
    this.startTicker();
    const band = appViewportRect("min");
    const x = band.x + HALO_MARGIN, y = band.y + CARD_TOP;
    const nameFont = haloFont("lead"), metaFont = haloFont("caption"), bodyFont = getDefaultSmallFont();
    const inner = CARD_WIDTH - 2 * CARD_PADDING_X;
    const meta = `${notification.appName || notification.packageName}${HALO_SEPARATOR}${formatRelativeTime(notification.postTime)}`;
    const metaWidth = Math.ceil(metaFont.measureText(meta));
    const height = 2 * CARD_PADDING_Y + nameFont.lineHeight + CARD_LINE_GAP + bodyFont.lineHeight + CARD_LINE_GAP + HALO_CARD_LINE;
    image.fillRoundedRect(x, y, CARD_WIDTH, height, SHELL_OPAQUE_BLACK, HALO_CARD_RADIUS);
    image.drawRoundedRect(x, y, CARD_WIDTH, height, HALO_BRIGHT, HALO_CARD_RADIUS);
    image.drawRoundedRect(x + 1, y + 1, CARD_WIDTH - 2, height - 2, HALO_BRIGHT, HALO_CARD_RADIUS - 1);
    let top = y + CARD_PADDING_Y;
    const left = x + CARD_PADDING_X;
    const title = notification.title || notification.appName || notification.packageName;
    image.drawText(nameFont, left, top, truncateText(nameFont, title, inner - metaWidth - CARD_LINE_GAP), HALO_BRIGHT);
    image.drawText(metaFont, left + inner - metaWidth, top + nameFont.ascent - metaFont.ascent, meta, HALO_DIM);
    top += nameFont.lineHeight + CARD_LINE_GAP;
    const body = (notification.text || notification.bigText || notification.customText?.join(" ") || "").replace(/\s+/g, " ");
    image.drawText(bodyFont, left, top, truncateText(bodyFont, body, inner), HALO_DIM);
    top += bodyFont.lineHeight + CARD_LINE_GAP;
    const { timeoutMs } = this.options;
    drawHaloTimeLine(image, left, top, inner, timeoutMs ? 1 - (Date.now() - this.startedAt) / timeoutMs : 1);
    // The hint sits on its own black under the card, over whatever the window shows.
    const hint = haloHint([["accept", "open"], ["back", "dismiss"]]);
    const hintTop = y + height + CARD_LINE_GAP;
    image.fillRect(x, hintTop - HINT_PAD, Math.ceil(metaFont.measureText(hint)) + 2 * CARD_PADDING_X, metaFont.lineHeight + 2 * HINT_PAD, SHELL_OPAQUE_BLACK);
    image.drawText(metaFont, left, hintTop, hint, HALO_DIM);
    return image;
  }

  async handleInput(event: InputEvent, _ctx: LayerContext): Promise<void> {
    this.options.input();
    this.startedAt = Date.now();
    if (event.type === "click") this.options.open();
    else if (event.type === "double-click") this.options.dismiss();
  }

  onRemoved(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  private startTicker(): void {
    if (this.ticker || this.options.timeoutMs === null) return;
    this.ticker = setInterval(() => this.options.requestRender(), TIME_LINE_TICK_MS);
  }
}
