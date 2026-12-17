/**
 * Host side of the app SDK for one running app: answers the calls the
 * page-side script (sdk/shim.ts) makes on the "faceclawSdk" bridge channel,
 * keeps the app's latest frame, and turns glasses gestures into the SDK's
 * numbered input events.
 *
 * An app opts in by calling `start`; until then the session behaves exactly
 * as it does for a stock EvenHub app.
 */
import type { GrayImage } from "../../../graphics/image";
import type { KeyEvent } from "../../../g2/keyboard/keys";
import type { InputEvent } from "../../../ui/gestures";
import {
  paintSdkFrame, parseSdkFrame, renderTextArt, SDK_FONT_SIZES, SDK_MAX_TEXT_LENGTH, SDK_MAX_TEXT_OPS, SDK_OP,
  type SdkCanvasFonts, type SdkFrame,
} from "./canvas";
import { isSdkLogLevel, type SdkLogLevel } from "./log-store";
import type { CaptionLine } from "../captions";
import { isSignal, signalKind, SIGNALS, signalSteps } from "../../../ui/signals";
import { GUIDE_KINDS, GuideVoice, type GuideKind } from "../../../ui/guides/guide-voice";
import { companionMoves, type CompanionBoxKind } from "../../../ui/companion/moves";
import { buildSoundSequencePayload } from "../../../ui/sound-effects";
import { MOODS, moodSteps, type Mood } from "../../../ui/voice-moods";

/** Bridge handler name. Keep in sync with CHANNEL in sdk/shim.ts. */
export const SDK_BRIDGE_HANDLER = "faceclawSdk";

/** Version of the page-facing API. Keep in sync with API_VERSION in sdk/shim.ts. */
export const SDK_API_VERSION = 1;

/** Methods the page may call. Keep in sync with the calls in sdk/shim.ts. */
export const SDK_METHOD = {
  start: "start",
  present: "present",
  aiAsk: "aiAsk",
  wrapText: "wrapText",
  log: "log",
  error: "error",
  notify: "notify",
  openApp: "openApp",
  evenMoves: "evenMoves",
  evenDo: "evenDo",
  evenBox: "evenBox",
  setDirectional: "setDirectional",
  setKeys: "setKeys",
  photoRequest: "photoRequest",
  captionsStart: "captionsStart",
  captionsStop: "captionsStop",
  weatherGet: "weatherGet",
  calendarUpcoming: "calendarUpcoming",
  notificationsList: "notificationsList",
  mediaNow: "mediaNow",
  mediaCommand: "mediaCommand",
  translate: "translate",
  openUrl: "openUrl",
  scan: "scan",
  fileSave: "fileSave",
  filePickRequest: "filePickRequest",
  soundSay: "soundSay",
  soundSignal: "soundSignal",
  guideStart: "guideStart",
  guideSet: "guideSet",
  guideStop: "guideStop",
} as const;

/** The manifest permission a photo from the phone needs (apps/evenhub/permissions.ts). */
export const SDK_PHOTO_PERMISSION = "album";

/** Live captions listen through a microphone, so they need one of the manifest's microphone permissions. */
export const SDK_CAPTIONS_PERMISSIONS = ["g2-microphone", "phone-microphone", "microphone"] as const;

/**
 * The manifest permissions the phone's own data needs. The weather is for
 * where the phone is, so it goes with location. Keep in sync with the labels
 * in apps/evenhub/permissions.ts and the text in sdk/guide.ts.
 */
export const SDK_WEATHER_PERMISSION = "location";
export const SDK_CALENDAR_PERMISSION = "calendar";
export const SDK_NOTIFICATIONS_PERMISSION = "notifications";
export const SDK_MEDIA_PERMISSION = "media";

/** How many calendar events, days ahead and notifications one call returns: when the app names none, and at most. Keep in sync with sdk/guide.ts. */
export const SDK_CALENDAR_DEFAULT_EVENTS = 10;
export const SDK_CALENDAR_MAX_EVENTS = 50;
export const SDK_CALENDAR_DEFAULT_DAYS = 7;
export const SDK_CALENDAR_MAX_DAYS = 14;
export const SDK_NOTIFICATIONS_DEFAULT = 20;
export const SDK_NOTIFICATIONS_MAX = 50;

/** The music player's buttons an app may press. Keep in sync with sdk.media in sdk/shim.ts. */
export const SDK_MEDIA_COMMANDS = ["playPause", "next", "previous"] as const;
export type SdkMediaCommand = (typeof SDK_MEDIA_COMMANDS)[number];

/** The weather where the phone is. */
export type SdkWeather = {
  place: string;
  temperatureF: number | null;
  description: string;
  /** A coarse sky name such as "clear" or "rain" (native/weather.ts WeatherCondition); null when unknown. */
  condition: string | null;
  humidityPercent: number | null;
  windSpeedMph: number | null;
  windDirection: string;
  daytime: boolean;
  updatedMs: number | null;
  forecast: { name: string; startMs: number; temperatureF: number | null; description: string; condition: string | null; precipitationPercent: number | null; daytime: boolean }[];
};

export type SdkCalendarEvent = { title: string; startMs: number; endMs: number; allDay: boolean; location: string; calendar: string };

export type SdkNotification = { app: string; title: string; text: string; postedMs: number };

/** What the phone's music player has. With `available` false nothing is open and the rest is empty. */
export type SdkMedia = {
  available: boolean;
  app: string;
  /** "playing", "paused" or another of native/media-types.ts MediaPlaybackState. */
  state: string;
  title: string;
  artist: string;
  album: string;
  /** -1 when the player does not say. */
  positionMs: number;
  durationMs: number;
};

/**
 * The phone's own data, read through the code Faceclaw's built-in apps use
 * (sdk/phone-data.ts). Each rejects with a message fit for the app.
 */
export type SdkPhoneData = {
  weather: () => Promise<SdkWeather>;
  calendar: (maxEvents: number, days: number) => Promise<SdkCalendarEvent[]>;
  notifications: (max: number) => Promise<SdkNotification[]>;
  media: () => Promise<SdkMedia>;
  mediaCommand: (command: SdkMediaCommand) => Promise<void>;
};

/**
 * Things the phone does for an app, through the code Faceclaw's own apps use
 * (sdk/phone-actions.ts). Each rejects, or answers false or null, with a reason fit for the app.
 */
export type SdkPhoneActions = {
  /** Text in another language put into English by the wearer's model, as the Translate app does it. `language` names the source, or is empty. */
  translate: (text: string, language: string) => Promise<string>;
  /** Open a web address in the phone's browser. False when the phone could not. */
  openUrl: (url: string) => boolean;
  /** Have the wearer scan a QR code with the phone's camera. Rejects when there is no scanner or nothing was scanned. */
  scanCode: () => Promise<string>;
  /** Write a text file to the phone's Downloads folder. The path, or null when it could not be written. */
  saveFile: (name: string, text: string) => string | null;
};

/** The manifest permissions those need. A link is opened only with the network permission, and only on a host its whitelist allows. */
export const SDK_OPEN_URL_PERMISSION = "network";
export const SDK_SCAN_PERMISSION = "camera";
export const SDK_FILES_PERMISSION = "files";

/** Limits on those calls. Keep in sync with the text in sdk/guide.ts. */
export const SDK_TRANSLATE_MAX_LENGTH = 2000;
export const SDK_TRANSLATE_MAX_LANGUAGE_LENGTH = 40;
export const SDK_OPEN_URL_MIN_INTERVAL_MS = 5000;
export const SDK_FILE_MAX_LENGTH = 200000;
/** A saved file's name: letters, digits, spaces, dots, dashes and underscores, ending in one of these kinds of text. */
export const SDK_FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,60}\.(txt|md|json|csv)$/;
const WEB_ADDRESS_PATTERN = /^https?:\/\//i;

/** How long the question before an assistant's install (sdk/install-prompt.ts) stays up before it counts as a no. Keep in sync with sdk/guide.ts. */
export const SDK_INSTALL_PROMPT_TIMEOUT_MS = 90000;
/** A notice is at most this long, and an app may show one this often. Keep in sync with sdk/guide.ts. */
export const SDK_NOTIFY_MAX_LENGTH = 200;
export const SDK_NOTIFY_MIN_INTERVAL_MS = 10000;

/** An app may ask Even (the creature on the main screen) for one move this often. Keep in sync with sdk/guide.ts. */
export const SDK_EVEN_MIN_INTERVAL_MS = 1000;
/** What an app may ask Even to do with a box of its own screen, how, and from or to which edge. Keep in sync with sdk.even in sdk/shim.ts and sdk/guide.ts. */
export const SDK_EVEN_BOX_KINDS: readonly CompanionBoxKind[] = ["bring", "away", "point", "pat"];
export const SDK_EVEN_BY = ["hang", "pull", "push", "nibble", "helpers"] as const;
export const SDK_EVEN_EDGES = ["top", "right"] as const;

/** The `source` an app sees for input sent by the assistant rather than a person. */
export const SDK_ASSISTANT_INPUT_SOURCE = "assistant";

/** Width, in characters, of the text picture the assistant gets of a frame. */
export const SDK_SCREENSHOT_COLUMNS = 96;

/** Layout of the screen shown in place of an app that reported an error. */
const ERROR_SCREEN = { margin: 20, titleHeight: 44, lineHeight: 26, hintHeight: 28, maxLines: 10 } as const;
const ERROR_TITLE_FONT = 2;
const ERROR_BODY_FONT = 1;
const ERROR_HINT = "double tap to close";

/** The most lines one wrapText call returns; the rest of the text is dropped. */
export const SDK_WRAP_MAX_LINES = 400;

/** Limits on the model call. Keep in sync with AI in sdk/shim.ts and the text in sdk/guide.ts. */
export const SDK_AI_MAX_PROMPT_LENGTH = 8000;
export const SDK_AI_MAX_SYSTEM_LENGTH = 2000;
export const SDK_AI_DEFAULT_MAX_TOKENS = 512;
export const SDK_AI_MAX_TOKENS = 1024;
/** At most this many model calls per app in any window of SDK_AI_RATE_WINDOW_MS. */
export const SDK_AI_RATE_LIMIT = 10;
export const SDK_AI_RATE_WINDOW_MS = 60000;

export type SdkModelRequest = {
  prompt: string;
  /** Instructions for the model; empty for none. */
  system: string;
  maxTokens: number;
};

/** Events the host pushes to the page. Keep in sync with the listeners in sdk/shim.ts. */
export const SDK_HOST_EVENT = {
  input: "input",
  resize: "resize",
  key: "key",
  /** A caption line (apps/evenhub/captions.ts CaptionLine). */
  caption: "caption",
} as const;

/** Input event numbers an app receives. Keep in sync with EVENT in sdk/shim.ts. */
export const SDK_INPUT = {
  tap: 0,
  previous: 1,
  next: 2,
  doubleTap: 3,
  longPress: 9,
  holdEnd: 12,
  /** Only for an app that asked for four-way input (SDK_METHOD.setDirectional). */
  left: 13,
  right: 14,
} as const;

/** The canvas an app is told about before its window has been painted once. */
const DEFAULT_CANVAS = { width: 576, height: 452 } as const;

export type SdkHostDeps = {
  requestRender: () => void;
  /** Give the window the tall app area instead of the stock 576x288 band. */
  setTallCanvas: (tall: boolean) => void;
  /** Push an event to the page's SDK script. */
  pushEvent: (name: string, data: unknown) => void;
  /** Add a line to this app's log (sdk/log-store.ts). */
  record: (level: SdkLogLevel, text: string) => void;
  /** Close the app's window. */
  closeApp: () => void;
  /** The app's name, for the error screen. */
  appName: string;
  /** Show a short notice over whatever is on the glasses. */
  showNotice: (text: string) => void;
  /** Open another installed one-file app by its title. Returns whether one was found. */
  openApp: (title: string) => boolean;
  /** Have the window take (or stop taking) hardware-keyboard keys for the app. */
  setAcceptsKeys: (accept: boolean) => void;
  /** Whether the app's manifest declares this permission. */
  declares: (permission: string) => boolean;
  /** Bring the app's own page up on the phone, where the wearer can act on it. */
  showOnPhone: () => void;
  /**
   * Start live captions from Faceclaw's own speech engine, each line going to
   * `onLine`. Returns null once listening is asked for, or the reason it cannot be.
   */
  startCaptions: (onLine: (line: CaptionLine) => void) => string | null;
  stopCaptions: () => void;
  fonts: SdkCanvasFonts;
  /** Ask the user's configured model. Rejects with a message fit for the app. */
  askModel: (request: SdkModelRequest) => Promise<string>;
  /** Ask the wearer, once, whether this app may use their model. */
  confirmModelUse: () => Promise<boolean>;
  /** Play a buzzer message (ui/sound-effects.ts) as the robot voice, a guide or an alert ("notification"), if the glasses are free for it. */
  playSound: (kind: "voice" | "guide" | "notification", payload: Uint8Array) => void;
  phoneData: SdkPhoneData;
  phoneActions: SdkPhoneActions;
  /** Whether the manifest's network permission lets the app reach this host. */
  mayReach: (host: string) => boolean;
  now: () => number;
};

/** A whole number from 1 to `most` the app asked for, or `fallback` when it named none. */
function count(asked: unknown, fallback: number, most: number): number {
  return typeof asked === "number" && asked >= 1 ? Math.min(most, Math.floor(asked)) : fallback;
}

export class SdkHost {
  private started = false;
  private frame: SdkFrame = [];
  private canvas: { width: number; height: number } = { ...DEFAULT_CANVAS };
  private reportedSkips = 0;
  /** The wearer's answer to the model prompt for this run of the app; null until asked. */
  private modelUse: Promise<boolean> | null = null;
  private modelCallTimes: number[] = [];
  /** The error the app last reported and has not drawn over since; shown instead of its frame. */
  private error: string | null = null;
  private frames = 0;
  private lastNoticeAt = -Infinity;
  private lastLinkAt = -Infinity;
  private lastEvenAt = -Infinity;
  /** The app asked for left and right as their own events instead of back and select. */
  private directional = false;
  /** The app listens for hardware-keyboard keys. */
  private keys = false;
  /** The guide that is beeping, with the number the page knows it by. One at a time: the glasses have one buzzer. */
  private guide: { id: unknown; voice: GuideVoice } | null = null;

  constructor(private readonly deps: SdkHostDeps) {}

  /** The app is gone: end what would go on by itself. */
  dispose(): void {
    this.stopGuide();
  }

  private stopGuide(): void {
    this.guide?.voice.stop();
    this.guide = null;
  }

  /** Whether the app has taken over the window with the SDK canvas. */
  get active(): boolean {
    return this.started;
  }

  /**
   * One call from the page. Throws, or returns a promise that rejects, for an
   * unknown method, a malformed frame or a refused request.
   */
  call(method: string, params: readonly unknown[]): unknown {
    switch (method) {
      case SDK_METHOD.aiAsk:
        return this.aiAsk(params[0]);
      case SDK_METHOD.wrapText: {
        const [text, fontIndex, width] = params;
        if (typeof text !== "string" || text.length > SDK_MAX_TEXT_LENGTH * SDK_MAX_TEXT_OPS) throw new Error("wrapText: text is missing or too long");
        if (typeof fontIndex !== "number" || !Number.isInteger(fontIndex) || fontIndex < 0 || fontIndex >= SDK_FONT_SIZES.length) {
          throw new Error("wrapText: unknown font");
        }
        if (typeof width !== "number" || !(width >= 1)) throw new Error("wrapText: width must be 1 or more");
        return this.deps.fonts(fontIndex).wrap(text, Math.floor(width)).slice(0, SDK_WRAP_MAX_LINES);
      }
      case SDK_METHOD.log: {
        const [level, text] = params;
        if (isSdkLogLevel(level) && typeof text === "string") this.deps.record(level, text);
        return null;
      }
      case SDK_METHOD.notify: {
        const text = typeof params[0] === "string" ? params[0].trim() : "";
        if (!text) throw new Error("notify needs text");
        if (text.length > SDK_NOTIFY_MAX_LENGTH) throw new Error(`notify: the text is over ${SDK_NOTIFY_MAX_LENGTH} characters`);
        const now = this.deps.now();
        if (now - this.lastNoticeAt < SDK_NOTIFY_MIN_INTERVAL_MS) {
          throw new Error(`notify: at most one notice every ${SDK_NOTIFY_MIN_INTERVAL_MS / 1000} seconds`);
        }
        this.lastNoticeAt = now;
        this.deps.showNotice(`${this.deps.appName}: ${text}`);
        return true;
      }
      case SDK_METHOD.soundSay: {
        const mood = params[0];
        if (!MOODS.includes(mood as Mood)) throw new Error(`sound.say: no mood "${String(mood)}"; there are ${MOODS.join(", ")}`);
        this.deps.playSound("voice", buildSoundSequencePayload(moodSteps(mood as Mood)));
        return null;
      }
      case SDK_METHOD.soundSignal: {
        const signal = params[0];
        if (!isSignal(signal)) throw new Error(`sound.signal: no signal "${String(signal)}"; there are ${SIGNALS.join(", ")}`);
        this.deps.playSound(signalKind(signal), buildSoundSequencePayload(signalSteps(signal)));
        return null;
      }
      case SDK_METHOD.guideStart: {
        const [id, kind] = params;
        if (!GUIDE_KINDS.includes(kind as GuideKind)) throw new Error(`sound.guide: no guide "${String(kind)}"; there are ${GUIDE_KINDS.join(", ")}`);
        this.stopGuide();
        this.guide = { id, voice: new GuideVoice(kind as GuideKind, (steps) => this.deps.playSound("guide", buildSoundSequencePayload(steps))) };
        return null;
      }
      case SDK_METHOD.guideSet: {
        const [id, reading] = params;
        if (this.guide?.id === id) this.guide?.voice.set(typeof reading === "number" && Number.isFinite(reading) ? reading : null);
        return null;
      }
      case SDK_METHOD.guideStop:
        if (this.guide?.id === params[0]) this.stopGuide();
        return null;
      case SDK_METHOD.openApp: {
        const title = typeof params[0] === "string" ? params[0].trim() : "";
        if (!title) throw new Error("openApp needs an app title");
        if (!this.deps.openApp(title)) throw new Error(`openApp: no installed app titled "${title}"`);
        return true;
      }
      case SDK_METHOD.evenMoves:
        return [...(companionMoves()?.names() ?? [])];
      case SDK_METHOD.evenDo: {
        const mover = companionMoves();
        const name = typeof params[0] === "string" ? params[0].trim() : "";
        if (mover && !mover.names().includes(name)) throw new Error(`even.do: no move "${name}"; there are ${mover.names().join(", ")}`);
        const now = this.deps.now();
        if (now - this.lastEvenAt < SDK_EVEN_MIN_INTERVAL_MS) return false;
        this.lastEvenAt = now;
        return mover ? mover.perform(name) : false;
      }
      case SDK_METHOD.evenBox: {
        const [kind, box, by, edge] = params;
        if (!SDK_EVEN_BOX_KINDS.includes(kind as CompanionBoxKind)) throw new Error(`even: no such thing as "${String(kind)}"; there are ${SDK_EVEN_BOX_KINDS.join(", ")}`);
        const b = (typeof box === "object" && box !== null ? box : {}) as Record<string, unknown>;
        const [x, y, w, h] = [b.x, b.y, b.w, b.h];
        if (![x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n))) throw new Error(`even.${String(kind)} needs a box { x, y, w, h }`);
        const [bx, by0, bw, bh] = [x, y, w, h] as number[];
        if (bw! <= 0 || bh! <= 0 || bx! < 0 || by0! < 0 || bx! + bw! > this.canvas.width || by0! + bh! > this.canvas.height) throw new Error(`even.${String(kind)}: the box is not inside the app's screen`);
        const how = by == null ? "" : String(by), where = edge == null ? "" : String(edge);
        if (how && !(SDK_EVEN_BY as readonly string[]).includes(how)) throw new Error(`even.${String(kind)}: no way "${how}"; there are ${SDK_EVEN_BY.join(", ")}`);
        if (where && !(SDK_EVEN_EDGES as readonly string[]).includes(where)) throw new Error(`even.${String(kind)}: no edge "${where}"; there are ${SDK_EVEN_EDGES.join(", ")}`);
        const mover = companionMoves();
        const now = this.deps.now();
        if (now - this.lastEvenAt < SDK_EVEN_MIN_INTERVAL_MS) return false;
        this.lastEvenAt = now;
        return mover?.withBox ? mover.withBox(kind as CompanionBoxKind, { x: bx!, y: by0!, w: bw!, h: bh! }, how, where) : false;
      }
      case SDK_METHOD.setDirectional:
        this.directional = params[0] === true;
        return null;
      case SDK_METHOD.setKeys:
        this.keys = params[0] === true;
        this.deps.setAcceptsKeys(this.keys);
        return null;
      case SDK_METHOD.photoRequest:
        // The photo itself is chosen in the page (sdk/shim.ts); the host only gates it and puts the page in front of the wearer.
        if (!this.deps.declares(SDK_PHOTO_PERMISSION)) {
          throw new Error(`a photo needs { "name": "${SDK_PHOTO_PERMISSION}" } in the manifest permissions`);
        }
        this.deps.showOnPhone();
        return true;
      case SDK_METHOD.captionsStart: {
        if (!SDK_CAPTIONS_PERMISSIONS.some((permission) => this.deps.declares(permission))) {
          throw new Error(`captions need { "name": "${SDK_CAPTIONS_PERMISSIONS[0]}" } in the manifest permissions`);
        }
        const refusal = this.deps.startCaptions((line) => this.deps.pushEvent(SDK_HOST_EVENT.caption, line));
        if (refusal) throw new Error(refusal);
        return true;
      }
      case SDK_METHOD.captionsStop:
        this.deps.stopCaptions();
        return true;
      case SDK_METHOD.weatherGet:
        this.needs(SDK_WEATHER_PERMISSION, "the weather");
        return this.deps.phoneData.weather();
      case SDK_METHOD.calendarUpcoming: {
        this.needs(SDK_CALENDAR_PERMISSION, "the calendar");
        const options = typeof params[0] === "object" && params[0] !== null ? (params[0] as Record<string, unknown>) : {};
        return this.deps.phoneData.calendar(
          count(options.max, SDK_CALENDAR_DEFAULT_EVENTS, SDK_CALENDAR_MAX_EVENTS), count(options.days, SDK_CALENDAR_DEFAULT_DAYS, SDK_CALENDAR_MAX_DAYS));
      }
      case SDK_METHOD.notificationsList:
        this.needs(SDK_NOTIFICATIONS_PERMISSION, "notifications");
        return this.deps.phoneData.notifications(count(params[0], SDK_NOTIFICATIONS_DEFAULT, SDK_NOTIFICATIONS_MAX));
      case SDK_METHOD.mediaNow:
        this.needs(SDK_MEDIA_PERMISSION, "the music player");
        return this.deps.phoneData.media();
      case SDK_METHOD.mediaCommand: {
        this.needs(SDK_MEDIA_PERMISSION, "the music player");
        const command = SDK_MEDIA_COMMANDS.find((known) => known === params[0]);
        if (!command) throw new Error(`media: unknown command; use one of ${SDK_MEDIA_COMMANDS.join(", ")}`);
        return this.deps.phoneData.mediaCommand(command).then(() => true);
      }
      case SDK_METHOD.translate:
        return this.translate(params[0], params[1]);
      case SDK_METHOD.openUrl: {
        const url = typeof params[0] === "string" ? params[0].trim() : "";
        if (!WEB_ADDRESS_PATTERN.test(url)) throw new Error("openUrl needs an address that starts with http:// or https://");
        this.needs(SDK_OPEN_URL_PERMISSION, "opening a link");
        let host: string;
        try { host = new URL(url).host; } catch { throw new Error("openUrl: the address is not a valid one"); }
        if (!this.deps.mayReach(host)) throw new Error(`openUrl: ${host} is not in the network permission's whitelist`);
        const now = this.deps.now();
        if (now - this.lastLinkAt < SDK_OPEN_URL_MIN_INTERVAL_MS) throw new Error(`openUrl: at most one link every ${SDK_OPEN_URL_MIN_INTERVAL_MS / 1000} seconds`);
        this.lastLinkAt = now;
        if (!this.deps.phoneActions.openUrl(url)) throw new Error("openUrl: the phone could not open the address");
        return true;
      }
      case SDK_METHOD.scan:
        this.needs(SDK_SCAN_PERMISSION, "scanning a code");
        return this.deps.phoneActions.scanCode();
      case SDK_METHOD.fileSave: {
        this.needs(SDK_FILES_PERMISSION, "saving a file");
        const [name, text] = params;
        if (typeof name !== "string" || !SDK_FILE_NAME_PATTERN.test(name)) throw new Error("files.save: the name must be plain and end in .txt, .md, .json or .csv");
        if (typeof text !== "string") throw new Error("files.save needs text");
        if (text.length > SDK_FILE_MAX_LENGTH) throw new Error(`files.save: the text is over ${SDK_FILE_MAX_LENGTH} characters`);
        // The app's name goes first, so an app cannot write over a file that is not its own.
        const saved = this.deps.phoneActions.saveFile(`${this.deps.appName} ${name}`, text);
        if (saved === null) throw new Error("files.save: the phone could not write the file");
        return saved;
      }
      case SDK_METHOD.filePickRequest:
        // The file itself is chosen and read in the page (sdk/shim.ts); the host only gates it and puts the page in front of the wearer.
        this.needs(SDK_FILES_PERMISSION, "choosing a file");
        this.deps.showOnPhone();
        return true;
      case SDK_METHOD.error:
        this.reportError(typeof params[0] === "string" ? params[0] : "unknown error");
        return null;
      case SDK_METHOD.start:
        this.started = true;
        this.deps.setTallCanvas(true);
        this.deps.requestRender();
        return { apiVersion: SDK_API_VERSION, width: this.canvas.width, height: this.canvas.height };
      case SDK_METHOD.present: {
        if (!this.started) throw new Error("present before start");
        const frame = parseSdkFrame(params[0]);
        if (!frame) throw new Error("present: the frame is not a list of operations");
        this.frame = frame;
        this.frames++;
        // An app that draws again has recovered; its error stays in the log.
        this.error = null;
        this.deps.requestRender();
        return null;
      }
      default:
        throw new Error(`unknown SDK method ${method}`);
    }
  }

  /** Refuse a call whose manifest permission the app did not declare. */
  private needs(permission: string, what: string): void {
    if (!this.deps.declares(permission)) throw new Error(`${what} needs { "name": "${permission}" } in the manifest permissions`);
  }

  private async aiAsk(raw: unknown): Promise<string> {
    const request = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
    const prompt = typeof request.prompt === "string" ? request.prompt : "";
    const system = typeof request.system === "string" ? request.system : "";
    if (!prompt.trim()) throw new Error("ai.ask needs a prompt");
    if (prompt.length > SDK_AI_MAX_PROMPT_LENGTH) throw new Error(`ai.ask: the prompt is over ${SDK_AI_MAX_PROMPT_LENGTH} characters`);
    if (system.length > SDK_AI_MAX_SYSTEM_LENGTH) throw new Error(`ai.ask: the system text is over ${SDK_AI_MAX_SYSTEM_LENGTH} characters`);
    const asked = typeof request.maxTokens === "number" && request.maxTokens > 0 ? Math.floor(request.maxTokens) : SDK_AI_DEFAULT_MAX_TOKENS;
    const maxTokens = Math.min(SDK_AI_MAX_TOKENS, asked);

    await this.useModel("ai.ask");
    return this.deps.askModel({ prompt, system, maxTokens });
  }

  /** A translation is a model call too: the same question to the wearer, and the same limit. */
  private async translate(rawText: unknown, rawOptions: unknown): Promise<string> {
    const text = typeof rawText === "string" ? rawText : "";
    const options = typeof rawOptions === "object" && rawOptions !== null ? (rawOptions as Record<string, unknown>) : {};
    const language = typeof options.from === "string" ? options.from.trim() : "";
    if (!text.trim()) throw new Error("translate needs text");
    if (text.length > SDK_TRANSLATE_MAX_LENGTH) throw new Error(`translate: the text is over ${SDK_TRANSLATE_MAX_LENGTH} characters`);
    if (language.length > SDK_TRANSLATE_MAX_LANGUAGE_LENGTH) throw new Error("translate: the language name is too long");
    await this.useModel("translate");
    return this.deps.phoneActions.translate(text, language);
  }

  /** Ask the wearer once per run, then count the call against the per-minute limit. `what` names the call in the refusal. */
  private async useModel(what: string): Promise<void> {
    this.modelUse ??= this.deps.confirmModelUse();
    if (!(await this.modelUse)) throw new Error(`${what}: the wearer did not allow this app to use the language model`);
    const now = this.deps.now();
    this.modelCallTimes = this.modelCallTimes.filter((time) => now - time < SDK_AI_RATE_WINDOW_MS);
    if (this.modelCallTimes.length >= SDK_AI_RATE_LIMIT) {
      throw new Error(`${what}: more than ${SDK_AI_RATE_LIMIT} calls in a minute; wait and try again`);
    }
    this.modelCallTimes.push(now);
  }

  paint(size: { width: number; height: number }): GrayImage {
    if (size.width !== this.canvas.width || size.height !== this.canvas.height) {
      this.canvas = { width: size.width, height: size.height };
      this.deps.pushEvent(SDK_HOST_EVENT.resize, this.canvas);
    }
    if (this.error !== null) {
      return paintSdkFrame(this.errorFrame(this.error, size), size, this.deps.fonts).image;
    }
    const { image, skipped } = paintSdkFrame(this.frame, size, this.deps.fonts);
    // Said once per change in count, so a frame repainted many times does not flood the log.
    if (skipped !== this.reportedSkips) {
      this.reportedSkips = skipped;
      if (skipped > 0) this.deps.record("warn", `${skipped} drawing call(s) skipped: malformed or over a per-frame limit`);
    }
    return image;
  }

  /** Log an error and show it on the glasses until the app draws again. */
  reportError(message: string): void {
    this.deps.record("error", message);
    this.error = message;
    // An app that failed before start() still needs a window to show the error in.
    if (!this.started) {
      this.started = true;
      this.deps.setTallCanvas(true);
    }
    this.deps.requestRender();
  }

  private errorFrame(message: string, size: { width: number; height: number }): SdkFrame {
    const { margin, titleHeight, lineHeight, hintHeight, maxLines } = ERROR_SCREEN;
    const width = Math.max(1, size.width - 2 * margin);
    const room = Math.floor((size.height - 2 * margin - titleHeight - hintHeight) / lineHeight);
    const lines = this.deps.fonts(ERROR_BODY_FONT).wrap(message, width).slice(0, Math.max(1, Math.min(maxLines, room)));
    return [
      [SDK_OP.text, margin, margin, width, titleHeight, 15, ERROR_TITLE_FONT, 0, 0, `${this.deps.appName}: error`],
      [SDK_OP.line, margin, margin + titleHeight - 6, size.width - margin, margin + titleHeight - 6, 1, 6],
      [SDK_OP.text, margin, margin + titleHeight, width, lines.length * lineHeight, 12, ERROR_BODY_FONT, 0, lineHeight, lines.join("\n")],
      [SDK_OP.text, margin, size.height - margin - hintHeight, width, hintHeight, 7, ERROR_BODY_FONT, 0, 0, ERROR_HINT],
    ];
  }

  /** What an outside observer (the assistant tools) can know about the app right now. */
  state(): { canvas: { width: number; height: number }; frames: number; error: string | null } {
    return { canvas: { ...this.canvas }, frames: this.frames, error: this.error };
  }

  /** A text picture of what is on the app's canvas now; null before anything was painted. */
  screenshotText(): string | null {
    const image = paintSdkFrame(this.error !== null ? this.errorFrame(this.error, this.canvas) : this.frame, this.canvas, this.deps.fonts).image;
    return this.frames === 0 && this.error === null ? null : renderTextArt(image, SDK_SCREENSHOT_COLUMNS);
  }

  /** The app's latest frame as sent, for the offline checker (scripts/validate-sdk-app.mjs) to count skipped calls in. */
  frameForValidation(): SdkFrame {
    return this.frame;
  }

  /** Deliver one of the SDK_INPUT numbers as if the wearer had made the gesture. */
  injectInput(number: number): boolean {
    if (!this.started || !(Object.values(SDK_INPUT) as number[]).includes(number)) return false;
    this.deps.pushEvent(SDK_HOST_EVENT.input, { event: number, source: SDK_ASSISTANT_INPUT_SOURCE });
    return true;
  }

  /** Whether swipes should reach handleGesture as swipes; otherwise the window turns left and right into back and select first. */
  get wantsDirectional(): boolean {
    return this.started && this.directional && this.error === null;
  }

  /** Deliver a hardware-keyboard key to an app that listens for keys. */
  handleKey(event: KeyEvent): void {
    if (!this.started || !this.keys) return;
    this.deps.pushEvent(SDK_HOST_EVENT.key, {
      key: event.key,
      code: event.code,
      down: event.phase === "down",
      repeat: event.repeat,
      text: event.text ?? "",
      shift: event.modifiers.shift,
      ctrl: event.modifiers.ctrl,
      alt: event.modifiers.alt,
      meta: event.modifiers.meta,
    });
  }

  /** Deliver a gesture to the app. Returns whether the SDK took it. */
  handleGesture(event: InputEvent): boolean {
    if (!this.started) return false;
    // The way out of an error screen, whether or not the app claims double tap.
    if (this.error !== null && event.type === "double-click") {
      this.deps.closeApp();
      return true;
    }
    const number = inputNumber(event);
    if (number !== null) {
      this.deps.pushEvent(SDK_HOST_EVENT.input, { event: number, source: "source" in event ? event.source ?? null : null });
    }
    return true;
  }
}

function inputNumber(event: InputEvent): number | null {
  switch (event.type) {
    case "click":
      return SDK_INPUT.tap;
    case "scroll-up":
    case "swipe-up":
      return SDK_INPUT.previous;
    case "scroll-down":
    case "swipe-down":
      return SDK_INPUT.next;
    case "swipe-left":
      return SDK_INPUT.left;
    case "swipe-right":
      return SDK_INPUT.right;
    case "double-click":
      return SDK_INPUT.doubleTap;
    case "long-press":
    case "short-then-long-press":
      return SDK_INPUT.longPress;
    case "long-press-release":
      return SDK_INPUT.holdEnd;
    default:
      return null;
  }
}
