import { GrayImage } from "../../graphics/image";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import { wrapText } from "../../graphics/textwrap";
import { type AppContext } from "../app-definition";
import { describeFakeLocation, parseFakeLocation } from "../evenhub/fake-location";
import { GESTURE_CLICK, GESTURE_DOUBLE_CLICK, type InputEvent, gestureHints } from "../../ui/gestures";
import { Layer, type LayerContext } from "../../ui/layers";
import { lineStep } from "../../ui/metrics";
import { developerFakeLocationSetting } from "../../ui/dashboard-settings";

const TITLE = "Fake location";
const TITLE_GRAY = 220;
const HINT_GRAY = 150;
const VALUE_GRAY = 230;
const FOOTER_GRAY = 110;
const TITLE_GAP = 6;
const BLOCK_GAP = 8;
const TEXT_LINES = 3;
const STATE_LINES = 3;

/**
 * "Fake location": the glasses side of the phone text editor for
 * developerFakeLocationSetting. While the text names a place or a route, web
 * apps get that instead of the phone's GPS (apps/evenhub/session.ts). The page
 * shows what the text means as it is typed; a click clears it, which turns the
 * real GPS back on.
 */
export class FakeLocationLayer implements Layer {
  constructor(private readonly ctx: AppContext) {}

  /** Opens the phone editor; call right after pushing the layer. */
  open(ctx: LayerContext): void {
    void ctx.actions.startTextSettingsEdit([developerFakeLocationSetting], TITLE, () => ctx.actions.requestRender());
  }

  /** Leaving the page by any route closes the phone editor with it. */
  onRemoved(): void {
    void this.ctx.actions.endTextSettingEdit();
  }

  /** Dictated text fills the draft, same as typing it on the phone. */
  receiveTextInput(text: string): void {
    developerFakeLocationSetting.set(text);
  }

  paint(ctx: LayerContext): GrayImage {
    const font = getDefaultSmallFont();
    const { width, height, padding } = ctx.stack.getBaseSize();
    const image = new GrayImage(width, height, 0);
    const step = lineStep(font);
    const left = padding.left;
    const textWidth = Math.max(0, width - padding.left - padding.right);

    image.drawText(font, left, padding.top, TITLE, TITLE_GRAY);
    let y = padding.top + step + TITLE_GAP;
    image.drawText(font, left, y, "Type lat, lon in the phone app.", HINT_GRAY);
    y += step;
    image.drawText(font, left, y, "Split points with ; for a route.", HINT_GRAY);
    y += step + BLOCK_GAP;

    const text = developerFakeLocationSetting.get();
    for (const line of wrapText(font, text || "(empty)", textWidth).slice(0, TEXT_LINES)) {
      image.drawText(font, left, y, line, text ? VALUE_GRAY : FOOTER_GRAY);
      y += step;
    }
    y += BLOCK_GAP;
    for (const line of wrapText(font, describeFakeLocation(parseFakeLocation(text)), textWidth).slice(0, STATE_LINES)) {
      image.drawText(font, left, y, line, HINT_GRAY);
      y += step;
    }

    const footer = gestureHints([[GESTURE_CLICK, "turn off"], [GESTURE_DOUBLE_CLICK, "back"]]);
    image.drawText(font, left, height - padding.bottom - font.lineHeight, footer, FOOTER_GRAY);
    return image;
  }

  handleInput(event: InputEvent, ctx: LayerContext): void {
    switch (event.type) {
      case "click":
        developerFakeLocationSetting.set("");
        ctx.actions.requestRender();
        return;
      case "double-click":
        ctx.stack.pop();
        return;
      default:
        return;
    }
  }
}
