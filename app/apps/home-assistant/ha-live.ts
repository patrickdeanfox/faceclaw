import { openSocket, type SocketConnection } from "../../native/socket";
import { keptAttributes, type HaAttributes, type HaChange } from "./ha-model";

/**
 * Home Assistant's websocket, for changes the moment they happen: a light
 * somebody else switched, a blind on its way. Only for the devices that are
 * listed. Without it (a proxy that drops websockets) the app still works, by
 * asking every few seconds; see ha-client.ts.
 *
 * The messages (https://developers.home-assistant.io/docs/api/websocket):
 *   <- {"type":"auth_required"}   -> {"type":"auth","access_token":"..."}   <- {"type":"auth_ok"} or {"type":"auth_invalid"}
 *   -> {"id":N,"type":"subscribe_entities","entity_ids":[...]}   <- {"id":N,"type":"result","success":true}
 *   <- {"id":N,"type":"event","event":{"a":{id:{"s":state,"a":attributes}},                      all of it, first
 *                                      "c":{id:{"+":{"s":state,"a":attributes},"-":{"a":[names]}}},   what changed
 *                                      "r":[ids]}}                                                removed
 *   -> {"id":N,"type":"ping"}   <- {"id":N,"type":"pong"}
 */

const SOCKET_PATH = "/api/websocket";
const CLOSE_NORMAL = 1000;
/** Also what keeps iOS's socket open, which fails after 20 s without traffic (see bridge-client.ts). */
const PING_MS = 12_000;
/** A connection that has said nothing for this long is dead, whatever the socket thinks. */
const SILENT_MS = 2.5 * PING_MS;
const RETRY_MIN_MS = 2_000;
const RETRY_MAX_MS = 60_000;

export type HaLiveConnection = { url: string; token: string };
type Message = { id?: number; type?: string; success?: boolean; event?: unknown };
type CompressedState = { s?: unknown; a?: unknown };

/** The changes in one event, in the app's own terms. */
export function changesIn(event: unknown): HaChange[] {
  if (typeof event !== "object" || event === null) return [];
  const { a: added, c: changed, r: removed } = event as { a?: object; c?: object; r?: unknown };
  const changes: HaChange[] = [];
  const change = (id: string, now: CompressedState | undefined, lost: readonly string[] = []): void => {
    const attributes: HaAttributes = keptAttributes(Object.fromEntries(lost.map((name) => [name, null])));
    changes.push({ id, ...(typeof now?.s === "string" ? { state: now.s } : {}), attributes: { ...attributes, ...keptAttributes(now?.a) } });
  };
  for (const [id, now] of Object.entries(added ?? {})) change(id, now as CompressedState);
  for (const [id, diff] of Object.entries(changed ?? {})) {
    const { "+": now, "-": lost } = (diff ?? {}) as { "+"?: CompressedState; "-"?: { a?: string[] } };
    change(id, now, lost?.a);
  }
  if (Array.isArray(removed)) for (const id of removed) changes.push({ id: String(id), gone: true });
  return changes;
}

export class HaLive {
  private socket: SocketConnection | null = null;
  /** Counts connections, so that a closed socket's late words are ignored. */
  private turn = 0;
  private connection: HaLiveConnection | null = null;
  private ids: readonly string[] = [];
  private signedIn = false;
  private nextId = 1;
  private subscription = 0;
  private heardAt = 0;
  private retryMs = RETRY_MIN_MS;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly onChanges: (changes: HaChange[]) => void) {}

  /** Whether changes are coming in by themselves now. */
  get up(): boolean {
    return this.subscription > 0;
  }

  /** Follow these devices on this server from now on; what it already follows goes on. */
  follow(connection: HaLiveConnection, ids: readonly string[]): void {
    const sameServer = this.connection?.url === connection.url && this.connection.token === connection.token;
    const sameIds = this.ids.length === ids.length && this.ids.every((id, at) => id === ids[at]);
    if (sameServer && sameIds) return;
    this.ids = [...ids];
    if (sameServer) {
      if (this.signedIn) this.subscribe();
      return;
    }
    this.stop();
    this.connection = connection;
    this.ids = [...ids];
    this.open();
  }

  stop(): void {
    this.hangUp();
    this.connection = null;
    this.ids = [];
    this.retryMs = RETRY_MIN_MS;
  }

  private open(): void {
    const { url, token } = this.connection!;
    const turn = ++this.turn;
    const current = (act: () => void) => () => { if (turn === this.turn) act(); };
    const lost = current(() => this.retry());
    this.heardAt = Date.now();
    this.pingTimer = setInterval(() => this.ping(), PING_MS);
    try {
      this.socket = openSocket(`${url.replace(/^http/i, "ws")}${SOCKET_PATH}`, {
        onOpen: () => {},
        onTextMessage: (text) => current(() => this.hear(text, token))(),
        onClosed: lost,
        onFailure: lost,
      });
    } catch {
      this.retry();
    }
  }

  private hangUp(): void {
    this.turn++;
    this.socket?.close(CLOSE_NORMAL, "");
    this.socket = null;
    this.signedIn = false;
    this.subscription = 0;
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = null;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private retry(): void {
    this.hangUp();
    this.retryTimer = setTimeout(() => this.open(), this.retryMs);
    this.retryMs = Math.min(RETRY_MAX_MS, this.retryMs * 2);
  }

  private hear(text: string, token: string): void {
    this.heardAt = Date.now();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    // The server may put several messages in one frame.
    for (const message of (Array.isArray(parsed) ? parsed : [parsed]) as Message[]) {
      if (message.type === "auth_required") this.send({ type: "auth", access_token: token });
      else if (message.type === "auth_ok") {
        this.signedIn = true;
        this.subscribe();
      } else if (message.type === "auth_invalid") {
        // Trying again would lock the wearer out. The next request says what is wrong.
        this.hangUp();
        return;
      } else if (message.id === this.subscription && message.type === "event") {
        this.retryMs = RETRY_MIN_MS;
        const changes = changesIn(message.event);
        if (changes.length > 0) this.onChanges(changes);
      } else if (message.id === this.subscription && message.type === "result" && message.success === false) this.subscription = 0;
    }
  }

  private subscribe(): void {
    if (this.subscription > 0) this.send({ id: this.nextId++, type: "unsubscribe_events", subscription: this.subscription });
    this.subscription = 0;
    if (this.ids.length === 0) return;
    this.subscription = this.nextId++;
    this.send({ id: this.subscription, type: "subscribe_entities", entity_ids: this.ids });
  }

  private ping(): void {
    if (Date.now() - this.heardAt > SILENT_MS) this.retry();
    else if (this.signedIn) this.send({ id: this.nextId++, type: "ping" });
  }

  private send(message: object): void {
    this.socket?.sendText(JSON.stringify(message));
  }
}
