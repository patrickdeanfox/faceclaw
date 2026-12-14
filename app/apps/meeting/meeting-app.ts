/**
 * The Meeting window: three Halo rows (Answer, Highlight, Fact Check) that act
 * on what the microphones heard. It reads the live transcript from the voice
 * bridge and never starts the microphone itself: Transcribe does that.
 */
import { GrayImage } from "../../graphics/image";
import { truncateText } from "../../graphics/textwrap";
import { getDefaultSmallFont } from "../../graphics/ui-fonts";
import {
  drawHaloHint,
  drawHaloRow,
  drawHaloTopRow,
  haloRowHeight,
  HALO_DIM,
  HALO_ROW_GAP,
  HALO_ROW_INSET,
  HALO_TOP_ROW_GAP,
  HALO_TOP_ROW_HEIGHT,
  HALO_TOP_ROW_Y,
} from "../../ui/halo/halo";
import { haloHint } from "../../ui/halo/intents";
import { type InputEvent } from "../../ui/gestures";
import { type Layer, type LayerContext } from "../../ui/layers";
import { createInProcessWindow, YieldAtRootLayer, type InProcessAppOptions, type InProcessWindow } from "../../ui/shell/in-process-window";
import { shell } from "../../ui/shell/shell";
import { getStringSetting, setStringSetting } from "../../native/settings-store";
import { voiceControlBridge, type VoiceEventSource } from "../../native/voice-control";
import {
  addHighlight,
  answerPrompt,
  factCheckPrompt,
  highlightEntry,
  lastClaim,
  lastQuestion,
  appendLine,
  parseHighlights,
  type MeetingLine,
} from "./meeting-model";

export const MEETING_WINDOW_ID = "meeting";
export const MEETING_SURFACE_ID = "window:meeting";

/** Settings-store key for the saved highlights (a JSON array of strings). */
const HIGHLIGHTS_KEY = "meeting.highlights";
const NO_HIGHLIGHTS = "[]";
/** Rows in the order the wheel moves through them. */
const SLOTS = ["answer", "highlight", "fact-check"] as const;
type Slot = (typeof SLOTS)[number];
const SLOT_LABELS: Record<Slot, string> = { answer: "Answer", highlight: "Highlight", "fact-check": "Fact Check" };
const TITLE = "Meeting";
const LIVE_LABEL = "Live";
const IDLE_LABEL = "Off";
const START_HINT = "Start Transcribe to begin";
const NOTHING_HEARD = "Nothing heard yet";
const NO_QUESTION = "No question heard yet";
const NO_CLAIM = "No claim heard yet";
const HIGHLIGHT_SAVED = "Highlight saved";
const SLOT_ROW_TOP_GAP = HALO_ROW_GAP * 3;

export class MeetingLayer implements Layer {
  private lines: MeetingLine[] = [];
  private listening = false;
  private selected = 0;
  private unsubscribe: Array<() => void> = [];

  /** Subscribe to the live transcript. The current status arrives during subscribing and is not repainted. */
  start(requestRender: () => void, source: VoiceEventSource = voiceControlBridge): void {
    let subscribing = true;
    const statusStop = source.onStatus((state) => {
      this.listening = state.listening;
      if (!subscribing) requestRender();
    });
    const transcriptStop = source.onTranscript((event) => {
      if (!event.isFinal) return;
      this.lines = appendLine(this.lines, { atMs: Date.now(), text: event.text });
      requestRender();
    });
    subscribing = false;
    this.unsubscribe = [statusStop, transcriptStop];
  }

  onRemoved(): void {
    for (const stop of this.unsubscribe) stop();
    this.unsubscribe = [];
  }

  paint(ctx: LayerContext): GrayImage {
    const { width, height, padding } = ctx.stack.getBaseSize();
    const image = new GrayImage(width, height, 0);
    const font = getDefaultSmallFont();
    const left = padding.left;
    const right = width - padding.right;
    drawHaloTopRow(image, left, right, HALO_TOP_ROW_Y, TITLE, this.listening ? LIVE_LABEL : IDLE_LABEL);

    const textWidth = right - left;
    let y = HALO_TOP_ROW_Y + HALO_TOP_ROW_HEIGHT + HALO_TOP_ROW_GAP;
    const last = this.lines[this.lines.length - 1];
    if (last) {
      image.drawText(font, left, y, truncateText(font, last.text, textWidth), HALO_DIM);
    } else {
      image.drawText(font, left, y, this.listening ? "Listening..." : START_HINT, HALO_DIM);
    }

    const rowX = left - HALO_ROW_INSET;
    const rowWidth = width - rowX - padding.right;
    const rowHeight = haloRowHeight(font);
    y += font.lineHeight + SLOT_ROW_TOP_GAP;
    SLOTS.forEach((slot, index) => {
      const value = slot === "highlight" ? String(this.highlights().length) : "";
      drawHaloRow(image, rowX, y, rowWidth, rowHeight, SLOT_LABELS[slot], value, index === this.selected ? "selected" : "plain", font);
      y += rowHeight + HALO_ROW_GAP;
    });

    drawHaloHint(image, left, 0, height, textWidth, haloHint([["move", "choose"], ["accept", "run"]]));
    return image;
  }

  handleInput(event: InputEvent): void {
    if (event.type === "scroll-up") this.selected = Math.max(0, this.selected - 1);
    else if (event.type === "scroll-down") this.selected = Math.min(SLOTS.length - 1, this.selected + 1);
    else if (event.type === "click") this.run(SLOTS[this.selected]!);
  }

  private run(slot: Slot): void {
    if (slot === "answer") {
      const question = lastQuestion(this.lines);
      if (!question) return shell.showAlert(NO_QUESTION);
      shell.sendToAssistant(answerPrompt(question, this.lines));
      return;
    }
    if (slot === "highlight") {
      const line = this.lines[this.lines.length - 1];
      if (!line) return shell.showAlert(NOTHING_HEARD);
      const saved = addHighlight(this.highlights(), highlightEntry(line));
      setStringSetting(HIGHLIGHTS_KEY, JSON.stringify(saved));
      shell.showAlert(HIGHLIGHT_SAVED);
      return;
    }
    const claim = lastClaim(this.lines);
    if (!claim) return shell.showAlert(NO_CLAIM);
    shell.sendToAssistant(factCheckPrompt(claim));
  }

  private highlights(): string[] {
    return parseHighlights(getStringSetting(HIGHLIGHTS_KEY, NO_HIGHLIGHTS));
  }
}

/** The Meeting app's window: one layer, no tray icon, closed by the user like any app window. */
export function createMeetingWindow(options: InProcessAppOptions): InProcessWindow {
  const layer = new MeetingLayer();
  const app = createInProcessWindow({
    appId: "meeting",
    windowId: MEETING_WINDOW_ID,
    title: TITLE,
    iconLetter: "Mt",
    icon: "mic",
    closeable: true,
    actions: options.actions,
    baseLayer: new YieldAtRootLayer(layer),
    submitFrame: options.submitFrame,
    setSurfaceVisible: options.setSurfaceVisible,
    removeSurface: options.removeSurface,
    onClosed: () => {
      layer.onRemoved();
      options.onClosed();
    },
  });
  layer.start(app.requestRender);
  return app;
}
