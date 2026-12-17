/**
 * Home Assistant logic with no NativeScript imports, so Node tests can run it:
 * the device snapshot (its template and parser), grouping by room, what a tap
 * or a turn does, what needs a look, row labels, URL cleanup, and the
 * assistant's replies. The HTTP calls are in ha-client.ts, the live changes in
 * ha-live.ts; the screens are in home-app.ts and ha-adjust.ts.
 */

/** Everything of these kinds is listed. */
export const HA_CONTROL_DOMAINS = [
  "light", "switch", "input_boolean", "fan", "cover", "lock", "climate", "media_player", "vacuum", "scene", "script",
] as const;
/** Of these only the classes below: a home has hundreds that say nothing to its wearer. */
export const HA_SENSOR_DOMAINS = ["sensor", "binary_sensor"] as const;
export const HA_DOMAINS = [...HA_CONTROL_DOMAINS, ...HA_SENSOR_DOMAINS] as const;
export type HaDomain = (typeof HA_DOMAINS)[number];

const HA_CLIMATE_CLASSES: readonly string[] = ["temperature", "humidity"];
const HA_OPENING_CLASSES: readonly string[] = ["door", "garage_door", "window", "opening"];
const HA_DANGER_CLASSES: readonly string[] = ["smoke", "gas", "carbon_monoxide", "moisture"];
const HA_PRESENCE_CLASSES: readonly string[] = ["motion", "occupancy"];
export const HA_SENSOR_CLASSES = [...HA_CLIMATE_CLASSES, ...HA_OPENING_CLASSES, ...HA_DANGER_CLASSES, ...HA_PRESENCE_CLASSES];
/** Covers that let somebody in: opening one asks first. */
const HA_ENTRANCE_CLASSES: readonly string[] = ["garage", "door", "gate"];

/** The attributes the screens use; the rest are never asked for. */
export const HA_ATTRIBUTES = [
  "device_class", "brightness", "supported_color_modes", "percentage", "percentage_step", "current_position", "supported_features",
  "current_temperature", "temperature", "target_temp_step", "min_temp", "max_temp", "hvac_modes", "hvac_action",
  "volume_level", "media_title", "unit_of_measurement",
] as const;
export type HaAttribute = (typeof HA_ATTRIBUTES)[number];
export type HaAttributes = Partial<Record<HaAttribute, unknown>>;

export type HaDevice = {
  /** The entity id, such as light.couch. */
  id: string;
  name: string;
  domain: HaDomain;
  state: string;
  /** The room (Home Assistant calls it an area); empty when the device has none. */
  area: string;
  /** Absent when it has none of HA_ATTRIBUTES. */
  attributes?: HaAttributes;
};

/** What changed about one device, as a live connection tells it: an attribute that went is null. */
export type HaChange = { id: string; state?: string; attributes?: HaAttributes; gone?: boolean };

export type HaError = "not-configured" | "unreachable" | "unauthorized" | "server" | "bad-reply";

export type HaRoom = { name: string; devices: HaDevice[] };
export type HaGroups = { rooms: HaRoom[]; scenes: HaDevice[]; other: HaDevice[] };

/** What a tap on a device, or a turn of its dial, calls, and whether to ask first. */
export type HaTapAction = { domain: string; service: string; confirm: boolean; data?: Record<string, number | string> };

/** Something that can be more or less: a dimmer, a fan's speed, a blind, a volume, a thermostat. */
export type HaLevel = { value: number; min: number; max: number; step: number; unit: "%" | "°" };

/** How a device's row is drawn. */
export type HaRowKind = "toggle" | "value" | "scene";

/** Home Assistant's answer to a spoken command. */
export type HaReply = { text: string; failed: boolean };

/** HA's REST API sits under this path of the server's URL. */
export const HA_API_PATH = "/api";

/** The spoken-command reply that means HA could not act on the sentence. */
const HA_ERROR_RESPONSE_TYPE = "error";
const HA_LOCKED_STATE = "locked";
const HA_UNLOCKED_STATES = ["unlocked", "open", "jammed"];
const HA_UNAVAILABLE_STATE = "unavailable";
/** States in which a device cannot be operated. */
const HA_INACTIVE_STATES = [HA_UNAVAILABLE_STATE, "unknown"];
const TOGGLE_DOMAINS: readonly string[] = ["light", "switch", "input_boolean", "fan"];
/** Things that are run and not switched. */
const ROUTINE_DOMAINS: readonly string[] = ["scene", "script"];
const MEDIA_PAUSABLE_STATES = ["playing", "paused", "idle", "buffering", "on"];

/** Bits of Home Assistant's supported_features, a different set for each domain. */
const FAN_SET_SPEED = 1;
const COVER_SET_POSITION = 4;
const MEDIA_VOLUME_SET = 4;
const ONOFF_COLOR_MODES = ["onoff", "unknown"];

const PERCENT_MAX = 100;
const BRIGHTNESS_MAX = 255;
const PERCENT_STEP = 10;
const VOLUME_STEP = 5;
/** For a thermostat that does not say its own. */
const CLIMATE_STEP = 0.5;
const CLIMATE_MIN = 7;
const CLIMATE_MAX = 35;
/** A level this near one of its dial's steps, as a part of a step, is on it: 66 of 33.3 is the second. */
const STEP_TOLERANCE = 0.1;
/** The most devices home.list returns, so a big home does not flood the model. */
export const HA_LIST_MAX_DEVICES = 150;

const quoted = (names: readonly string[]): string => `[${names.map((name) => `'${name}'`).join(", ")}]`;

/**
 * Asks Home Assistant for every device of the domains above, with its room
 * and the attributes the screens use, as one JSON array. One request, rather
 * than one per entity.
 */
export const HA_SNAPSHOT_TEMPLATE =
  `{% set keep = ${quoted(HA_ATTRIBUTES)} %}` +
  "{% set ns = namespace(items=[]) %}" +
  `{% for s in states if s.domain in ${quoted(HA_CONTROL_DOMAINS)} or ` +
  `(s.domain in ${quoted(HA_SENSOR_DOMAINS)} and s.attributes.get('device_class') in ${quoted(HA_SENSOR_CLASSES)}) %}` +
  "{% set ns.items = ns.items + [{'id': s.entity_id, 'name': s.name, 'domain': s.domain, " +
  "'state': s.state, 'area': area_name(s.entity_id) or '', " +
  "'attributes': dict(s.attributes.items() | selectattr(0, 'in', keep))}] %}" +
  "{% endfor %}{{ ns.items | tojson }}";

function isHaDomain(value: string): value is HaDomain {
  return (HA_DOMAINS as readonly string[]).includes(value);
}

/** The server's address as typed, without stray characters or a trailing slash; https:// when no scheme is given. */
export function normalizeHaUrl(value: string | null | undefined): string {
  const cleaned = (value ?? "").replace(/[\x00-\x1f]+/g, "").trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
}

/** The error a response's HTTP status means, or null for success. */
export function errorFromStatus(status: number): HaError | null {
  if (status >= 200 && status < 300) return null;
  return status === 401 || status === 403 ? "unauthorized" : "server";
}

/** A short line for a row on the glasses. */
export function errorText(error: HaError): string {
  switch (error) {
    case "not-configured":
      return "Set the URL and token";
    case "unreachable":
      return "Cannot reach Home Assistant";
    case "unauthorized":
      return "Token rejected";
    case "server":
      return "Home Assistant had an error";
    case "bad-reply":
      return "Unexpected reply";
  }
}

/** The device list from the snapshot template's output, or null when it is not a list. */
export function parseSnapshot(text: string): HaDevice[] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(data)) return null;
  const devices: HaDevice[] = [];
  for (const item of data) {
    if (typeof item !== "object" || item === null) continue;
    const { id, name, domain, state, area, attributes } = item as Record<string, unknown>;
    if (typeof id !== "string" || typeof domain !== "string" || !isHaDomain(domain)) continue;
    devices.push({
      id,
      name: typeof name === "string" && name ? name : id,
      domain,
      state: typeof state === "string" ? state : "unknown",
      area: typeof area === "string" ? area.trim() : "",
      ...withAttributes(keptAttributes(attributes)),
    });
  }
  return devices;
}

/** Only HA_ATTRIBUTES, whatever else came along. */
export function keptAttributes(attributes: unknown): HaAttributes {
  const kept: HaAttributes = {};
  if (typeof attributes !== "object" || attributes === null) return kept;
  for (const name of HA_ATTRIBUTES) if (name in attributes) kept[name] = (attributes as HaAttributes)[name];
  return kept;
}

function withAttributes(attributes: HaAttributes): Pick<HaDevice, "attributes"> {
  return Object.keys(attributes).length > 0 ? { attributes } : {};
}

/** The list with live changes in it. Devices it does not know are left out; the same list when none of them is in it. */
export function applyChanges(devices: HaDevice[], changes: readonly HaChange[]): HaDevice[] {
  const byId = new Map(changes.map((change) => [change.id, change]));
  if (!devices.some((device) => byId.has(device.id))) return devices;
  return devices.filter((device) => !byId.get(device.id)?.gone).map((device) => {
    const change = byId.get(device.id);
    if (!change) return device;
    const { attributes: before, ...rest } = device;
    return { ...rest, state: change.state ?? device.state, ...withAttributes({ ...before, ...change.attributes }) };
  });
}

// ---- reading one device ----

function numberOf(device: HaDevice, name: HaAttribute): number | null {
  const value = device.attributes?.[name];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function textOf(device: HaDevice, name: HaAttribute): string {
  const value = device.attributes?.[name];
  return typeof value === "string" ? value : "";
}

function listOf(device: HaDevice, name: HaAttribute): string[] {
  const value = device.attributes?.[name];
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];
}

function supports(device: HaDevice, feature: number): boolean {
  return ((numberOf(device, "supported_features") ?? 0) & feature) !== 0;
}

export function deviceClass(device: HaDevice): string {
  return textOf(device, "device_class");
}

/** Whether it only tells something: a thermometer, a door's contact. */
export function isReading(device: HaDevice): boolean {
  return (HA_SENSOR_DOMAINS as readonly string[]).includes(device.domain);
}

function isThermometer(device: HaDevice): boolean {
  return device.domain === "sensor" && deviceClass(device) === "temperature";
}

/** Whether Home Assistant knows how it is, and so can operate it. */
export function isReachable(device: HaDevice): boolean {
  return !HA_INACTIVE_STATES.includes(device.state);
}

/** The modes a thermostat can be put in, such as off, heat and auto. */
export function climateModes(device: HaDevice): string[] {
  return device.domain === "climate" ? listOf(device, "hvac_modes") : [];
}

/** What a thermostat is doing: "heating", "cooling", "idle", or "" when it does not say. */
export function climateAction(device: HaDevice): string {
  return device.domain === "climate" ? textOf(device, "hvac_action") : "";
}

/** The temperature a thermostat feels. */
export function climateNow(device: HaDevice): number | null {
  return device.domain === "climate" ? numberOf(device, "current_temperature") : null;
}

/** What can be operated first; then what stands open; then the thermometers. */
function rank(device: HaDevice): number {
  return !isReading(device) ? 0 : device.domain === "binary_sensor" ? 1 : 2;
}

function byName(a: HaDevice, b: HaDevice): number {
  return rank(a) - rank(b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/**
 * Rooms in name order with their devices, then the scenes and scripts, then
 * the devices that are in no room. A sensor in no room is left out (it is
 * more often a phone's than a home's), and so is a player that is not there:
 * a server remembers every television and phone it ever met.
 */
export function groupDevices(devices: readonly HaDevice[]): HaGroups {
  const scenes: HaDevice[] = [];
  const other: HaDevice[] = [];
  const rooms = new Map<string, HaDevice[]>();
  for (const device of devices) {
    if (device.domain === "media_player" && !isReachable(device)) continue;
    if (ROUTINE_DOMAINS.includes(device.domain)) scenes.push(device);
    else if (!device.area) {
      if (!isReading(device)) other.push(device);
    } else rooms.set(device.area, [...(rooms.get(device.area) ?? []), device]);
  }
  return {
    rooms: [...rooms.entries()]
      .map(([name, members]) => ({ name, devices: members.sort(byName) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    scenes: scenes.sort(byName),
    other: other.sort(byName),
  };
}

export function rowKind(device: HaDevice): HaRowKind {
  if (ROUTINE_DOMAINS.includes(device.domain)) return "scene";
  // What is not there has no switch to show, only that.
  return TOGGLE_DOMAINS.includes(device.domain) && isReachable(device) ? "toggle" : "value";
}

/** Whether a light, switch, helper or fan is on. */
export function isOn(device: HaDevice): boolean {
  return TOGGLE_DOMAINS.includes(device.domain) && device.state === "on";
}

export function countOn(devices: readonly HaDevice[]): number {
  return devices.filter(isOn).length;
}

/** The lights that are on, for turning them off together. */
export function lightsOn(devices: readonly HaDevice[]): HaDevice[] {
  return devices.filter((device) => device.domain === "light" && isOn(device));
}

/** One of Home Assistant's words, for reading: "heat_cool" is "Heat cool". */
export function wordLabel(word: string): string {
  const text = word.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A temperature without a needless ".0". */
export function degrees(value: number): string {
  return `${Math.round(value * 10) / 10}°`;
}

/** What each kind of sensor says when it is on, and when it is off. */
function sensorWords(kind: string): readonly [string, string] {
  if (HA_OPENING_CLASSES.includes(kind)) return ["Open", "Closed"];
  if (HA_PRESENCE_CLASSES.includes(kind)) return ["Somebody", "Nobody"];
  if (kind === "moisture") return ["Leak", "Dry"];
  return ["Alarm", "Clear"];
}

/** How a device is, in a word or two: "Open", "Locked", "40% open", "20.5° · Heating". */
export function stateLabel(device: HaDevice): string {
  if (!isReachable(device)) return wordLabel(device.state);
  switch (device.domain) {
    case "sensor": {
      const value = Number(device.state);
      if (!Number.isFinite(value)) return wordLabel(device.state);
      return isThermometer(device) ? degrees(value) : `${Math.round(value)}%`;
    }
    case "binary_sensor":
      return sensorWords(deviceClass(device))[device.state === "on" ? 0 : 1];
    case "cover": {
      const position = numberOf(device, "current_position");
      return device.state === "open" && position !== null && position < PERCENT_MAX ? `${position}% open` : wordLabel(device.state);
    }
    case "climate": {
      const now = climateNow(device);
      const doing = wordLabel(climateAction(device) || device.state);
      return now === null ? doing : `${degrees(now)} · ${doing}`;
    }
    case "media_player":
      return device.state === "playing" ? textOf(device, "media_title") || "Playing" : wordLabel(device.state);
    default:
      return wordLabel(device.state);
  }
}

/** The name without its room in front, for a row on that room's page: "Kitchen lamp" is "Lamp" in the kitchen. */
export function nameInRoom({ area, name }: HaDevice): string {
  if (!area || !name.toLowerCase().startsWith(`${area.toLowerCase()} `)) return name;
  return wordLabel(name.slice(area.length).trim()) || name;
}

// ---- what needs a look ----

/** "alert" for smoke, gas and water; "open" for a door, a window or a lock that is not shut. */
export type HaConcern = { device: HaDevice; kind: "alert" | "open" };

/** What somebody leaving the house would want to know, the dangerous first. */
export function concerns(devices: readonly HaDevice[]): HaConcern[] {
  const found: HaConcern[] = [];
  for (const device of devices) {
    const kind = deviceClass(device);
    if (device.domain === "binary_sensor" && device.state === "on") {
      if (HA_DANGER_CLASSES.includes(kind)) found.push({ device, kind: "alert" });
      else if (HA_OPENING_CLASSES.includes(kind)) found.push({ device, kind: "open" });
    } else if (device.domain === "lock" && HA_UNLOCKED_STATES.includes(device.state)) found.push({ device, kind: "open" });
    else if (device.domain === "cover" && HA_ENTRANCE_CLASSES.includes(kind) && device.state === "open") found.push({ device, kind: "open" });
  }
  return found.sort((a, b) => a.kind.localeCompare(b.kind) || a.device.name.localeCompare(b.device.name));
}

/** A concern as one line: "Front door: unlocked". */
export function concernText({ device }: HaConcern): string {
  return `${device.name}: ${stateLabel(device).toLowerCase()}`;
}

/**
 * How warm it is: the middle one of what the thermostats feel, or of the
 * thermometers, which a fridge or an attic does not move. Null without either.
 */
export function warmth(devices: readonly HaDevice[]): number | null {
  const felt = devices.map(climateNow).filter((value): value is number => value !== null);
  const read = devices.filter((device) => isThermometer(device) && isReachable(device)).map((device) => Number(device.state)).filter(Number.isFinite);
  const values = (felt.length > 0 ? felt : read).sort((a, b) => a - b);
  return values.length > 0 ? values[(values.length - 1) >> 1]! : null;
}

// ---- what a tap does ----

/** What a tap does, or null when there is nothing to switch: a sensor, a thermostat (it opens its dial), a device that is not there. */
export function tapAction(device: HaDevice): HaTapAction | null {
  if (isReading(device) || device.domain === "climate") return null;
  // A scene that was never run is "unknown", and can be run all the same.
  if (device.domain === "scene" || device.domain === "script") {
    return device.state === HA_UNAVAILABLE_STATE ? null : { domain: device.domain, service: "turn_on", confirm: false };
  }
  if (!isReachable(device)) return null;
  switch (device.domain) {
    case "lock":
      // Locking is safe to do at once; unlocking asks first.
      return device.state === HA_LOCKED_STATE
        ? { domain: "lock", service: "unlock", confirm: true }
        : { domain: "lock", service: "lock", confirm: false };
    case "cover":
      return { domain: "cover", service: "toggle", confirm: device.state === "closed" && HA_ENTRANCE_CLASSES.includes(deviceClass(device)) };
    case "media_player":
      return { domain: "media_player", service: MEDIA_PAUSABLE_STATES.includes(device.state) ? "media_play_pause" : "turn_on", confirm: false };
    case "vacuum":
      return { domain: "vacuum", service: device.state === "cleaning" ? "return_to_base" : "start", confirm: false };
    default:
      return { domain: device.domain, service: "toggle", confirm: false };
  }
}

// ---- more and less ----

function percentLevel(value: number, step: number): HaLevel {
  return { value: Math.round(value), min: 0, max: PERCENT_MAX, step, unit: "%" };
}

/** How much of it there is now and how far it goes, or null for what is only on or off, or cannot be operated. */
export function levelOf(device: HaDevice): HaLevel | null {
  if (!isReachable(device)) return null;
  switch (device.domain) {
    case "light":
      if (!listOf(device, "supported_color_modes").some((mode) => !ONOFF_COLOR_MODES.includes(mode))) return null;
      return percentLevel(isOn(device) ? ((numberOf(device, "brightness") ?? BRIGHTNESS_MAX) / BRIGHTNESS_MAX) * PERCENT_MAX : 0, PERCENT_STEP);
    case "fan":
      if (!supports(device, FAN_SET_SPEED)) return null;
      return percentLevel(isOn(device) ? numberOf(device, "percentage") ?? PERCENT_MAX : 0, Math.max(PERCENT_STEP, numberOf(device, "percentage_step") ?? 0));
    case "cover":
      if (!supports(device, COVER_SET_POSITION)) return null;
      return percentLevel(numberOf(device, "current_position") ?? (device.state === "closed" ? 0 : PERCENT_MAX), PERCENT_STEP);
    case "media_player": {
      const volume = numberOf(device, "volume_level");
      return volume === null || !supports(device, MEDIA_VOLUME_SET) ? null : percentLevel(volume * PERCENT_MAX, VOLUME_STEP);
    }
    case "climate": {
      const target = numberOf(device, "temperature");
      if (target === null) return null;
      return { value: target, min: numberOf(device, "min_temp") ?? CLIMATE_MIN, max: numberOf(device, "max_temp") ?? CLIMATE_MAX,
        step: numberOf(device, "target_temp_step") || CLIMATE_STEP, unit: "°" };
    }
    default:
      return null;
  }
}

/** One step up (1) or down (-1) from `value`, on the dial's own steps and not past its ends. */
export function stepLevel(level: HaLevel, value: number, direction: 1 | -1): number {
  const steps = (value - level.min) / level.step;
  const next = direction > 0 ? Math.floor(steps + STEP_TOLERANCE) + 1 : Math.ceil(steps - STEP_TOLERANCE) - 1;
  const stepped = Math.min(level.max, Math.max(level.min, level.min + next * level.step));
  return level.unit === "%" ? Math.round(stepped) : Math.round(stepped * 100) / 100;
}

export function levelText(level: HaLevel, value = level.value): string {
  return level.unit === "°" ? degrees(value) : `${Math.round(value)}%`;
}

/** What puts a device at `value` on its dial, or null for one without. */
export function levelAction(device: HaDevice, value: number): HaTapAction | null {
  switch (device.domain) {
    case "light":
      return value > 0
        ? { domain: "light", service: "turn_on", confirm: false, data: { brightness_pct: value } }
        : { domain: "light", service: "turn_off", confirm: false };
    case "fan":
      return { domain: "fan", service: "set_percentage", confirm: false, data: { percentage: value } };
    case "cover":
      return { domain: "cover", service: "set_cover_position", confirm: false, data: { position: value } };
    case "media_player":
      return { domain: "media_player", service: "volume_set", confirm: false, data: { volume_level: value / PERCENT_MAX } };
    case "climate":
      return { domain: "climate", service: "set_temperature", confirm: false, data: { temperature: value } };
    default:
      return null;
  }
}

/**
 * How a device will be once `action` has worked, shown until the server says
 * how it is, so that a tap answers at once. What takes time shows as on its
 * way ("Locking"). Null when there is nothing to show before the server does.
 */
export function expectedAfter(device: HaDevice, action: HaTapAction): Pick<HaDevice, "state" | "attributes"> | null {
  const data = action.data ?? {};
  const becomes = (state: string, attributes: HaAttributes = {}) => ({ state, ...withAttributes({ ...device.attributes, ...attributes }) });
  if (ROUTINE_DOMAINS.includes(device.domain)) return null;
  switch (action.service) {
    case "toggle":
      return device.domain === "cover" ? becomes(device.state === "closed" ? "opening" : "closing") : becomes(isOn(device) ? "off" : "on");
    case "turn_on":
      return becomes("on", "brightness_pct" in data ? { brightness: Math.round((Number(data.brightness_pct) * BRIGHTNESS_MAX) / PERCENT_MAX) } : {});
    case "turn_off":
      return becomes("off");
    case "lock":
      return becomes("locking");
    case "unlock":
      return becomes("unlocking");
    case "set_percentage":
      return becomes(Number(data.percentage) > 0 ? "on" : "off", { percentage: Number(data.percentage) });
    case "set_cover_position":
      return becomes(Number(data.position) < (numberOf(device, "current_position") ?? 0) ? "closing" : "opening");
    case "volume_set":
      return becomes(device.state, { volume_level: Number(data.volume_level) });
    case "set_temperature":
      return becomes(device.state, { temperature: Number(data.temperature) });
    case "set_hvac_mode":
      return becomes(String(data.hvac_mode), { hvac_action: "" });
    case "media_play_pause":
      return becomes(device.state === "playing" ? "paused" : "playing");
    case "start":
      return becomes("cleaning");
    case "return_to_base":
      return becomes("returning");
    default:
      return null;
  }
}

/** HA's spoken answer to a command, from the conversation API's reply; null when it is not one. */
export function parseConversationReply(text: string): HaReply | null {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const response = data?.response;
  if (typeof response !== "object" || response === null) return null;
  const speech = response.speech?.plain?.speech;
  return {
    text: typeof speech === "string" && speech ? speech : "Done.",
    failed: response.response_type === HA_ERROR_RESPONSE_TYPE,
  };
}

/** A device's state for the assistant, with its level or what a sensor reads. */
function describeState(device: HaDevice): string {
  const level = levelOf(device);
  if (device.domain === "climate" || isReading(device)) return stateLabel(device) + (level ? `, set to ${levelText(level)}` : "");
  return level && level.value > 0 ? `${device.state}, ${levelText(level)}` : device.state;
}

/** The devices as lines for the assistant, optionally for one room. */
export function describeDevices(devices: readonly HaDevice[], room?: string): string {
  const groups = groupDevices(devices);
  const wanted = (room ?? "").trim().toLowerCase();
  const sections: { title: string; devices: HaDevice[] }[] = [
    ...groups.rooms.map((group) => ({ title: group.name, devices: group.devices })),
    { title: "Scenes", devices: groups.scenes },
    { title: "No room", devices: groups.other },
  ].filter((section) => section.devices.length > 0 && (!wanted || section.title.toLowerCase() === wanted));
  if (sections.length === 0) {
    const names = groups.rooms.map((group) => group.name).join(", ");
    return wanted ? `No devices in that room. Rooms: ${names || "none"}.` : "No devices.";
  }
  const lines: string[] = [];
  let shown = 0;
  for (const section of sections) {
    if (shown >= HA_LIST_MAX_DEVICES) break;
    lines.push(`${section.title}:`);
    for (const device of section.devices) {
      if (shown >= HA_LIST_MAX_DEVICES) break;
      lines.push(`- ${device.name} (${device.domain}): ${describeState(device)}`);
      shown++;
    }
  }
  const total = sections.reduce((sum, section) => sum + section.devices.length, 0);
  if (total > shown) lines.push(`(${total - shown} more not shown; ask for one room)`);
  return lines.join("\n");
}

/**
 * The home at a glance, for the Glanceboard card and the top of the Home app:
 * how many things are on, the rooms with something on, busiest first, how
 * warm it is, and what needs a look.
 */
export type HaGlance = { on: number; rooms: { name: string; on: number }[]; warmth: number | null; concerns: HaConcern[] };

export function summarizeHome(devices: readonly HaDevice[]): HaGlance {
  const rooms = groupDevices(devices)
    .rooms.map((room) => ({ name: room.name, on: countOn(room.devices) }))
    .filter((room) => room.on > 0)
    .sort((a, b) => b.on - a.on || a.name.localeCompare(b.name));
  return { on: countOn(devices), rooms, warmth: warmth(devices), concerns: concerns(devices) };
}
