/**
 * Gives the assistant its robot voice: hears what it is doing from the shell
 * and says the mood (voice-moods.ts) or the signal (signals.ts) that fits. Settings > Assistant >
 * Assistant sounds says how much of it.
 */
import { assistantSoundsSetting } from "./dashboard-settings";
import type { AssistantActivityEvent } from "./shell/shell";
import { playSignal, type Signal } from "./signals";
import { soundDesk } from "./sound-desk";
import { buildSoundSequencePayload } from "./sound-effects";
import { asksBack, moodSteps, type Mood } from "./voice-moods";

/** The first "waiting" comes after one of these, so a quick answer has none. */
const THINKING_EVERY_MS = 2000;
const THINKING_MOST = 5;
/** Tools can start in quick succession; their ticks keep at least this far apart. */
const WORKING_GAP_MS = 1000;
/** What only "all" plays: it repeats while the wearer waits. */
const WHILE_WAITING: readonly (Mood | Signal)[] = ["waiting", "working"];

type ActivitySource = { onAssistantActivity(listener: (event: AssistantActivityEvent) => void): () => void };

let thinkingTimer: ReturnType<typeof setInterval> | null = null;
let lastWorkingAt = 0;

export function say(mood: Mood): Promise<void> | void {
  return soundDesk.play("voice", buildSoundSequencePayload(moodSteps(mood)));
}

function ifWanted<Sound extends Mood | Signal>(sound: Sound, play: (sound: Sound) => Promise<void> | void): void {
  const wanted = assistantSoundsSetting.get();
  if (wanted === "off" || (wanted === "few" && WHILE_WAITING.includes(sound))) return;
  void Promise.resolve(play(sound)).catch((error) => console.warn(`assistant sound failed: ${error}`));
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
    ifWanted("waiting", playSignal);
    if (++said === THINKING_MOST) stopThinking();
  }, THINKING_EVERY_MS);
}

function onActivity(event: AssistantActivityEvent): void {
  switch (event.phase) {
    case "listening":
      ifWanted("listening", say);
      return;
    case "thinking":
      startThinking();
      return;
    case "working":
      if (Date.now() - lastWorkingAt < WORKING_GAP_MS) return;
      lastWorkingAt = Date.now();
      ifWanted("working", say);
      return;
    case "done":
      stopThinking();
      if (event.asks || asksBack(event.text)) ifWanted("needs-input", playSignal);
      else ifWanted("done", say);
      return;
    case "error":
      stopThinking();
      ifWanted("error", say);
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
