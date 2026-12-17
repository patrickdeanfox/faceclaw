/**
 * Quick voice commands: a finished voice utterance that is only an app's name
 * or one of a few screen words runs at once, without the assistant. "Weather"
 * or "open weather" opens Weather; "next", "yes", "back" and "menu" act as the
 * ring's swipe, tap, double tap and tap-then-hold on the screen in front, so
 * every screen works unchanged (Halo's intents, app/ui/halo/intents.ts).
 * Anything else goes on to the assistant as before. Pure logic, so the tests
 * load it alone.
 */

/** A ring gesture a spoken word stands in for. */
export type VoiceGesture = "scroll-down" | "scroll-up" | "click" | "double-click" | "short-then-long-press";

export type VoiceCommand =
  | { kind: "gesture"; gesture: VoiceGesture }
  | { kind: "sleep" }
  | { kind: "open"; appId: string };

/** An app the voice can open, by the name the launcher shows. */
export type VoiceCommandApp = { appId: string; name: string };

/**
 * The screen words, each the same input as a ring gesture (intents.ts
 * haloIntentOf maps those to move, accept, back and menu). `lead` marks a
 * phrase that still counts while dictating into an app.
 */
const GESTURE_WORDS: ReadonlyArray<{ phrase: string; gesture: VoiceGesture; lead?: boolean }> = [
  { phrase: "next", gesture: "scroll-down" },
  { phrase: "down", gesture: "scroll-down" },
  { phrase: "previous", gesture: "scroll-up" },
  { phrase: "up", gesture: "scroll-up" },
  { phrase: "select", gesture: "click" },
  { phrase: "open", gesture: "click" },
  { phrase: "ok", gesture: "click" },
  { phrase: "okay", gesture: "click" },
  { phrase: "yes", gesture: "click" },
  { phrase: "back", gesture: "double-click" },
  { phrase: "go back", gesture: "double-click", lead: true },
  { phrase: "no", gesture: "double-click" },
  { phrase: "cancel", gesture: "double-click" },
  { phrase: "dismiss", gesture: "double-click" },
  { phrase: "menu", gesture: "short-then-long-press" },
  { phrase: "options", gesture: "short-then-long-press" },
];

/** Words that turn the display off. */
const SLEEP_WORDS: ReadonlyArray<{ phrase: string; lead?: boolean }> = [
  { phrase: "sleep" },
  { phrase: "go to sleep", lead: true },
];

/** Words before an app's name that say to open it: "open weather", "switch to music". */
const OPEN_WORDS = ["open", "launch", "start", "show", "go to", "switch to"];
/** Spoken around a request without changing it: "please open the weather app". */
const FILLER_PREFIXES = ["please"];
const FILLER_SUFFIXES = ["please"];
const APP_ARTICLE = "the";
const APP_SUFFIX = "app";

/** Lower case, punctuation as spaces, single spaces. */
export function normalizeSpeech(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** An app name without its spaces, so "A.I. chat" and "AI Chat" compare equal. */
function compactName(text: string): string {
  return normalizeSpeech(text).replace(/ /g, "");
}

function stripPrefix(text: string, prefix: string): string | null {
  return text.startsWith(`${prefix} `) ? text.slice(prefix.length + 1) : null;
}

function stripSuffix(text: string, suffix: string): string | null {
  return text.endsWith(` ${suffix}`) ? text.slice(0, -(suffix.length + 1)) : null;
}

/** The utterance without a polite word at either end. */
function withoutFiller(text: string): string {
  let result = text;
  for (const prefix of FILLER_PREFIXES) result = stripPrefix(result, prefix) ?? result;
  for (const suffix of FILLER_SUFFIXES) result = stripSuffix(result, suffix) ?? result;
  return result;
}

/** The app whose name the words are, allowing "the" before and "app" after. */
function findApp(words: string, apps: readonly VoiceCommandApp[]): VoiceCommandApp | null {
  let name = stripPrefix(words, APP_ARTICLE) ?? words;
  name = stripSuffix(name, APP_SUFFIX) ?? name;
  const spoken = compactName(name);
  if (!spoken) return null;
  return apps.find((app) => compactName(app.name) === spoken) ?? null;
}

/**
 * The quick command a whole utterance is, or null when it is anything else
 * (the assistant's to answer). Only the whole utterance counts, so "go back to
 * the store" is no command. `dictating`: the words were going to be typed into
 * the app in front, where "yes" or a bare app name may be meant as text, so
 * only phrases that start with a lead word count ("open weather", "go back").
 */
export function matchVoiceCommand(
  text: string,
  apps: readonly VoiceCommandApp[],
  dictating = false,
): VoiceCommand | null {
  const said = withoutFiller(normalizeSpeech(text));
  if (!said) return null;
  const gesture = GESTURE_WORDS.find((word) => word.phrase === said && (!dictating || word.lead));
  if (gesture) return { kind: "gesture", gesture: gesture.gesture };
  if (SLEEP_WORDS.some((word) => word.phrase === said && (!dictating || word.lead))) return { kind: "sleep" };
  for (const openWord of OPEN_WORDS) {
    const rest = stripPrefix(said, openWord);
    const app = rest === null ? null : findApp(rest, apps);
    if (app) return { kind: "open", appId: app.appId };
  }
  if (dictating) return null;
  const app = findApp(said, apps);
  return app ? { kind: "open", appId: app.appId } : null;
}
