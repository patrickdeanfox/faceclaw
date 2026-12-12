/**
 * Live captions for one-file apps (app SDK `sdk.captions`): turns the speech
 * engine's transcript events and microphone levels into caption lines with a
 * guess at who spoke. No platform imports: the SDK simulator compiles this
 * file in as it stands (scripts/build-sdk-simulator.mjs).
 *
 * The guess uses loudness only. The wearer's mouth is centimetres from the
 * glasses' microphones, so their phrases are louder than anyone else's; once
 * the loud and the quiet phrases sit clearly apart, loud is the wearer. The
 * numbers below are first guesses, untuned on glasses.
 */

export const CAPTIONS = {
  /** Levels are meter positions in [0,1] (util/audio-level.ts pcmLevel). A quieter reading is a gap between words and is left out of a phrase's loudness. */
  silenceLevel: 0.15,
  /** A phrase needs this many voiced readings (about 50 ms each) before its loudness counts. */
  minVoicedReadings: 4,
  /** For this many phrases the loud and quiet groups just take the loudest and quietest phrase heard. */
  phrasesToSeed: 3,
  /** After that, how far a group moves toward each new phrase placed in it. */
  groupFollow: 0.2,
  /** The groups must sit this far apart before a guess is made. */
  minGroupGap: 0.12,
} as const;

/** Who spoke, as far as loudness can tell; null when it cannot. */
export type CaptionSpeaker = "wearer" | "other" | null;

/** What an app receives for each change to the phrase being spoken. Keep in sync with sdk/faceclaw-sdk.d.ts. */
export type CaptionLine = {
  /** The whole phrase so far; each line replaces the one before until `final`. */
  text: string;
  final: boolean;
  speaker: CaptionSpeaker;
  /** Mean loudness of the phrase's voiced sound in [0,1]; null where the phone reports none. */
  loudness: number | null;
  /** The speech engine heard a pause after this phrase. */
  pauseAfter: boolean;
};

/** A transcript event as the speech bridge sends it (native/voice-control.ts VoiceTranscriptEvent). */
export type CaptionTranscript = { text: string; isFinal: boolean; paragraphBreakAfter?: boolean };

/** Sorts phrases into a loud and a quiet group by their mean level. */
export class SpeakerGuess {
  private loud: number | null = null;
  private quiet: number | null = null;
  private phrases = 0;

  /** The guess for a phrase this loud, without learning from it. */
  guess(loudness: number | null): CaptionSpeaker {
    if (loudness == null || this.loud == null || this.quiet == null) return null;
    if (this.loud - this.quiet < CAPTIONS.minGroupGap) return null;
    return loudness >= (this.loud + this.quiet) / 2 ? "wearer" : "other";
  }

  /** Take a finished phrase into the groups. */
  learn(loudness: number | null): void {
    if (loudness == null) return;
    this.phrases++;
    if (this.loud == null || this.quiet == null) {
      this.loud = this.quiet = loudness;
      return;
    }
    if (this.phrases <= CAPTIONS.phrasesToSeed) {
      this.loud = Math.max(this.loud, loudness);
      this.quiet = Math.min(this.quiet, loudness);
      return;
    }
    if (loudness >= (this.loud + this.quiet) / 2) this.loud += (loudness - this.loud) * CAPTIONS.groupFollow;
    else this.quiet += (loudness - this.quiet) * CAPTIONS.groupFollow;
  }
}

/** One app's caption stream: feed it levels and transcript events, get lines back. */
export class CaptionTracker {
  private readonly speakers = new SpeakerGuess();
  private levelSum = 0;
  private voiced = 0;

  /** A microphone level reading, in [0,1]. */
  level(level: number): void {
    if (!(level >= CAPTIONS.silenceLevel)) return;
    this.levelSum += level;
    this.voiced++;
  }

  /** The line for a transcript event, or null when it carries no words. */
  transcript(event: CaptionTranscript): CaptionLine | null {
    const text = String(event.text ?? "").trim();
    const loudness = this.voiced >= CAPTIONS.minVoicedReadings ? this.levelSum / this.voiced : null;
    if (event.isFinal) {
      this.levelSum = 0;
      this.voiced = 0;
    }
    if (!text) return null;
    if (event.isFinal) this.speakers.learn(loudness);
    return { text, final: event.isFinal, speaker: this.speakers.guess(loudness), loudness, pauseAfter: event.paragraphBreakAfter === true };
  }
}
