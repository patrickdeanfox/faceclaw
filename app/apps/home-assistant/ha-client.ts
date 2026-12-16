import { HaLive } from "./ha-live";
import { homeConnection } from "./ha-settings";
import { fetchTextWithUserAgent } from "../../util/http";
import {
  applyChanges,
  errorFromStatus,
  expectedAfter,
  HA_API_PATH,
  HA_SNAPSHOT_TEMPLATE,
  parseConversationReply,
  parseSnapshot,
  type HaDevice,
  type HaError,
  type HaReply,
  type HaTapAction,
} from "./ha-model";

/** Shorter than the assistant's 10 s tool timeout, so a slow server reports as unreachable. */
const REQUEST_TIMEOUT_MS = 8000;
/** Home Assistant's own assistant can take a while to think; the tool allows longer for it. */
const CONVERSATION_TIMEOUT_MS = 15000;
/** How often the list is fetched while something shows it. */
const POLL_MS = 10_000;
/** The same while changes come by themselves: new devices and rooms are all that is left to find. */
const LIVE_POLL_MS = 120_000;
/** How long a switched device shows as it should become, when the server does not say otherwise. */
const EXPECT_MS = 5_000;
/** A second refresh after an action, for devices that report their new state late. */
const REFRESH_AFTER_ACTION_MS = 1_500;

/** Flat, because the app builds without strictNullChecks: read `value` when `error` is null. */
export type HaResult<T> = { value: T | null; error: HaError | null };

export type HaSnapshot = {
  devices: HaDevice[];
  /** Why the last refresh failed, or null. */
  error: HaError | null;
  /** Whether a refresh has finished since the app started. */
  loaded: boolean;
  /** Changes whenever the snapshot does. */
  version: number;
};

/** What a device should become after an action, and how it was when that was sent. */
type Expectation = { was: string; becomes: Pick<HaDevice, "state" | "attributes">; until: number };

function stateKey(device: HaDevice): string {
  return JSON.stringify([device.state, device.attributes]);
}

/**
 * Reads and controls Home Assistant over its REST API, hears changes over its
 * websocket, and keeps the last device list for the screens and tools.
 */
class HomeAssistant {
  private devices: HaDevice[] = [];
  private error: HaError | null = null;
  private loaded = false;
  private version = 0;
  private inFlight: Promise<void> | null = null;
  private refreshAgain = false;
  private readonly listeners = new Set<() => void>();
  private readonly expectations = new Map<string, Expectation>();
  private readonly live = new HaLive((changes) => {
    const devices = applyChanges(this.devices, changes);
    if (devices === this.devices) return;
    this.devices = devices;
    this.changed();
  });
  private watchers = 0;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private loadedAt = 0;

  private connection: ReturnType<typeof homeConnection> | null = null;
  private generation = 0;

  /** Never hand the token itself to rows or pending confirmations. */
  configKey(): number {
    const next = homeConnection();
    if (!this.connection) {
      this.connection = next;
    } else if (next.url !== this.connection.url || next.token !== this.connection.token) {
      this.connection = next;
      this.generation++;
      this.devices = [];
      this.loaded = false;
      this.error = null;
      this.version++;
      this.inFlight = null;
      this.expectations.clear();
      this.live.stop();
    }
    return this.generation;
  }

  snapshot(): HaSnapshot {
    this.configKey();
    return { devices: this.asExpected(), error: this.error, loaded: this.loaded, version: this.version };
  }

  /** Keep the list up to date from now on, for something that shows it. Returns what ends that. */
  watch(): () => void {
    if (this.watchers++ === 0) {
      void this.refresh();
      this.pollTimer = setInterval(() => {
        if (!this.live.up || Date.now() - this.loadedAt >= LIVE_POLL_MS) void this.refresh();
      }, POLL_MS);
    }
    let watching = true;
    return () => {
      if (!watching) return;
      watching = false;
      if (--this.watchers > 0) return;
      clearInterval(this.pollTimer!);
      this.pollTimer = null;
      this.live.stop();
    };
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Fetch the device list. A call while one is running makes it run once more, so it never returns older data. */
  refresh(): Promise<void> {
    const key = this.configKey();
    if (this.inFlight) {
      this.refreshAgain = true;
      return this.inFlight;
    }
    this.inFlight = (async () => {
      do {
        this.refreshAgain = false;
        await this.load(key);
      } while (key === this.generation && this.refreshAgain);
    })().finally(() => {
      if (key === this.generation) this.inFlight = null;
    });
    return this.inFlight;
  }

  /**
   * Do what a tap or a turn means, to one device or several at once. They
   * show as they will be right away, and as they are again when it failed.
   * Returns why it failed, or null.
   */
  async act(action: HaTapAction, entityIds: readonly string[]): Promise<HaError | null> {
    const until = Date.now() + EXPECT_MS;
    const expected: string[] = [];
    for (const device of this.asExpected()) {
      const becomes = entityIds.includes(device.id) ? expectedAfter(device, action) : null;
      if (!becomes) continue;
      const known = this.devices.find((one) => one.id === device.id)!;
      this.expectations.set(device.id, { was: stateKey(known), becomes, until });
      expected.push(device.id);
    }
    if (expected.length > 0) this.changed();
    const body = { entity_id: entityIds.length === 1 ? entityIds[0] : entityIds, ...action.data };
    const { error } = await this.post(`/services/${action.domain}/${action.service}`, body, REQUEST_TIMEOUT_MS);
    if (error) {
      for (const id of expected) this.expectations.delete(id);
      if (expected.length > 0) this.changed();
    } else if (!this.live.up) {
      await this.refresh();
      setTimeout(() => void this.refresh(), REFRESH_AFTER_ACTION_MS);
    }
    // Something the server never confirms must not go on looking as if it had.
    if (expected.length > 0 && !error) setTimeout(() => this.changed(), Math.max(0, until - Date.now()) + 1);
    return error;
  }

  /** Send one sentence to Home Assistant's assistant. */
  async converse(text: string): Promise<HaResult<HaReply>> {
    const key = this.configKey();
    const result = await this.post("/conversation/process", { text }, CONVERSATION_TIMEOUT_MS);
    if (key !== this.configKey()) return { value: null, error: "not-configured" };
    if (result.error) return { value: null, error: result.error };
    const reply = parseConversationReply(result.value!);
    return reply ? { value: reply, error: null } : { value: null, error: "bad-reply" };
  }

  private async load(key: number): Promise<void> {
    const result = await this.post("/template", { template: HA_SNAPSHOT_TEMPLATE }, REQUEST_TIMEOUT_MS);
    if (key !== this.configKey()) return;
    let error = result.error;
    let devices = this.devices;
    if (!error) {
      const parsed = parseSnapshot(result.value!);
      if (parsed) devices = parsed;
      else error = "bad-reply";
    }
    // A flaky network keeps the last list on screen; a missing or rejected login must not.
    if (error === "not-configured" || error === "unauthorized") devices = [];
    this.devices = devices;
    this.error = error;
    this.loaded = true;
    if (!error) {
      this.loadedAt = Date.now();
      if (this.watchers > 0) this.live.follow(this.connection!, devices.map((device) => device.id));
    }
    this.changed();
  }

  /** The devices, those that were just switched as they are about to be. The server's next word about one ends that. */
  private asExpected(): HaDevice[] {
    if (this.expectations.size === 0) return this.devices;
    const now = Date.now();
    return this.devices.map((device) => {
      const expectation = this.expectations.get(device.id);
      if (!expectation) return device;
      if (now < expectation.until && stateKey(device) === expectation.was) {
        const { attributes: _before, ...rest } = device;
        return { ...rest, ...expectation.becomes };
      }
      this.expectations.delete(device.id);
      return device;
    });
  }

  private changed(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }

  private async post(path: string, body: object, timeoutMs: number): Promise<HaResult<string>> {
    this.configKey();
    const { url: baseUrl, token } = this.connection!;
    if (!baseUrl || !token) return { value: null, error: "not-configured" };
    try {
      const response = await fetchTextWithUserAgent(`${baseUrl}${HA_API_PATH}${path}`, {
        method: "POST",
        dontFollowRedirects: true,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        timeoutMs,
      });
      const error = errorFromStatus(response.status);
      if (error) return { value: null, error };
      return { value: await response.text(), error: null };
    } catch {
      return { value: null, error: "unreachable" };
    }
  }
}

export const homeAssistant = new HomeAssistant();
