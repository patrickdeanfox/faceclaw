/**
 * What of an assistant reply is read aloud: the words, not the layout. Tool
 * status lines (drawn with an arrow) and markdown marks are left out. Pure,
 * shared by both platform bridges (speech-out.ts and speech-out.ios.ts).
 */

const TOOL_STATUS_PREFIX = "→";
const MARKUP = /[*_`#>]+/g;
const SPACES = /\s+/g;

export function spokenReply(reply: string): string {
  return reply
    .split("\n")
    .filter((line) => !line.trimStart().startsWith(TOOL_STATUS_PREFIX))
    .join("\n")
    .replace(MARKUP, "")
    .replace(SPACES, " ")
    .trim();
}
