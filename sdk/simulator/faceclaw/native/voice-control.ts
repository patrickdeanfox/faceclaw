/**
 * Browser twin of app/native/voice-control.ts for the simulator. On the
 * phone this file owns the glasses' microphone and the speech engines; here
 * the sound comes from the page's Microphone tab and the words from its
 * Captions tab (world.ts simVoice), and this file only keeps track of who
 * is listening and passes both on. Recording to a file and replaying one
 * are not simulated. Keep the exports in step with the phone file.
 */
import type { CloudSttTranscriptEvent } from "../../../../app/native/cloud-stt";
import { pcmLevel } from "../../../../app/util/audio-level";
import { simVoice, simWorld } from "../world";

export type VoiceControlState = { status: string; listening: boolean; detail: string };
export type VoiceProviderKind = "onboard" | "onboard-whisper" | "elevenlabs" | "whisper" | "soniox" | "whisper-server";
export type VoiceTranscriptEvent = CloudSttTranscriptEvent & { text: string; isFinal: boolean };
/** The phone's options carry the glasses link and the engine's settings; nothing here reads them. */
export type PushToTalkOptions = Record<string, unknown>;
export type MicArrayCapture = { configure: Uint8Array };
export type VoiceReplayEvent = { kind: "start" | "position" | "seek" | "end" | "error"; positionMs: number; durationMs: number };
export type VoiceEventSource = {
  onStatus(listener: (state: VoiceControlState) => void): () => void;
  onTranscript(listener: (event: VoiceTranscriptEvent) => void): () => void;
  onSpeechPause(listener: () => void): () => void;
  onMicLevel(listener: (level: number) => void): () => void;
  readonly recording: boolean;
  readonly recordingFailed: boolean;
};
export type RawPcmListener = (pcm: Uint8Array) => void;
export type MicFrameMeta = { angleDegrees: number; ssr: number };
export type FrameMetaListener = (meta: MicFrameMeta) => void;
export type VoiceReplayState = "opening" | "playing" | "paused" | "ended" | "failed";

/** Who currently wants speech-to-text running. Keep in sync with CaptureHolder in the phone file. */
type CaptureHolder = "ptt" | "continuous";

const STATUS = {
  idle: "",
  listening: "Listening...",
  noEngine: "This phone has no speech engine set up.",
  noReplay: "The simulator cannot replay a recording.",
} as const;

function subscribe<T>(listeners: Set<T>, listener: T): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export class FaceclawVoiceControlBridge {
  private readonly statusListeners = new Set<(state: VoiceControlState) => void>();
  private readonly transcriptListeners = new Set<(event: VoiceTranscriptEvent) => void>();
  private readonly speechEndListeners = new Set<() => void>();
  private readonly speechPauseListeners = new Set<() => void>();
  private readonly rawPcmListeners = new Set<RawPcmListener>();
  private readonly micLevelListeners = new Set<(level: number) => void>();
  private readonly frameMetaListeners = new Set<FrameMetaListener>();
  private readonly recordingListeners = new Set<() => void>();
  private readonly replayListeners = new Set<(event: VoiceReplayEvent) => void>();
  private readonly captureHolders = new Set<CaptureHolder>();
  private readonly rawOwners = new Set<string>();
  private state: VoiceControlState = { status: STATUS.idle, listening: false, detail: "" };

  readonly recording = false;
  readonly recordingFailed = false;

  onStatus(listener: (state: VoiceControlState) => void): () => void { return subscribe(this.statusListeners, listener); }
  onTranscript(listener: (event: VoiceTranscriptEvent) => void): () => void { return subscribe(this.transcriptListeners, listener); }
  onSpeechEnd(listener: () => void): () => void { return subscribe(this.speechEndListeners, listener); }
  onSpeechPause(listener: () => void): () => void { return subscribe(this.speechPauseListeners, listener); }
  onRawPcm(listener: RawPcmListener): () => void { return subscribe(this.rawPcmListeners, listener); }
  onMicLevel(listener: (level: number) => void): () => void { return subscribe(this.micLevelListeners, listener); }
  onFrameMeta(listener: FrameMetaListener): () => void { return subscribe(this.frameMetaListeners, listener); }
  onRecordingChange(listener: () => void): () => void { return subscribe(this.recordingListeners, listener); }
  onReplay(listener: (event: VoiceReplayEvent) => void): () => void { return subscribe(this.replayListeners, listener); }

  // ---- speech-to-text ----

  startPushToTalk(_options: PushToTalkOptions): void { this.hold("ptt"); }
  stopPushToTalk(): void { this.release("ptt"); }
  cancelPushToTalk(): void { this.release("ptt"); }
  startContinuousCapture(_options: PushToTalkOptions): void { this.hold("continuous"); }
  stopContinuousCapture(): void { this.release("continuous"); }
  /** The engine's settings changed; there is one engine here, so nothing moves. */
  retargetContinuousCapture(_options: PushToTalkOptions): void {}
  finishContinuousCapture(): void { this.release("continuous"); }
  resumeCapture(_options: PushToTalkOptions): void {}
  setRestartOptions(_provider: (() => PushToTalkOptions | null) | null): void {}
  holdsCapture(holder: CaptureHolder): boolean { return this.captureHolders.has(holder); }
  isCaptureHeld(): boolean { return this.captureHolders.size > 0; }
  isCaptureLive(): boolean { return this.state.listening; }
  hasSuspendedCapture(): boolean { return false; }
  handleSessionEnded(): void {}
  stop(): void {
    this.captureHolders.clear();
    this.sync();
  }
  reportPermissionPrompt(): void {}
  reportPermissionDenied(): void {}
  reportStartFailed(reason: string): void { this.setState({ status: reason, listening: false, detail: "" }); }
  recordTo(_name: string): void {}
  seekReplay(_positionMs: number): void {}
  setReplayPaused(_paused: boolean): void {}

  // ---- raw sound ----

  /** Unlike the phone's, the tap and speech-to-text can run together here: the page has both to give. */
  startRawCapture(options: { communicator: unknown; owner: string }): boolean {
    this.rawOwners.add(options.owner);
    this.sync();
    return true;
  }
  stopRawCapture(owner: string): void {
    this.rawOwners.delete(owner);
    this.sync();
  }
  isRawCaptureLive(): boolean { return this.rawOwners.size > 0; }

  // ---- from the page ----

  acceptPcm(pcm: Uint8Array): void {
    if (this.rawOwners.size > 0) for (const listener of Array.from(this.rawPcmListeners)) listener(pcm);
    if (this.micLevelListeners.size > 0) {
      const level = pcmLevel(pcm);
      for (const listener of Array.from(this.micLevelListeners)) listener(level);
    }
  }

  acceptLevel(level: number): void {
    for (const listener of Array.from(this.micLevelListeners)) listener(level);
  }

  acceptTranscript(event: VoiceTranscriptEvent): void {
    if (!this.state.listening) return;
    for (const listener of Array.from(this.transcriptListeners)) listener(event);
    if (event.isFinal) {
      for (const listener of Array.from(this.speechPauseListeners)) listener();
      if (this.captureHolders.has("ptt")) for (const listener of Array.from(this.speechEndListeners)) listener();
    }
  }

  private hold(holder: CaptureHolder): void {
    this.captureHolders.add(holder);
    this.sync();
  }

  private release(holder: CaptureHolder): void {
    this.captureHolders.delete(holder);
    this.sync();
  }

  /** Tell the page what is wanted now, and listeners whether anything is listening. */
  private sync(): void {
    const wanted = this.captureHolders.size > 0;
    const listening = wanted && simWorld.canTranscribe();
    simWorld.onVoiceWanted({ raw: this.rawOwners.size > 0, transcript: listening });
    this.setState({ status: !wanted ? STATUS.idle : listening ? STATUS.listening : STATUS.noEngine, listening, detail: "" });
  }

  private setState(state: VoiceControlState): void {
    if (state.status === this.state.status && state.listening === this.state.listening && state.detail === this.state.detail) return;
    this.state = state;
    for (const listener of Array.from(this.statusListeners)) listener(state);
  }
}

export const voiceControlBridge = new FaceclawVoiceControlBridge();
// The page's Microphone and Captions tabs feed the one bridge that stands for the glasses' microphone.
simVoice.feedPcm = (pcm) => voiceControlBridge.acceptPcm(pcm);
simVoice.feedLevel = (level) => voiceControlBridge.acceptLevel(level);
simVoice.feedTranscript = (event) => voiceControlBridge.acceptTranscript(event);

/** A recording played through speech-to-text. Not simulated: opening one fails at once, as a missing file does on the phone. */
export class VoiceReplay {
  readonly events: VoiceEventSource = voiceControlBridge;
  state: VoiceReplayState = "failed";
  positionMs = 0;
  durationMs = 0;
  status: string = STATUS.noReplay;

  constructor(readonly path: string, _options: () => PushToTalkOptions) {}
  onChange(_listener: (jumpedToMs?: number) => void): () => void { return () => {}; }
  start(_positionMs = 0): void {}
  jumpTo(_positionMs: number): void {}
  setPaused(_paused: boolean): void {}
  close(): void {}
}
