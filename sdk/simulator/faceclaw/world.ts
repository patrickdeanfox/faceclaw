/**
 * What the simulator page tells Faceclaw's stand-ins about the world: where
 * the phone is, how the head is tilted, what the model answers. The page
 * replaces these functions with ones that read its own controls
 * (sdk/simulator/template.html); the defaults describe a phone that has
 * nothing to offer.
 */
import type { TrackedLocation } from "../../../app/native/location-types";

export type SimWorld = {
  /** Whether the wearer lets apps have the phone's position. */
  locationAllowed: () => boolean;
  /** The phone's position now, or null when it has none. */
  location: () => TrackedLocation | null;
  /** Gravity as the glasses' accelerometer reports it, in g: x forward, y to the wearer's left, z up. */
  gravity: () => { x: number; y: number; z: number };
  /** The compass heading in degrees clockwise from north. */
  heading: () => number;
  /** The model's answer to a one-file app's question. */
  askModel: (request: { prompt: string; system: string; maxTokens: number }) => Promise<string>;
  /** A line for the simulator's event list. */
  note: (text: string) => void;
  /** A worker app's finished frame for one window: a gray byte per pixel, row by row. Set by the controller. */
  submitSurfaceFrame: (surfaceId: string, pixels: Uint8Array, width: number, height: number) => void;
  /** Whether this phone has a speech engine to turn sound into text. */
  canTranscribe: () => boolean;
  /** Told when Faceclaw starts or stops wanting the microphone's raw sound, or continuous speech-to-text. */
  onVoiceWanted: (wanted: { raw: boolean; transcript: boolean }) => void;
};

/**
 * The other direction: what the page hands to Faceclaw's speech stand-in
 * (native/voice-control.ts), which fills these in when it loads.
 */
export type SimVoice = {
  /** A piece of microphone sound: 16 kHz mono, signed 16-bit little-endian. */
  feedPcm: (pcm: Uint8Array) => void;
  /** A microphone level in [0,1], where there is no sound behind it (the Captions tab). */
  feedLevel: (level: number) => void;
  /** Words from the speech engine: the whole current phrase, replaced until final. */
  feedTranscript: (event: { text: string; isFinal: boolean; paragraphBreakAfter?: boolean }) => void;
};

export const simVoice: SimVoice = { feedPcm: () => {}, feedLevel: () => {}, feedTranscript: () => {} };

export const simWorld: SimWorld = {
  locationAllowed: () => false,
  location: () => null,
  gravity: () => ({ x: 0, y: 0, z: 1 }),
  heading: () => 0,
  askModel: () => Promise.reject(new Error("the simulator has no model")),
  note: () => {},
  submitSurfaceFrame: () => {},
  canTranscribe: () => false,
  onVoiceWanted: () => {},
};
