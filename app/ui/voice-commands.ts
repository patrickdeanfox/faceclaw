/**
 * Voice commands: the few words a screen accepts by voice, shown on the SAY
 * pill. A final transcript that says one of them runs that command. Pure
 * logic, so the tests load it alone.
 */

export type VoiceCommand = {
  /** What the user says, e.g. "go back". */
  phrase: string;
  /** What the screen does with it, e.g. "back". */
  id: string;
};

/** The words the shell accepts when the screen on top declares none. */
export const SHELL_VOICE_COMMANDS: readonly VoiceCommand[] = [
  { phrase: "back", id: "back" },
  { phrase: "home", id: "home" },
];

/** Lower case, punctuation as spaces, single spaces. */
export function normalizeSpeech(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The id of the command the text says, matching whole words only. When two
 * phrases both match, the longer one wins ("go back" over "back"). Null when none match.
 */
export function matchVoiceCommand(text: string, commands: readonly VoiceCommand[]): string | null {
  const heard = ` ${normalizeSpeech(text)} `;
  let best: { id: string; length: number } | null = null;
  for (const command of commands) {
    const phrase = normalizeSpeech(command.phrase);
    if (!phrase || !heard.includes(` ${phrase} `)) continue;
    if (!best || phrase.length > best.length) best = { id: command.id, length: phrase.length };
  }
  return best ? best.id : null;
}

/** The pill's words as the screen says them: "Say: back · home". Empty when there are none. */
export function voiceCommandPill(commands: readonly VoiceCommand[]): string {
  if (!commands.length) return "";
  return `Say: ${commands.map((command) => command.phrase).join(" · ")}`;
}
