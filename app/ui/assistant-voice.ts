/**
 * Gives the assistant its robot voice: hears what it is doing from the shell
 * and says the mood that fits (voice-moods.ts). Settings > Assistant >
 * Assistant sounds says how much of it.
 */
import { assistantSoundsSetting } from "./dashboard-settings";
import type { AssistantActivityEvent } from "./shell/shell";
import { soundDesk } from "./sound-desk";
import { buildSoundSequencePayload } from "./sound-effects";
import { moodSteps, type Mood } from "./voice-moods";

/** The first "thinking" comes after one of these, so a quick answer has none. */
const THINKING_EVERY_MS = 2000;
const THINKING_MOST = 5;
/** Tools can start in quick succession; their ticks keep at least this far apart. */
const WORKING_GAP_MS = 1000;
/** The moods that only "all" plays: they repeat while the wearer waits. */
const WAITING_MOODS: readonly Mood[] = ["thinking", "working"];

type ActivitySource = { onAssistantActivity(listener: (event: AssistantActivityEvent) => void): () => void };

let thinkingTimer: ReturnType<typeof setInterval> | null = null;
let lastWorkingAt = 0;

export function say(mood: Mood): Promise<void> | void {
  return soundDesk.play("voice", buildSoundSequencePayload(moodSteps(mood)));
}

function sayIfWanted(mood: Mood): void {
  const wanted = assistantSoundsSetting.get();
  if (wanted === "off" || (wanted === "few" && WAITING_MOODS.includes(mood))) return;
  void Promise.resolve(say(mood)).catch((error) => console.warn(`assistant sound failed: ${error}`));
}

function stopThinking(): void {
  if (thinkingTimer === null) return;
  clearInterval(thinkingTimer);
  thinkingTimer = null;
}

function startThinking(): void {
  stopThinking();
  let said = 0;
  thinkingTimer = setInterval(() => {
    sayIfWanted("thinking");
    if (++said === THINKING_MOST) stopThinking();
  }, THINKING_EVERY_MS);
}

function onActivity(event: AssistantActivityEvent): void {
  switch (event.phase) {
    case "listening":
      sayIfWanted("listening");
      return;
    case "thinking":
      startThinking();
      return;
    case "working":
      if (Date.now() - lastWorkingAt < WORKING_GAP_MS) return;
      lastWorkingAt = Date.now();
      sayIfWanted("working");
      return;
    case "done":
      stopThinking();
      sayIfWanted(event.text.trim().endsWith("?") ? "unsure" : "done");
      return;
    case "error":
      stopThinking();
      sayIfWanted("error");
      return;
    default:
      // The answer is on its way, or the wearer closed the assistant.
      stopThinking();
  }
}

/** Follow the shell's assistant. Called once, by each host as it starts. */
export function startAssistantVoice(source: ActivitySource): void {
  source.onAssistantActivity(onActivity);
}
