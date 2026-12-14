/**
 * Read the assistant's replies aloud on iOS, through AVSpeechSynthesizer
 * (FaceclawSpeaker.m). Same functions as speech-out.ts (Android).
 */
import { spokenReply } from "./speech-out-text";

declare const FaceclawSpeaker: any;

/** Read a reply aloud, replacing any speech in progress. Empty replies are not read. */
export function speakReply(reply: string): void {
  const text = spokenReply(reply);
  if (!text) return;
  FaceclawSpeaker.shared().speak(text);
}

/** Stop any speech in progress (barge-in). */
export function stopSpeaking(): void {
  FaceclawSpeaker.shared().stop();
}
