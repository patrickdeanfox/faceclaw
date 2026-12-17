// The phone's own data for SDK apps: the host's permission gates and limits
// (sdk/host.ts), the page script's calls (sdk/shim.ts), and the reading of
// Faceclaw's weather, calendar, notification and music code
// (sdk/phone-data.ts) with those four stubbed. The real readers behind them
// are not exercised here.
const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const globals = { Math, Number, Array, Infinity, Uint8Array, DataView, RegExp, JSON, String, URL, Map, Object, Date, Promise, Error };
const load = loader(globals, {});
const { FACECLAW_SDK_SCRIPT } = load("app/apps/evenhub/sdk/shim.ts");
const hostModule = load("app/apps/evenhub/sdk/host.ts");

const ALL = ["location", "calendar", "notifications", "media"];
const MEDIA = { available: true, app: "Player", state: "playing", title: "Song", artist: "Band", album: "Record", positionMs: 5, durationMs: 9 };

function harness({ permissions = ALL } = {}) {
  const state = { calls: [] };
  const win = { JSON, Promise, Array, Object, Error, String, Math, Number, Date, Int16Array, Uint8Array, Float32Array, Infinity,
    document: { body: {}, documentElement: {}, createElement: () => ({ style: {} }) },
    console: { log() {}, info() {}, warn() {}, error() {} }, setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  const seen = (name, value) => async (...args) => { state.calls.push([name, ...args]); return value; };
  const host = new hostModule.SdkHost({
    requestRender() {}, setTallCanvas() {}, closeApp() {}, record() {}, appName: "Today", pushEvent() {},
    fonts: () => ({ lineHeight: 6, measureLine: () => 0, wrap: (text) => [text], drawText() {} }),
    askModel: async () => "", confirmModelUse: async () => true, now: () => 1000,
    showNotice() {}, openApp: () => false, setAcceptsKeys() {}, showOnPhone() {}, startCaptions: () => null, stopCaptions() {},
    declares: (permission) => permissions.includes(permission),
    phoneData: { weather: seen("weather", { place: "Here" }), calendar: seen("calendar", []), notifications: seen("notifications", []),
      media: seen("media", MEDIA), mediaCommand: seen("mediaCommand", undefined) },
  });
  win.__faceclawEvenHub = { postMessage(handler, argsJson, id) {
    const args = JSON.parse(argsJson);
    Promise.resolve().then(() => host.call(String(args[0]), args.slice(1))).then(
      (value) => win.__fcSdkResolve(id, true, value ?? null), (error) => win.__fcSdkResolve(id, false, error.message));
  } };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  return { sdk: win.faceclawSdk, state, host };
}

// ---- the host and the page script ----

test("each call is refused without its manifest permission, and names it", async () => {
  const { sdk, state } = harness({ permissions: [] });
  await assert.rejects(sdk.weather.get(), /"name": "location"/);
  await assert.rejects(sdk.calendar.upcoming(), /"name": "calendar"/);
  await assert.rejects(sdk.notifications.list(), /"name": "notifications"/);
  await assert.rejects(sdk.media.now(), /"name": "media"/);
  await assert.rejects(sdk.media.playPause(), /"name": "media"/);
  assert.deepEqual(state.calls, [], "nothing was read");
});

test("with the permissions the page's calls reach the phone's data", async () => {
  const { sdk, state } = harness();
  assert.equal((await sdk.weather.get()).place, "Here");
  assert.equal((await sdk.media.now()).title, "Song");
  assert.equal(await sdk.media.playPause(), true);
  await sdk.media.next();
  await sdk.media.previous();
  assert.deepEqual(state.calls, [["weather"], ["media"], ["mediaCommand", "playPause"], ["mediaCommand", "next"], ["mediaCommand", "previous"]]);
  for (const feature of ["weather", "calendar", "notifications", "media"]) assert.equal(sdk.supports(feature), true, feature);
});

test("counts fall back to the defaults and stop at the limits", async () => {
  const { sdk, state } = harness();
  const { SDK_CALENDAR_DEFAULT_EVENTS, SDK_CALENDAR_MAX_EVENTS, SDK_CALENDAR_DEFAULT_DAYS, SDK_CALENDAR_MAX_DAYS, SDK_NOTIFICATIONS_DEFAULT, SDK_NOTIFICATIONS_MAX } = hostModule;
  await sdk.calendar.upcoming();
  await sdk.calendar.upcoming({ max: 3, days: 2 });
  await sdk.calendar.upcoming({ max: 9999, days: 9999 });
  await sdk.calendar.upcoming({ max: -1, days: "soon" });
  await sdk.notifications.list();
  await sdk.notifications.list(9999);
  assert.deepEqual(state.calls, [
    ["calendar", SDK_CALENDAR_DEFAULT_EVENTS, SDK_CALENDAR_DEFAULT_DAYS], ["calendar", 3, 2], ["calendar", SDK_CALENDAR_MAX_EVENTS, SDK_CALENDAR_MAX_DAYS],
    ["calendar", SDK_CALENDAR_DEFAULT_EVENTS, SDK_CALENDAR_DEFAULT_DAYS], ["notifications", SDK_NOTIFICATIONS_DEFAULT], ["notifications", SDK_NOTIFICATIONS_MAX],
  ]);
});

test("a music command the host does not know is refused", () => {
  const { host } = harness();
  assert.throws(() => host.call(hostModule.SDK_METHOD.mediaCommand, ["eject"]), /unknown command/);
});

// ---- reading Faceclaw's own code ----

const READY = { phase: "ready", status: "Weather updated.", source: "nws", locationName: "Town", lastUpdatedMs: 0,
  current: { temperatureF: 60, description: "Fair", humidityPercent: 40, windSpeedMph: 3, windDirection: "N", timestampMs: 0, observed: true, condition: "clear", isDaytime: true },
  forecast: [{ name: "Tonight", startTimeMs: 7, temperatureF: 50, shortForecast: "Clear", detailedForecast: "", precipitationPercent: 10, windSpeed: "", windDirection: "", isDaytime: false, condition: "clear" }] };
const EMPTY = { phase: "error", status: "No service.", source: null, locationName: "", current: null, forecast: [], lastUpdatedMs: null };

function phone(over = {}) {
  const world = { now: 1000, weather: READY, refreshed: 0, afterRefresh: null, calendarAllowed: true, events: [], notifications: [], hidden: [],
    access: true, media: { available: true, appName: "Player", playbackState: "paused", title: "Song", artist: "Band", album: "Record", positionMs: 5, durationMs: 9 }, pressed: [], ...over };
  const mocks = {
    "../../../native/weather": { weatherBridge: {
      snapshot: () => world.weather,
      refreshNow: async () => { world.refreshed++; if (world.afterRefresh) world.weather = world.afterRefresh; },
    } },
    "../../../native/calendar-permissions": { ensureCalendarPermission: async () => world.calendarAllowed },
    "../../../native/calendar": { readUpcomingEventsAsync: async (max, windowMs) => { world.asked = [max, windowMs]; return world.events; } },
    "../../../native/notification-icons": { readActiveNotifications: () => world.notifications },
    "../../../native/notification-sources": { shouldShowNotificationOnGlasses: (name) => !world.hidden.includes(name) },
    "../../../native/media-controller": { mediaControllerBridge: {
      accessLabel: "Notification access", hasAccess: () => world.access, snapshot: () => world.media,
      refresh: async () => { world.refreshedMedia = true; },
      playPause: async () => world.pressed.push("playPause"), skipNext: async () => world.pressed.push("next"), skipPrevious: async () => world.pressed.push("previous"),
    } },
  };
  const date = { now: () => world.now };
  const { sdkPhoneData } = loader({ ...globals, Date: date }, mocks)("app/apps/evenhub/sdk/phone-data.ts");
  return { data: sdkPhoneData, world };
}

test("fresh weather is passed on as it is, in the SDK's names", async () => {
  const { data, world } = phone({ weather: { ...READY, lastUpdatedMs: 900 } });
  const weather = await data.weather();
  assert.equal(world.refreshed, 0);
  assert.deepEqual({ place: weather.place, temperatureF: weather.temperatureF, condition: weather.condition, daytime: weather.daytime, updatedMs: weather.updatedMs },
    { place: "Town", temperatureF: 60, condition: "clear", daytime: true, updatedMs: 900 });
  assert.deepEqual(JSON.parse(JSON.stringify(weather.forecast)),
    [{ name: "Tonight", startMs: 7, temperatureF: 50, description: "Clear", condition: "clear", precipitationPercent: 10, daytime: false }]);
});

test("old or missing weather is fetched first, and a phone with none says why", async () => {
  const old = phone({ now: 10 * 60 * 60 * 1000, weather: { ...READY, lastUpdatedMs: 0 } });
  await old.data.weather();
  assert.equal(old.world.refreshed, 1, "weather hours old is refreshed");
  const none = phone({ weather: EMPTY, afterRefresh: EMPTY });
  await assert.rejects(none.data.weather(), /weather: No service\./);
  assert.equal(none.world.refreshed, 1);
});

test("the calendar is read for the days asked, and refused when the phone has not allowed it", async () => {
  const event = { id: 1, title: "Standup", startMs: 5, endMs: 6, allDay: false, location: "Room 2", calendarName: "Work" };
  const { data, world } = phone({ events: [event] });
  assert.deepEqual(JSON.parse(JSON.stringify(await data.calendar(4, 2))), [{ title: "Standup", startMs: 5, endMs: 6, allDay: false, location: "Room 2", calendar: "Work" }]);
  assert.deepEqual(world.asked, [4, 2 * 24 * 60 * 60 * 1000]);
  await assert.rejects(phone({ calendarAllowed: false }).data.calendar(4, 2), /has not allowed/);
});

test("notifications leave out sources the wearer keeps off the glasses", async () => {
  const note = (packageName, appName, title) => ({ key: title, packageName, appName, title, text: "short", bigText: "", postTime: 3 });
  const { data } = phone({ notifications: [note("a", "Mail", "One"), note("b", "Bank", "Two"), { ...note("a", "Mail", "Three"), bigText: "the long text" }], hidden: ["b"] });
  assert.deepEqual(JSON.parse(JSON.stringify(await data.notifications(5))),
    [{ app: "Mail", title: "One", text: "short", postedMs: 3 }, { app: "Mail", title: "Three", text: "the long text", postedMs: 3 }]);
  assert.equal((await data.notifications(1)).length, 1);
});

test("the music player is read and pressed through Faceclaw's bridge, and refused without access", async () => {
  const { data, world } = phone();
  assert.deepEqual(JSON.parse(JSON.stringify(await data.media())),
    { available: true, app: "Player", state: "paused", title: "Song", artist: "Band", album: "Record", positionMs: 5, durationMs: 9 });
  assert.equal(world.refreshedMedia, true);
  for (const command of ["playPause", "next", "previous"]) await data.mediaCommand(command);
  assert.deepEqual(world.pressed, ["playPause", "next", "previous"]);
  const locked = phone({ access: false });
  await assert.rejects(locked.data.media(), /media: Notification access/);
  await assert.rejects(locked.data.mediaCommand("next"), /media: Notification access/);
});
