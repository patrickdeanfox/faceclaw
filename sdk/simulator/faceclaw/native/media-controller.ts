/**
 * Browser twin of app/native/media-controller.ts for the simulator: the
 * player is the queue written in the page's Phone data tab (world.ts), and
 * the transport buttons go back to that tab. No sound plays, and there is
 * no album art. The phone file's Android-only parts (its two bridge classes
 * and the helpers that pick between a media session and Spotify) have no
 * twin: nothing else in the app uses them.
 */
import type { GrayImage } from "../../../../app/graphics/image";
import { DEFAULT_MEDIA_STATE, type MediaControllerBridge, type MediaControllerState, type MediaQueueItem } from "../../../../app/native/media-types";
import { simPhoneDataChanged, simWorld } from "../world";

export type { MediaControllerState, MediaPlaybackState, MediaQueueItem } from "../../../../app/native/media-types";

/** The package name the tab's player goes by. */
const SIM_PLAYER_PACKAGE = "simulator.player";
const NO_PLAYER_STATUS = "No media player is open on the phone.";
/** The phone's media volume when the page loads, 0 to 100. */
const START_VOLUME_PERCENT = 50;
const NORMAL_SPEED = 1;
const PAUSED_SPEED = 0;

class SimMediaControllerBridge implements MediaControllerBridge {
  // The simulator's phone always lets Faceclaw see the player, so these are never shown.
  readonly accessPrompt = "";
  readonly accessLabel = "";
  readonly accessAction = "";
  readonly skipRebuildsQueue = false;
  private readonly listeners = new Set<(state: MediaControllerState) => void>();
  private volumePercent = START_VOLUME_PERCENT;
  /** Counts changes, for callers that key cached art on it. */
  private version = 0;

  constructor() {
    simPhoneDataChanged.media = () => {
      this.version += 1;
      const state = this.snapshot();
      for (const listener of Array.from(this.listeners)) listener(state);
    };
  }

  onStateChange(listener: (state: MediaControllerState) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  snapshot(): MediaControllerState {
    const media = simWorld.media();
    const item = media?.queue[media.current];
    if (!media || !item) return { ...DEFAULT_MEDIA_STATE, accessEnabled: true, status: NO_PLAYER_STATUS, artVersion: this.version };
    return {
      available: true, accessEnabled: true, packageName: SIM_PLAYER_PACKAGE, appName: media.appName,
      playbackState: media.playing ? "playing" : "paused", title: item.title, artist: item.artist, album: item.album,
      positionMs: media.positionMs, durationMs: media.durationMs, playbackSpeed: media.playing ? NORMAL_SPEED : PAUSED_SPEED, status: "",
      canPlayPause: true, canSkipNext: media.current < media.queue.length - 1, canSkipPrevious: media.current > 0, artVersion: this.version,
    };
  }

  async start(): Promise<void> {}
  async stop(): Promise<void> {}
  async playPause(): Promise<void> { simWorld.mediaCommand({ kind: "playPause" }); }
  async skipNext(): Promise<void> { simWorld.mediaCommand({ kind: "next" }); }
  async skipPrevious(): Promise<void> { simWorld.mediaCommand({ kind: "previous" }); }
  hasAccess(): boolean { return true; }
  async requestAccess(): Promise<boolean> { return true; }
  async skipToQueueItem(id: number): Promise<void> { simWorld.mediaCommand({ kind: "jump", index: id }); }
  getMediaVolumePercent(): number { return this.volumePercent; }
  setMediaVolumePercent(volumePercent: number): void { this.volumePercent = volumePercent; }
  getAlbumArt(_maxSize: number): GrayImage | null { return null; }

  getQueue(): MediaQueueItem[] {
    const media = simWorld.media();
    if (!media) return [];
    return media.queue.map((item, index) => ({ id: index, title: item.title, subtitle: item.artist, active: index === media.current }));
  }
}

export const mediaControllerBridge: MediaControllerBridge = new SimMediaControllerBridge();
