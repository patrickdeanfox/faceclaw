import { GrayImage } from "../../graphics/image";
import { Companion, companionKept } from "../../ui/companion/companion";
import { GESTURE_CLICK, GESTURE_DOUBLE_CLICK, gestureHints, type InputEvent } from "../../ui/gestures";
import { drawHaloHint, drawHaloReadout, HALO_MARGIN, HALO_ROW_INSET, haloHintHeight } from "../../ui/halo/halo";
import { type Layer, type LayerContext } from "../../ui/layers";
import { shell } from "../../ui/shell/shell";
import { playSignal } from "../../ui/signals";
import { homeAssistant } from "./ha-client";
import { errorText } from "./ha-model";

const COMPANION_SIZE = 110;

/** Something said to the house, and what it answers, with the companion waiting for it. */
export class HomeAnswerLayer implements Layer {
  readonly heading = "Say a command";
  private answer = "";
  private readonly companion: Companion;

  constructor(private readonly asked: string, private readonly requestRender: () => void) {
    this.companion = new Companion(requestRender);
    this.companion.feel("thinking");
    void this.ask();
  }

  private async ask(): Promise<void> {
    const { value, error } = await homeAssistant.converse(this.asked);
    const failed = !!error || value!.failed;
    this.answer = error ? errorText(error) : value!.text;
    this.companion.feel(failed ? "unsure" : "done");
    void playSignal(failed ? "no" : "yes");
    this.requestRender();
  }

  paint(ctx: LayerContext): GrayImage {
    const { width, height, padding } = ctx.stack.getBaseSize();
    const image = new GrayImage(width, height, 0);
    const left = padding.left + HALO_ROW_INSET, right = width - Math.max(padding.right, HALO_MARGIN);
    const room = right - left - (companionKept() ? COMPANION_SIZE + HALO_MARGIN : 0);
    drawHaloReadout(image, left, padding.top, room, { label: this.asked, value: this.answer || "...", size: "sentence" });
    this.companion.paint(image, right - COMPANION_SIZE, height - haloHintHeight() - COMPANION_SIZE, COMPANION_SIZE);
    drawHaloHint(image, left, 0, height, right - left, gestureHints([[GESTURE_CLICK, "say something else"], [GESTURE_DOUBLE_CLICK, "back"]]));
    return image;
  }

  handleInput(event: InputEvent, ctx: LayerContext): void {
    if (event.type !== "click" && event.type !== "double-click") return;
    ctx.stack.pop();
    if (event.type === "click") shell.startVoiceInput();
  }

  onRemoved(): void {
    this.companion.stop();
  }
}
