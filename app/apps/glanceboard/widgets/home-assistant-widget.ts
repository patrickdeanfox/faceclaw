import { type GrayImage } from "../../../graphics/image";
import { truncateText } from "../../../graphics/textwrap";
import { lineStep } from "../../../ui/metrics";
import { concernText, degrees, errorText, summarizeHome } from "../../home-assistant/ha-model";
import { homeAssistant } from "../../home-assistant/ha-client";
import { deviceLook, plainLook, roomIcon, type IconLook } from "../../home-assistant/ha-icons";
import { drawIcon } from "../../home-assistant/ha-look";
import { glanceFont } from "../glance-font";
import { type GlanceCard, type GlanceWidget } from "../widget";

const TITLE = "Home";
/** Rows between the big count and the list under it. */
const COUNT_GAP = 2;
/** A row fits while its glyph line clears this margin above the bottom edge. */
const BOTTOM_MARGIN = 2;
const ICON_GAP = 6;
/** Of what stands open, so that the rooms keep a place. */
const MAX_CONCERNS = 2;

/**
 * The home at a glance: how many lights, switches and fans are on in Home
 * Assistant and how warm it is, then what stands open, then the rooms with
 * something on. Keeps the device list up to date itself, and only while the
 * board is showing. Its URL and token are the Home app's.
 */
export class HomeAssistantWidget implements GlanceWidget {
  private unsubscribe: (() => void)[] = [];

  start(requestRender: () => void): void {
    this.stop();
    this.unsubscribe = [homeAssistant.onChange(requestRender), homeAssistant.watch()];
  }

  stop(): void {
    for (const unsubscribe of this.unsubscribe) unsubscribe();
    this.unsubscribe = [];
  }

  paint(image: GrayImage, card: GlanceCard): void {
    const pad = card.padding;
    const small = glanceFont.small();
    const large = glanceFont.large();
    const step = lineStep(small);
    const width = image.width - 2 * pad;
    const iconSize = small.lineHeight;
    const textX = pad + iconSize + ICON_GAP;
    const line = (look: IconLook, text: string, y: number, value: number): void => {
      drawIcon(image, look, pad, y, iconSize);
      image.drawText(small, textX, y, truncateText(small, text, pad + width - textX), value);
    };
    line(plainLook("house", false), TITLE, pad, 150);

    const { devices, error, loaded } = homeAssistant.snapshot();
    if (error) {
      image.drawText(small, pad, pad + step + 4, truncateText(small, errorText(error), width), 140);
      return;
    }
    if (!loaded) {
      image.drawText(small, pad, pad + step + 4, "Loading...", 140);
      return;
    }
    const glance = summarizeHome(devices);
    if (glance.warmth !== null) {
      const warm = degrees(glance.warmth);
      image.drawText(small, pad + width - small.measureText(warm), pad, warm, 200);
    }
    const countY = pad + step;
    const count = `${glance.on}`;
    image.drawText(large, pad, countY, count, 230);
    image.drawText(small, pad + large.measureText(count) + pad, countY + large.lineHeight - small.lineHeight, "on", 140);
    let y = countY + large.lineHeight + COUNT_GAP;
    const rows = [
      ...glance.concerns.slice(0, MAX_CONCERNS).map((concern) => ({ look: deviceLook(concern.device), text: concernText(concern), value: 230 })),
      ...glance.rooms.map((room) => ({ look: plainLook(roomIcon(room.name)), text: `${room.name} ${room.on}`, value: 160 })),
    ];
    for (const row of rows) {
      if (y + small.lineHeight > image.height - BOTTOM_MARGIN) break;
      line(row.look, row.text, y, row.value);
      y += step;
    }
  }
}
