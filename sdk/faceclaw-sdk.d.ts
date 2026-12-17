/**
 * Types for `window.faceclawSdk`, the Faceclaw app SDK (version 1).
 * For editor help only: an app is still one plain HTML file. Reference in a
 * script with `/// <reference path="faceclaw-sdk.d.ts" />` or copy the file
 * beside your app. The behaviour is described in sdk/README.md; the source
 * of truth is app/apps/evenhub/sdk/shim.ts, and a test keeps this file's
 * member list in step with it.
 */

/** A gray level: 0 is off, 15 is brightest. */
type FaceclawGray = number;

interface FaceclawCanvas {
  readonly width: number;
  readonly height: number;
}

type FaceclawInputSource = "ring" | "left-arm" | "right-arm" | "watch" | "assistant" | "keyboard" | null;

/** One key going down or up on a keyboard paired with the glasses. */
/** A picture ready for bitmap4(x, y, width, height, pixels). */
interface FaceclawPhoto {
  width: number;
  height: number;
  pixels: Uint8Array;
}

/** The weather where the phone is, from `sdk.weather.get()`. Temperatures are Fahrenheit. */
interface FaceclawWeather {
  place: string;
  temperatureF: number | null;
  description: string;
  /** A coarse sky name: "clear", "partly-cloudy", "cloudy", "fog", "wind", "drizzle", "showers", "rain", "thunderstorm", "snow" or "sleet"; null when unknown. */
  condition: string | null;
  humidityPercent: number | null;
  windSpeedMph: number | null;
  windDirection: string;
  daytime: boolean;
  /** When the phone last got this, as a Date.now() value. */
  updatedMs: number | null;
  /** The periods after now, soonest first. */
  forecast: { name: string; startMs: number; temperatureF: number | null; description: string; condition: string | null; precipitationPercent: number | null; daytime: boolean }[];
}

/** One coming event, from `sdk.calendar.upcoming()`. Times are Date.now() values. */
interface FaceclawCalendarEvent {
  title: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  location: string;
  /** The name of the calendar it is in. */
  calendar: string;
}

/** One of the phone's notifications, from `sdk.notifications.list()`. */
interface FaceclawNotification {
  app: string;
  title: string;
  text: string;
  postedMs: number;
}

/** The phone's music player, from `sdk.media.now()`. With `available` false no player is open and the rest is empty. */
interface FaceclawMedia {
  available: boolean;
  app: string;
  /** "playing", "paused", "buffering", "stopped", "idle" or "unknown". */
  state: string;
  title: string;
  artist: string;
  album: string;
  /** Milliseconds, or -1 when the player does not say. */
  positionMs: number;
  durationMs: number;
}

/** One change to the phrase being spoken, from `sdk.captions`. */
interface FaceclawCaptionLine {
  /** The whole phrase so far. It replaces the line before until `final` is true. */
  text: string;
  final: boolean;
  /** A guess from loudness: the wearer's own voice is the loud one. null when the phone cannot tell. */
  speaker: "wearer" | "other" | null;
  /** Mean loudness of the phrase, 0 to 1; null on a phone that reports none. */
  loudness: number | null;
  /** The speech engine heard a pause after this phrase. */
  pauseAfter: boolean;
}

/** A position from the phone. A value the phone did not report is null: speed and heading when standing still, and always on get(). */
interface FaceclawLocationFix {
  latitude: number;
  longitude: number;
  /** Meters. */
  accuracy: number | null;
  /** Meters per second. */
  speed: number | null;
  /** Degrees clockwise from north, the direction of travel. */
  heading: number | null;
  /** When it was taken, in milliseconds on the phone's clock. */
  time: number | null;
}

interface FaceclawKeyEvent {
  /** The key with the layout applied: "a", "A", "Enter", "ArrowUp". */
  key: string;
  /** The physical key: "KeyA". */
  code: string;
  down: boolean;
  /** A held key repeating. */
  repeat: boolean;
  /** What the press types; empty for releases and keys that type nothing. */
  text: string;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
}

interface FaceclawAppDefinition {
  /** Called once, after the canvas is ready. */
  init?(canvas: FaceclawCanvas): void;
  /** Called every interval (40 ms unless changed) with the milliseconds since the last call. */
  render?(elapsedMs: number): void;
  /** Called for each gesture with one of `sdk.EVENT`. */
  event?(event: number, source: FaceclawInputSource): void;
  /** Called when the page is going away. */
  stop?(): void;
}

interface FaceclawMicFrame {
  /** Signed 16-bit mono samples at `sampleRate`. */
  samples: Int16Array;
  sampleRate: number;
  channels: number;
  /** Position of the first sample since capture started; a jump means dropped audio. */
  sampleOffset: number;
}

interface FaceclawAssistantTool {
  name: string;
  description: string;
  /** JSON Schema for the arguments; an object schema. */
  parameters?: Record<string, unknown>;
  /** "foreground" (default) or "open". */
  availability?: "foreground" | "open";
  handler(args: any): unknown;
}

/** A row of `sdk.ui.list`: plain text, or a label with a short detail shown at the right. */
type FaceclawListItem = string | { label: string; detail?: string | number };

interface FaceclawListScreen {
  items: FaceclawListItem[];
  selected: number;
  /** Replace the rows, keeping or setting the selection. */
  setItems(items: FaceclawListItem[], selected?: number): void;
}

interface FaceclawReaderScreen {
  /** Replace the text; it is wrapped to the window and shown from the top. */
  setText(text: string): Promise<void>;
}

interface FaceclawProgressScreen {
  /** `value` runs from 0 to 1. */
  set(value: number, message?: string): void;
  close(): void;
}

/**
 * Ready-made screens. One that is showing takes drawing and input until it
 * is closed: previous and next move, tap chooses, double tap goes back.
 */
interface FaceclawUi {
  /** Whether a ready-made screen is showing. */
  active(): boolean;
  /** Close the top screen. */
  close(): void;
  closeAll(): void;
  /** Called when the last screen closes: redraw your own screen here. */
  onIdle(listener: () => void): () => void;
  redraw(): void;
  list(options: {
    title?: string;
    items: FaceclawListItem[];
    selected?: number;
    /** Shown when there are no rows. */
    empty?: string;
    onSelect?(index: number, item: FaceclawListItem): void;
    /** Replaces the default double tap action, which closes the list. */
    onBack?(): void;
  }): FaceclawListScreen;
  confirm(options: { title?: string; message: string; yes?: string; no?: string; defaultYes?: boolean; onYes?(): void; onNo?(): void }): unknown;
  reader(options: { title?: string; text?: string; loading?: string; onBack?(): void }): FaceclawReaderScreen;
  progress(options: { title?: string; message?: string; value?: number; onBack?(): void }): FaceclawProgressScreen;
}

interface FaceclawDeviceStatus {
  /** Whether the phone is connected to the glasses. */
  connected: boolean;
  worn: boolean | null;
  /** Percent, 0 to 100. */
  battery: number | null;
  charging: boolean;
}

type FaceclawSignal = "yes" | "no" | "attention" | "needs-input" | "waiting" | "alert";
type FaceclawMood = "listening" | "thinking" | "working" | "done" | "unsure" | "error" | "happy" | "sad" | "sleepy" | "surprised";

/** A box on the app's own screen, in its canvas pixels. */
interface FaceclawBox { x: number; y: number; w: number; h: number }

interface FaceclawSdk {
  readonly apiVersion: number;
  readonly EVENT: { readonly TAP: 0; readonly PREVIOUS: 1; readonly NEXT: 2; readonly DOUBLE_TAP: 3; readonly LONG_PRESS: 9; readonly HOLD_END: 12; readonly LEFT: 13; readonly RIGHT: 14 };
  /**
   * Text sizes: BODY 24, SMALL 18, LARGE 32 and TITLE 40 pixels, then Halo's
   * CAPTION 14 (a label, a hint line) and READOUT 72 (the one big value).
   */
  readonly FONTS: { readonly BODY: 0; readonly SMALL: 1; readonly LARGE: 2; readonly TITLE: 3; readonly CAPTION: 4; readonly READOUT: 5 };
  readonly ALIGN: { readonly LEFT: 0; readonly CENTER: 1; readonly RIGHT: 2 };
  readonly LIMITS: { readonly ops: number; readonly textOps: number; readonly imageOps: number; readonly imagePixels: number; readonly textLength: number };
  /** The app's drawing area. Updated when the window is resized. */
  readonly canvas: FaceclawCanvas;

  /** Ready the canvas without a loop. `run()` does this for you. */
  start(): Promise<FaceclawCanvas>;
  /** Start the app: readies the canvas, calls `init`, then `render` on the interval. Call once. */
  run(definition: FaceclawAppDefinition): Promise<FaceclawCanvas>;
  /** Milliseconds between `render` calls: 20 to 60000, or 0 for none. Returns the value applied. */
  setInterval(ms: number): number;
  onEvent(listener: (event: number, source: FaceclawInputSource) => void): () => void;
  onResize(listener: (canvas: FaceclawCanvas) => void): () => void;

  /** Begin a frame. Everything drawn until `present()` replaces the previous frame. */
  begin(): void;
  /** Show the frame. An unchanged frame is not sent. */
  present(): void;
  /** Each drawing call returns false when it did not fit the frame's limits. */
  line(x0: number, y0: number, x1: number, y1: number, width: number, gray: FaceclawGray): boolean;
  fillRect(x: number, y: number, w: number, h: number, gray: FaceclawGray): boolean;
  strokeRect(x: number, y: number, w: number, h: number, line: number, gray: FaceclawGray): boolean;
  fillRoundRect(x: number, y: number, w: number, h: number, radius: number, gray: FaceclawGray): boolean;
  strokeRoundRect(x: number, y: number, w: number, h: number, radius: number, line: number, gray: FaceclawGray): boolean;
  fillCircle(cx: number, cy: number, radius: number, gray: FaceclawGray): boolean;
  strokeCircle(cx: number, cy: number, radius: number, line: number, gray: FaceclawGray): boolean;
  fillTriangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, gray: FaceclawGray): boolean;
  /** Text clipped to its box. Lines split at "\n"; `lineSpacing` 0 uses the font's own. */
  text(x: number, y: number, w: number, h: number, gray: FaceclawGray, font: number, align: number, lineSpacing: number, text: string): boolean;
  /**
   * Halo's selection, as Faceclaw's own lists show it: what is already drawn
   * in the box turns dark on a bright pill. Draw the row's text first, then
   * this over it. `radius` defaults to half the height (fully round).
   */
  highlight(x: number, y: number, w: number, h: number, radius?: number): boolean;
  /**
   * The little creature the assistant shows, in a `size` by `size` square
   * (24 to 200). It moves only while you redraw, in steps of 200 ms: for as
   * long as it is "thinking" or "working", and until it comes to rest in the
   * other moods. `mood` defaults to "resting".
   */
  companion(x: number, y: number, size: number, mood?: FaceclawMood | "resting"): boolean;
  /** 16-level image: rows of ceil(w / 2) bytes, left pixel in the high half; level 15 is see-through. */
  bitmap4(x: number, y: number, w: number, h: number, pixels: ArrayLike<number>): boolean;
  /** One-colour mask up to 64 x 64: rows of ceil(w / 8) bytes, highest bit first. */
  bitmap1(x: number, y: number, w: number, h: number, mask: ArrayLike<number>, gray: FaceclawGray): boolean;
  /** The lines of `text` that fit `width` in `font`, at most 400. */
  wrapText(text: string, font: number, width: number): Promise<string[]>;

  readonly store: {
    /** The saved string, or null. */
    get(key: string): Promise<string | null>;
    set(key: string, value: string | number): Promise<true>;
    remove(key: string): Promise<true>;
  };
  readonly mic: {
    /** Needs the g2-microphone permission. */
    start(): Promise<{ sampleRate: number; channels: number; format: "s16le" }>;
    stop(): Promise<{ ok: true }>;
    onFrames(listener: (frame: FaceclawMicFrame) => void): () => void;
  };
  readonly voice: {
    /** Opens voice input and resolves with what the wearer said. */
    dictate(): Promise<string>;
  };
  readonly ai: {
    readonly LIMITS: { readonly promptLength: number; readonly systemLength: number; readonly maxTokens: number };
    /** One answer from the wearer's own language model. The wearer is asked once per run to allow it. */
    ask(prompt: string, options?: { system?: string; maxTokens?: number }): Promise<string>;
  };
  input: {
    /** Left and right arrive as EVENT.LEFT and EVENT.RIGHT instead of back and select. */
    directional(on: boolean): Promise<null>;
    /** Keys from a paired keyboard. While any listener is set the keyboard no longer navigates the app. Returns a function that stops it. */
    onKey(listener: (event: FaceclawKeyEvent) => void): () => void;
    /** Text typed or spoken into the app from the phone, the watch or the voice dialog. Returns a function that stops it. */
    onText(listener: (text: string, submit: boolean) => void): () => void;
  };
  /** Actions the voice assistant can run in this app. Replaces the previous list. */
  tools(list: FaceclawAssistantTool[]): void;
  /** Live text of what is said, from Faceclaw's own speech engine. Needs a microphone permission in the manifest. Test `sdk.supports("captions")` first. */
  captions: {
    /** Start listening. Rejects without the permission, or where the window cannot listen. While it runs, `sdk.mic` hears nothing. */
    start(): Promise<true>;
    stop(): Promise<true>;
    onLine(listener: (line: FaceclawCaptionLine) => void): () => void;
  };
  /** The weather where the phone is, as Faceclaw's Weather app has it. Needs the `location` permission. Test `sdk.supports("weather")` first. */
  weather: {
    /** Rejects without the permission, when the wearer has not allowed the position, or when the weather service cannot be reached. */
    get(): Promise<FaceclawWeather>;
  };
  /** The phone's calendar. Needs the `calendar` permission. Test `sdk.supports("calendar")` first. */
  calendar: {
    /** Coming events, soonest first: 10 over 7 days unless given, at most 50 over 14 days. Rejects without the permission or when the phone refuses the calendar. */
    upcoming(options?: { max?: number; days?: number }): Promise<FaceclawCalendarEvent[]>;
  };
  /** The phone's notifications, newest first. Needs the `notifications` permission. Test `sdk.supports("notifications")` first. */
  notifications: {
    /** 20 unless given, at most 50. Apps the wearer keeps off the glasses are left out. */
    list(max?: number): Promise<FaceclawNotification[]>;
  };
  /** The phone's music player. Needs the `media` permission. Test `sdk.supports("media")` first. */
  media: {
    now(): Promise<FaceclawMedia>;
    playPause(): Promise<true>;
    next(): Promise<true>;
    previous(): Promise<true>;
  };
  /**
   * Text in another language put into English by the wearer's own model, the way Faceclaw's Translate app does it.
   * Up to 2000 characters. `from` names the language, such as "Spanish"; leave it out to let the model tell.
   * Counts as a model call: the wearer is asked once per run, and it shares `ai.ask`'s limit. Test `sdk.supports("translate")` first.
   */
  translate(text: string, options?: { from?: string }): Promise<string>;
  /**
   * Open a web address (http or https) in the phone's browser. Needs the `network` permission, and a host its whitelist allows
   * when it has one. At most one every 5 seconds. Test `sdk.supports("openUrl")` first.
   */
  openUrl(url: string): Promise<true>;
  /** Have the wearer scan a QR code with the phone's camera; resolves with its text. Needs the `camera` permission. Rejects when the phone has no scanner or nothing was scanned. Test `sdk.supports("scan")` first. */
  scan(): Promise<string>;
  /** Text files on the phone. Both calls need the `files` permission. Test `sdk.supports("files")` first. */
  files: {
    /**
     * Write text to the phone's Downloads folder. The app's title is put before the name, and a file of that name is replaced.
     * The name is plain (letters, digits, spaces, dots, dashes, underscores) and ends in .txt, .md, .json or .csv; up to 200,000 characters. Resolves with where it went.
     */
    save(name: string, text: string): Promise<string>;
    /** Ask the wearer, on the phone, for a text file of up to 200,000 bytes. Takes as long as the wearer takes; rejects if they cancel. */
    pick(options?: { prompt?: string }): Promise<{ name: string; text: string }>;
  };
  /** Head tilt from the glasses' accelerometer. Not available on every phone: start() rejects where it is not. */
  motion: {
    /** Turn the tilt stream on. Rejects when the phone cannot give motion to apps. */
    start(): Promise<true>;
    stop(): Promise<true>;
    /** Each sample: gravity in g (x forward, y to the wearer's left, z up), and smoothed pitch and roll in degrees (up and right-ear-down are positive). */
    onSample(listener: (sample: { x: number; y: number; z: number; pitch: number; roll: number }) => void): () => void;
    /** Head gestures found in the stream. Only "nod" so far. */
    onGesture(listener: (gesture: "nod") => void): () => void;
  };
  /** A picture from the phone, as the 16 grays the glasses show. */
  photo: {
    /**
     * Asks the wearer, on the phone, to choose a picture. Needs the album permission in the manifest.
     * The picture is shrunk to fit width x height (the canvas unless given) and one frame's image budget.
     * Rejects when the wearer cancels, the file is not a picture, or the permission is missing.
     */
    pick(options?: { width?: number; height?: number; prompt?: string }): Promise<FaceclawPhoto & { file: File }>;
    /** The same conversion for RGBA bytes the app already has (4 per pixel). */
    fromRgba(rgba: ArrayLike<number>, width: number, height: number): FaceclawPhoto;
  };
  /** The phone's position. Needs the location permission in the manifest. */
  location: {
    /** One reading. Rejects without the permission, or when the phone has no position to give. */
    get(): Promise<FaceclawLocationFix>;
    /** A reading about every intervalMs (1000 unless given, never under 200). Resolves with a function that stops it; rejects like get(). */
    watch(listener: (fix: FaceclawLocationFix) => void, options?: { intervalMs?: number }): Promise<() => void>;
  };
  /** Heading updates. Returns a function that stops them. */
  compass(listener: (reading: { headingDegrees: number; magneticHeadingDegrees: number; wearerCalibrated: boolean }) => void): () => void;
  /** A tone sequence on the glasses. */
  buzz(steps: { freq: number; ms: number }[]): Promise<void>;
  /** The glasses' robot voice, and beeps that follow a reading. Silent while the app is hidden or the microphone listens. */
  sound: {
    readonly MOODS: FaceclawMood[];
    readonly SIGNALS: FaceclawSignal[];
    /** A short robot sound. */
    say(mood: FaceclawMood): Promise<void>;
    /** A short sound with one meaning, the same every time, that the wearer knows by heart. */
    signal(signal: FaceclawSignal): Promise<void>;
    /**
     * Beeps that follow a reading until stopped; a new guide ends the one before.
     * "bearing": degrees the wearer faces off the target, minus when left of it. Low beeps mean turn left, high ones turn right, silence means facing it.
     * "nearness": 0 (far) to 1 (here). Faster and higher the nearer.
     */
    guide(kind: "bearing" | "nearness"): {
      /** The newest reading, or null for none. Falls silent after 3 seconds without a new one. */
      set(reading: number | null): void;
      stop(): void;
    };
  };
  keepScreenOn(keepOn: boolean): void;
  quit(): void;
  /** A short notice over whatever is on the glasses. Up to 200 characters, at most one every 10 seconds. */
  notify(text: string): Promise<true>;
  /** A dot on the app's switcher icon. */
  attention(on: boolean): void;
  /** Open another installed one-file app by its manifest title. Rejects when there is none. */
  openApp(title: string): Promise<true>;
  /** Even, the creature on the glasses' main screen. */
  even: {
    /** The moves Even can do. Empty when it is not there, as on the phone. */
    moves(): Promise<string[]>;
    /**
     * Ask Even to do a move. Resolves true when it was played to its end, false when Even is off, busy or not on screen,
     * or when asked again within a second. Rejects for a name that is not in `moves()`.
     */
    do(name: string): Promise<boolean>;
    /** Even brings a box of the app's screen in. Show the box yourself at once: this only says whether Even did it (false when it is off, busy or not there). */
    bring(box: FaceclawBox, options?: { by?: "hang" | "pull" | "push" | "nibble" | "helpers"; from?: "top" | "right" }): Promise<boolean>;
    /** Even takes a box away. Remove it yourself at once: this only says whether Even did it. */
    away(box: FaceclawBox, options?: { by?: "hang" | "pull" | "push" | "nibble" | "helpers"; to?: "top" | "right" }): Promise<boolean>;
    point(box: FaceclawBox): Promise<boolean>;
    pat(box: FaceclawBox): Promise<boolean>;
  };
  /** The glasses' state now. `worn` and `battery` are null until the phone knows them. */
  device(): Promise<FaceclawDeviceStatus>;
  onDevice(listener: (status: FaceclawDeviceStatus) => void): () => void;
  /** "visible" and "hidden": in front with the display on, or not. "focused" and "blurred": also holding input, or not. */
  onLifecycle(listener: (state: "visible" | "hidden" | "focused" | "blurred") => void): () => void;
  readonly ui: FaceclawUi;
  /** Feature names this host has, such as "ui" or "ai.ask". */
  readonly features: string[];
  /** Whether this host has a feature. Test before using anything added after version 1's first release. */
  supports(name: string): boolean;
}

interface Window {
  /** Present when the page runs inside Faceclaw or the SDK simulator. */
  faceclawSdk?: FaceclawSdk;
}
