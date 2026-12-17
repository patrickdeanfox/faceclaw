import { type GrayImage } from "../../graphics/image";
import { GESTURE_DOUBLE_CLICK, type InputEvent, gestureHints } from "../gestures";
import { Layer, type LayerActions, type LayerContext } from "../layers";
import { Companion } from "../companion/companion";
import { asksBack } from "../voice-moods";
import type { AssistantTurnResult } from "../../assistant/types";
import { createInputDialogMenu, paintInputDialog, type InputDialogRow } from "./input-dialog";

type AssistantRow = InputDialogRow & { does: "close" | "follow-up" | "pick" };
const DONE_ROW: AssistantRow = { label: "Done", dim: false, does: "close" };
const FOLLOW_UP_ROW: AssistantRow = { label: "Follow-up", dim: false, does: "follow-up" };
/** In a dialogue the wearer is expected to go on, so that comes first. */
const SPEAK_ROW: AssistantRow = { label: "Say something", dim: false, does: "follow-up" };
/** The answers take no click sooner: one already under way must not send the first. */
const PICK_ARMED_MS = 700;

/** What can be done with an answer: Done and Follow-up, or in a dialogue the answers to pick and speaking first. */
function rowsFor({ choices = [], title = "" }: Partial<AssistantTurnResult>): AssistantRow[] {
  if (!choices.length && !title) return [DONE_ROW, FOLLOW_UP_ROW];
  return [...choices.map((label): AssistantRow => ({ label, dim: false, does: "pick" })), SPEAK_ROW, DONE_ROW];
}

const LISTENING = "Listening...";

/** thinking: turn running; done/error: finished, showing the menu. */
type AssistantPhase = "thinking" | "done" | "error";

export type AssistantLayerCallbacks = {
  /** Record another utterance and continue this conversation. */
  onFollowUp: () => void;
  /** Answer with one of the choices the turn ended with. */
  onPick: (choice: string) => void;
  /** Abort the in-flight turn (double-click while thinking). */
  onCancel: () => void;
  /** The user closed the overlay (Done). */
  onClose: () => void;
  /** The layer left the stack by any path (Done, or the screen sleeping). */
  onRemoved?: () => void;
};

/**
 * The assistant overlay: streamed reply text with a status line for tool
 * activity, and a menu once the turn ends: Done / Follow-up, or the answers a
 * dialogue offers. Double-click
 * cancels an in-flight turn. The shell owns the AssistantSession and drives
 * this layer's state through the on* methods as the turn streams.
 */
export class AssistantLayer implements Layer {
  private phase: AssistantPhase = "thinking";
  private replyText = "";
  private status = "Thinking...";
  private readonly companion: Companion;
  private readonly menu = createInputDialogMenu(rowsFor({}));
  private title = "";
  private listening = false;
  private armedAt = 0;

  constructor(
    private readonly actions: LayerActions,
    private readonly callbacks: AssistantLayerCallbacks,
  ) {
    this.companion = new Companion(() => this.actions.requestRender());
  }

  /** Shell: a new turn (initial utterance or follow-up) is starting. */
  startTurn(): void {
    this.phase = "thinking";
    this.replyText = "";
    this.status = "Thinking...";
    this.companion.feel("thinking");
    this.menu.select(0);
    this.actions.requestRender();
  }

  onTextDelta(_delta: string, textSoFar: string): void {
    this.replyText = textSoFar;
    if (this.phase === "thinking") {
      this.status = "Thinking...";
      this.companion.feel("thinking");
    }
    this.actions.requestRender();
  }

  onToolActivity(label: string): void {
    if (this.phase === "thinking") {
      this.status = `→ ${label}`;
      this.companion.feel("working");
    }
    this.actions.requestRender();
  }

  /** Whether the wearer is in a dialogue, so the overlay should not close by itself. */
  get inDialogue(): boolean {
    return this.menu.items.some((row) => row.does === "pick") || this.title !== "";
  }

  /** Whether what it said last is there to be answered. */
  get expectsAnswer(): boolean {
    return this.inDialogue || asksBack(this.replyText);
  }

  /** Shell: the microphone is open for the answer, under this layer's own picture, or has closed. */
  setListening(listening: boolean): void {
    if (this.listening === listening) return;
    this.listening = listening;
    if (this.phase === "done") this.companion.feel(listening ? "listening" : "unsure");
    this.actions.requestRender();
  }

  onTurnDone(result: AssistantTurnResult): void {
    this.phase = "done";
    this.title = result.title ?? "";
    this.status = this.replyText.trim() ? this.title : "(no reply)";
    this.companion.feel(result.choices?.length || asksBack(this.replyText) ? "unsure" : "done");
    this.menu.setItems(rowsFor(result));
    this.menu.select(0);
    this.armedAt = Date.now() + PICK_ARMED_MS;
    this.actions.requestRender();
  }

  onError(message: string): void {
    this.phase = "error";
    this.status = message;
    this.companion.feel("error");
    this.menu.setItems(rowsFor({ title: this.title }));
    this.menu.select(0);
    this.actions.requestRender();
  }

  paint(_ctx: LayerContext, paintBelow: () => GrayImage): GrayImage {
    const image = paintBelow();
    const inMenu = this.phase !== "thinking";
    paintInputDialog(image, {
      title: this.phase === "thinking" ? "Assistant ●" : "Assistant",
      status: this.listening ? [this.title, LISTENING].filter(Boolean).join(" · ") : this.status,
      statusValue: this.phase === "error" ? 200 : 130,
      text: this.replyText,
      menu: inMenu ? this.menu : null,
      hint: inMenu ? undefined : gestureHints([[GESTURE_DOUBLE_CLICK, "cancel"]]),
      companion: this.companion,
    });
    return image;
  }

  handleInput(event: InputEvent, _ctx: LayerContext): void {
    if (this.phase === "thinking") {
      if (event.type === "double-click") {
        this.callbacks.onCancel();
        this.phase = "done";
        this.status = "Cancelled";
        this.companion.feel("resting");
        this.menu.setItems(rowsFor({ title: this.title }));
        this.menu.select(0);
        this.actions.requestRender();
      }
      return;
    }
    // done / error: the menu.
    switch (event.type) {
      case "scroll-up":
      case "scroll-down":
        void this.menu.handleInput(event);
        this.actions.requestRender();
        return;
      case "click": {
        const row = this.menu.selectedItem;
        if (row?.does === "follow-up") this.callbacks.onFollowUp();
        else if (row?.does !== "pick") this.callbacks.onClose();
        else if (Date.now() >= this.armedAt) this.callbacks.onPick(row.label);
        return;
      }
      case "double-click":
        this.callbacks.onClose();
        return;
      default:
        return;
    }
  }

  onRemoved(): void {
    this.companion.stop();
    this.callbacks.onRemoved?.();
  }
}
