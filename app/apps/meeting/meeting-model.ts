/**
 * Pure logic for the Meeting app: the rolling buffer of heard lines, picking
 * the question or claim an action works on, and the prompts sent to the
 * assistant. No UI or native imports, so the tests can load it alone.
 */

// ---- Limits ----

/** Final transcript lines kept in memory; the oldest fall off the front. */
export const MEETING_LINE_LIMIT = 60;
/** Saved highlights kept in the settings store; the oldest fall off the front. */
export const MEETING_HIGHLIGHT_LIMIT = 50;
/** Lines of recent meeting talk sent with an Answer, so the assistant has context. */
export const MEETING_CONTEXT_LINES = 12;
/** A line needs at least this many words to count as a claim worth fact checking. */
export const MEETING_CLAIM_MIN_WORDS = 4;
/** A highlight keeps at most this many characters of the line it saves. */
export const MEETING_HIGHLIGHT_CHARS = 200;

/** Words that open a question when the heard line has no question mark. */
const QUESTION_STARTERS: ReadonlySet<string> = new Set([
  "what", "when", "where", "who", "whom", "whose", "why", "how", "which",
  "is", "are", "was", "were", "do", "does", "did", "can", "could", "should", "would", "will", "have", "has",
]);

export type MeetingLine = { atMs: number; text: string };

/** Add one final transcript line; blank lines are dropped. Returns a new array. */
export function appendLine(lines: readonly MeetingLine[], line: MeetingLine): MeetingLine[] {
  const text = line.text.trim();
  if (!text) return [...lines];
  return [...lines, { atMs: line.atMs, text }].slice(-MEETING_LINE_LIMIT);
}

/** A question: ends with a question mark, or opens with a question word. */
export function isQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.endsWith("?")) return true;
  const firstWord = trimmed.toLowerCase().split(/[^a-z']+/)[0] ?? "";
  return QUESTION_STARTERS.has(firstWord);
}

/** The most recent question heard, or null when none was heard. */
export function lastQuestion(lines: readonly MeetingLine[]): string | null {
  for (let index = lines.length - 1; index >= 0; index--) {
    const text = lines[index]!.text;
    if (isQuestion(text)) return text;
  }
  return null;
}

/** The most recent statement long enough to fact check, or null. */
export function lastClaim(lines: readonly MeetingLine[]): string | null {
  for (let index = lines.length - 1; index >= 0; index--) {
    const text = lines[index]!.text;
    if (isQuestion(text)) continue;
    if (text.split(/\s+/).length >= MEETING_CLAIM_MIN_WORDS) return text;
  }
  return null;
}

/** "HH:MM" in local time. */
export function formatClock(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A highlight as saved: the time, then the start of the line. */
export function highlightEntry(line: MeetingLine): string {
  return `[${formatClock(line.atMs)}] ${line.text.slice(0, MEETING_HIGHLIGHT_CHARS)}`;
}

/** Append a highlight, keeping only the newest MEETING_HIGHLIGHT_LIMIT. */
export function addHighlight(highlights: readonly string[], entry: string): string[] {
  return [...highlights, entry].slice(-MEETING_HIGHLIGHT_LIMIT);
}

/** Read the saved highlights; anything unreadable counts as none. */
export function parseHighlights(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** The prompt for the Answer slot: the question, with the talk just before it. */
export function answerPrompt(question: string, lines: readonly MeetingLine[]): string {
  const recent = lines.slice(-MEETING_CONTEXT_LINES).map((line) => line.text).join("\n");
  return (
    "We are in a meeting. Answer this question in one short sentence.\n\n" +
    `Recent talk, oldest first:\n${recent}\n\nQuestion: ${question}`
  );
}

/** The prompt for the Fact Check slot: a verdict word, then one short reason. */
export function factCheckPrompt(claim: string): string {
  return (
    "Fact check this claim said in a meeting. Reply with True, False or Unclear, " +
    `then one short sentence why.\n\nClaim: ${claim}`
  );
}
