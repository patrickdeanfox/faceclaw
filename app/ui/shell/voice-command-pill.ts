/**
 * The SAY pill: the words the screen on top accepts by voice, drawn as an
 * outlined pill along the bottom edge of the glasses screen.
 */
import { GrayImage } from "../../graphics/image";
import { type Plane } from "../../graphics/plane";
import { screenHeight, screenWidth } from "../../graphics/screen-size";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import { HALO_BRIGHT, outlineHaloPill } from "../halo/halo-pill";
import { type VoiceCommand, voiceCommandPill } from "../voice-commands";

const PILL_HEIGHT = 22;
const PILL_BOTTOM_MARGIN = 6;
const PILL_PADDING_X = 12;

/** The pill as a plane centred at the bottom; null when there are no words to show. */
export function voiceCommandPillPlane(commands: readonly VoiceCommand[]): Plane | null {
  const text = voiceCommandPill(commands);
  if (!text) return null;
  const font = getDefaultSmallFont();
  const width = Math.ceil(font.measureText(text)) + 2 * PILL_PADDING_X;
  const image = new GrayImage(width, PILL_HEIGHT, 0);
  outlineHaloPill(image, 0, 0, width, PILL_HEIGHT, HALO_BRIGHT);
  image.drawText(font, PILL_PADDING_X, (PILL_HEIGHT - font.lineHeight) >> 1, text, HALO_BRIGHT);
  return {
    image,
    x: Math.round((screenWidth() - width) / 2),
    y: screenHeight() - PILL_BOTTOM_MARGIN - PILL_HEIGHT,
  };
}
