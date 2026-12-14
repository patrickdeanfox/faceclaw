/**
 * Read the assistant's replies aloud on Android, through the phone's text to
 * speech (FaceclawSpeaker.kt). Does nothing on other platforms. iOS has its
 * own bridge in speech-out.ios.ts with the same two functions.
 */
import { Utils } from "@nativescript/core";
import { spokenReply } from "./speech-out-text";

declare const com: any;
declare const global: any;

/** Read a reply aloud, replacing any speech in progress. Empty replies are not read. */
export function speakReply(reply: string): void {
  if (!global.isAndroid) return;
  const text = spokenReply(reply);
  if (!text) return;
  com.faceclaw.app.FaceclawSpeaker.speak(Utils.android.getApplicationContext(), text);
}

/** Stop any speech in progress (barge-in). */
export function stopSpeaking(): void {
  if (!global.isAndroid) return;
  com.faceclaw.app.FaceclawSpeaker.stop();
}
