/**
 * What the simulator page tells Faceclaw's stand-ins about the world: where
 * the phone is, how the head is tilted, what the model answers. The page
 * replaces these functions with ones that read its own controls
 * (sdk/simulator/template.html); the defaults describe a phone that has
 * nothing to offer.
 */
import type { TrackedLocation } from "../../../app/native/location-types";
import type { WeatherCondition } from "../../../app/native/weather";
import type { CalendarEvent } from "../../../app/native/calendar-types";
import type { AndroidNotification } from "../../../app/native/notification-types";

/** The weather as the page's Phone data tab gives it. */
export type SimWeather = {
  place: string;
  temperatureF: number;
  condition: WeatherCondition;
  description: string;
  humidityPercent: number;
  windSpeedMph: number;
  windDirection: string;
  daytime: boolean;
  /** The periods after now, soonest first. */
  forecast: { name: string; temperatureF: number; condition: WeatherCondition; description: string; daytime: boolean }[];
};

export type SimWorld = {
  /** Whether the wearer lets apps have the phone's position. */
  locationAllowed: () => boolean;
  /** The phone's position now, or null when it has none. */
  location: () => TrackedLocation | null;
  /** Gravity as the glasses' accelerometer reports it, in g: x forward, y to the wearer's left, z up. */
  gravity: () => { x: number; y: number; z: number };
  /** Told when Faceclaw starts or stops reading the tilt. */
  onMotionWanted: (wanted: boolean) => void;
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
  /** The weather where the phone is, or null when the weather service cannot be reached. */
  weather: () => SimWeather | null;
  /** Whether the wearer lets Faceclaw read the phone's calendar. */
  calendarAllowed: () => boolean;
  /** The phone's calendar: coming events, soonest first. */
  calendarEvents: () => CalendarEvent[];
  /** What the phone's music player has, or null when no player is open. */
  media: () => SimMedia | null;
  /** A transport button pressed on the glasses, or a jump to a place in the queue. */
  mediaCommand: (command: SimMediaCommand) => void;
  /** The phone's current notifications, newest first. */
  notifications: () => AndroidNotification[];
  /** The wearer dismissed a notification on the glasses. */
  dismissNotification: (key: string) => void;
  /** The model's translation into English of a one-file app's text; `language` names the source or is empty. */
  translate: (text: string, language: string) => Promise<string>;
  /** What the phone's camera sees when asked to scan a QR code, or null when the wearer backs out. */
  scanResult: () => string | null;
  /** The app asked the phone to open a web address. */
  openUrl: (url: string) => void;
  /** A notification was just posted: pop it up on the glasses if the settings say so. Set by the controller. */
  popUpNotification: (key: string) => void;
};

/** The phone's music player as the page's Phone data tab gives it. */
export type SimMedia = {
  appName: string;
  playing: boolean;
  /** The queue, in order: each a title, artist and album. */
  queue: { title: string; artist: string; album: string }[];
  /** Which queue entry is the current one. */
  current: number;
  /** How far into the current entry playback was when it last started, stopped or changed, and when that was. */
  positionMs: number;
  durationMs: number;
};

export type SimMediaCommand = { kind: "playPause" } | { kind: "next" } | { kind: "previous" } | { kind: "jump"; index: number };

/**
 * The page telling Faceclaw's stand-ins that something on the Phone data tab
 * changed. Each stand-in fills in its own function when it loads.
 */
export type SimPhoneDataChanged = {
  weather: () => void;
  calendar: () => void;
  media: () => void;
  /** With a key, that notification was just posted and may pop up; without, the list changed some other way. */
  notifications: (postedKey?: string) => void;
};

export const simPhoneDataChanged: SimPhoneDataChanged = { weather: () => {}, calendar: () => {}, media: () => {}, notifications: () => {} };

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
  onMotionWanted: () => {},
  heading: () => 0,
  askModel: () => Promise.reject(new Error("the simulator has no model")),
  note: () => {},
  submitSurfaceFrame: () => {},
  canTranscribe: () => false,
  onVoiceWanted: () => {},
  weather: () => null,
  calendarAllowed: () => false,
  calendarEvents: () => [],
  media: () => null,
  mediaCommand: () => {},
  notifications: () => [],
  dismissNotification: () => {},
  popUpNotification: () => {},
  translate: () => Promise.reject(new Error("the simulator has no model")),
  scanResult: () => null,
  openUrl: () => {},
};
