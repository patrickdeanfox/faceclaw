import { GrayImage, type UiFont } from "../../graphics/image";
import type { Companion } from "../companion/companion";
import { wrapText, truncateText } from "../../graphics/textwrap";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import { Menu, type MenuDrawArgs } from "../menu-core";
import { listRowHeight, textInkBounds } from "../metrics";
import { appViewportRect, minWindowHeight, minWindowTop, screenWidth, SHELL_OPAQUE_BLACK, TOP_BAR_HEIGHT } from "./geometry";
import { drawHaloHint, haloFont, haloHintHeight, haloStyle, HALO_BRIGHT, HALO_DIM, HALO_MARGIN, HALO_ROW_INSET } from "../halo/halo";

/** Halo's dialog: the menu's width, the gap above it, the companion's size (by itself, and beside the menu), and the bars in its place without one (heights, width, gap). */
const HALO_MENU_WIDTH = 260;
const HALO_SECTION_GAP = 10;
const HALO_COMPANION_SIZE = 64;
const HALO_COMPANION_MENU_SIZE = 88;
const HALO_BAR_HEIGHTS = [10, 22, 30, 16, 26, 12];
const HALO_BAR_WIDTH = 5;
const HALO_BAR_GAP = 5;
/** Lines of the message the big type shows at most: what was said last. */
const HALO_TEXT_LINES = 3;
/** Rows of the menu in view at once; more scroll, so that the words keep their room. Keep in sync with LINES_WITH_CHOICES in helper/words.mjs of glasses-sessions. */
const HALO_MENU_ROWS = 5;

/**
 * The shared look of the shell's text dialogs (voice input, phone keyboard
 * input, and the assistant's reply): a solid box over whatever is on screen with a header
 * line (title, then status), the message so far, and either a menu of
 * destinations at the bottom or a gesture hint.
 */

const DIALOG_X = 40;
/** The screen less DIALOG_X on each side. */
function dialogW(): number {
  return screenWidth() - 2 * DIALOG_X;
}
// The dialog fits inside the min-height window band (like the other shell
// overlays), wherever the vertical position setting puts it.
const DIALOG_MARGIN_Y = 28;
function dialogH(): number {
  return minWindowHeight() - 2 * DIALOG_MARGIN_Y;
}
function textMaxWidth(): number {
  return dialogW() - 32;
}
const TEXT_LEFT = DIALOG_X + 16;
// Menu row boxes: 4px left of the text column, 2px shorter than the row
// pitch, with each row's label inset 8px / 4px into its box.
const MENU_X = TEXT_LEFT - 4;
function menuW(): number {
  return dialogW() - 24;
}
const MENU_ROW_GAP = 2;
const MENU_LABEL_INSET_X = 8;
const MENU_LABEL_INSET_Y = 4;
const HEADER_STATUS_GAP = 10;
const HINT_VALUE = 100;
const HINT_DEPTH = 2;

/** Dialog top edge; band-relative, so computed per paint. */
function dialogY(): number {
  return minWindowTop() + DIALOG_MARGIN_Y;
}

export type InputDialogRow = {
  label: string;
  /** Drawn faint: the row is not currently selectable (e.g. nothing to send). */
  dim: boolean;
};

export type InputDialogContent<T extends InputDialogRow = InputDialogRow> = {
  title: string;
  status: string;
  /** Gray level of the status line. Default 130. */
  statusValue?: number;
  /** The message body (a placeholder when nothing has been captured yet). */
  text: string;
  /**
   * Menu along the bottom edge (see createInputDialogMenu), or null for none.
   * Height is reserved for every item.
   */
  menu: Menu<T> | null;
  /** Gesture hint drawn along the bottom edge when there is no menu. */
  hint?: string;
  /** Halo only: stands where the listening bars would, or beside the menu. */
  companion?: Companion;
};

/**
 * A wrapping menu of dialog rows, laid out and drawn the way paintInputDialog
 * expects. The owning layer keeps it across paints (so the selection sticks),
 * refreshes its rows with setItems, forwards scroll events to it, and hands
 * it to paintInputDialog while the menu is showing.
 */
export function createInputDialogMenu<T extends InputDialogRow>(items: readonly T[] = [], selectedIndex = 0): Menu<T> {
  return new Menu<T>({
    items,
    selectedIndex,
    wrap: true,
    rowGap: MENU_ROW_GAP,
    highlight: { radius: 6 },
    getHeight: () => listRowHeight(getDefaultSmallFont()),
    draw: drawMenuRow,
  });
}

function drawMenuRow({ image, item, x, y, width, selected }: MenuDrawArgs<InputDialogRow>): void {
  const value = item.dim ? 90 : haloStyle() || selected ? 255 : 200;
  image.drawText(getDefaultSmallFont(), x + MENU_LABEL_INSET_X, y + MENU_LABEL_INSET_Y, truncateText(getDefaultSmallFont(), item.label, width - 2 * MENU_LABEL_INSET_X), value);
}

/** Paint the dialog onto `image` (an already-painted canvas of the layers below). */
export function paintInputDialog<T extends InputDialogRow>(image: GrayImage, content: InputDialogContent<T>): void {
  if (haloStyle()) {
    paintHaloInputDialog(image, content);
    return;
  }
  const font = getDefaultSmallFont();
  const menuRowH = listRowHeight(font);
  const top = dialogY();

  // Solid dialog box over the underlying UI. Fill 1, not 0: identical after
  // 4bpp quantization, but 0 is transparent on the color-key shell surface.
  image.fillRect(DIALOG_X, top, dialogW(), dialogH(), 1);
  image.drawRect(DIALOG_X, top, dialogW(), dialogH(), 90);

  // Title and status share one header line, the status in the space after the title.
  const left = TEXT_LEFT;
  const headerY = top + 12;
  image.drawText(font, left, headerY, content.title, 220);
  const statusLeft = left + Math.ceil(font.measureText(content.title)) + HEADER_STATUS_GAP;
  const statusWidth = TEXT_LEFT + textMaxWidth() - statusLeft;
  image.drawText(font, statusLeft, headerY, truncateText(font, content.status, statusWidth), content.statusValue ?? 130);

  const menu = content.menu;
  const rowCount = menu?.items.length ?? 0;
  // Reserve space for the actual number of rows this menu has, or one row for the hint.
  const reservedRows = rowCount > 0 ? rowCount : content.hint ? 1 : 0;
  const textBottom = top + dialogH() - reservedRows * menuRowH - 8;
  const textTop = headerY + font.lineHeight + 12;
  const maxLines = Math.max(1, ((textBottom - textTop) / 16) | 0);

  // The tail of a long message stays in view: it is what was said last (or
  // where the phone keyboard is typing).
  const wrapped = wrapText(font, content.text, textMaxWidth());
  const firstLine = Math.max(0, wrapped.length - maxLines);
  for (let index = firstLine; index < wrapped.length; index++) {
    image.drawText(font, left, textTop + (index - firstLine) * 16, wrapped[index]!, 235);
  }

  if (menu && rowCount > 0) {
    // Row boxes are one pitch apart, the last ending 6px above the dialog's bottom edge.
    const menuTop = top + dialogH() - rowCount * menuRowH - 4;
    menu.paint(image, { x: MENU_X, y: menuTop, width: menuW(), height: rowCount * menuRowH - MENU_ROW_GAP }, true);
  } else if (content.hint) {
    // On the line the last menu row's label would occupy, floating in front of the dialog.
    drawDepthText(image, font, truncateText(font, content.hint, textMaxWidth()), left, top + dialogH() - menuRowH, HINT_VALUE, HINT_DEPTH);
  }
}

/**
 * Draw one line of text at stereo depth: rendered into its own image (sized
 * to the font's ink, which can overshoot the line box) and replayed at depth.
 */
function drawDepthText(image: GrayImage, font: UiFont, text: string, x: number, y: number, value: number, depth: number): void {
  const ink = textInkBounds(font);
  const above = Math.max(0, -ink.top);
  const source = new GrayImage(Math.ceil(font.measureText(text)) + 2, above + Math.max(font.lineHeight, ink.bottom));
  source.drawText(font, 0, above, text, value);
  image.drawDepthImage(source, x, y - above, depth);
}

/**
 * Halo's text dialog: the band below the top row goes black, and the words
 * show large as they come, under a small label (the title and status). While
 * listening, the companion sits at the bottom left (bars, for a wearer who
 * keeps none); a menu of destinations takes that place once there is
 * something to send, the words then in body type and the companion at the right.
 */
function paintHaloInputDialog<T extends InputDialogRow>(image: GrayImage, content: InputDialogContent<T>): void {
  const band = appViewportRect("min");
  const top = minWindowTop() + TOP_BAR_HEIGHT, bottom = minWindowTop() + minWindowHeight();
  image.fillRect(band.x, top, band.width, bottom - top, SHELL_OPAQUE_BLACK);
  const left = band.x + HALO_MARGIN, width = band.width - 2 * HALO_MARGIN;
  const label = haloFont("caption");
  let y = top + HALO_SECTION_GAP;
  // The top row already says which dialog this is: the label is its status, or its name before there is one.
  const status = content.status || content.title;
  image.drawText(label, left, y, truncateText(label, status, width), HALO_DIM);
  y += label.lineHeight + HALO_SECTION_GAP;
  const menu = content.menu;
  const rowCount = Math.min(menu?.items.length ?? 0, HALO_MENU_ROWS);
  const rowHeight = listRowHeight(getDefaultSmallFont());
  const companion = content.companion?.shown ? content.companion : null;
  const reserved = rowCount ? rowCount * rowHeight + HALO_SECTION_GAP : haloHintHeight() + (companion ? HALO_COMPANION_SIZE : HALO_BAR_HEIGHTS.reduce((a, b) => Math.max(a, b), 0));
  const textFont = rowCount ? getDefaultSmallFont() : haloFont("sentence");
  const maxLines = Math.max(1, Math.min(rowCount ? Infinity : HALO_TEXT_LINES, Math.floor((bottom - reserved - y) / textFont.lineHeight)));
  const lines = wrapText(textFont, content.text, width);
  lines.slice(-maxLines).forEach((line, index) => image.drawText(textFont, left, y + index * textFont.lineHeight, line, HALO_BRIGHT));
  if (menu && rowCount) {
    const menuTop = bottom - rowCount * rowHeight - HALO_SECTION_GAP;
    menu.paint(image, { x: left - HALO_ROW_INSET, y: menuTop, width: HALO_MENU_WIDTH, height: rowCount * rowHeight - MENU_ROW_GAP }, true);
    companion?.paint(image, left + width - HALO_COMPANION_MENU_SIZE, bottom - HALO_COMPANION_MENU_SIZE, HALO_COMPANION_MENU_SIZE);
    return;
  }
  // The companion, or the listening bars, then the hint under them.
  const barsBottom = bottom - haloHintHeight();
  if (companion) {
    companion.paint(image, left, barsBottom - HALO_COMPANION_SIZE, HALO_COMPANION_SIZE);
  } else {
    HALO_BAR_HEIGHTS.forEach((height, index) => {
      image.fillRoundedRect(left + index * (HALO_BAR_WIDTH + HALO_BAR_GAP), barsBottom - height, HALO_BAR_WIDTH, height, HALO_BRIGHT, HALO_BAR_WIDTH >> 1);
    });
  }
  if (content.hint) drawHaloHint(image, left, top, bottom - top, width, content.hint);
}
