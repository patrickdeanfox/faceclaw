// Location for SDK apps: the page-side calls (app/apps/evenhub/sdk/shim.ts),
// the made-up place or route a developer can put in place of the GPS
// (app/apps/evenhub/fake-location.ts), and the session answering the stock
// location calls from it. The real GPS path is not exercised here.
const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { loader } = require("./helpers/load-typescript.cjs");

const { FACECLAW_SDK_SCRIPT } = loader({ Math, Number, Array, Object })("app/apps/evenhub/sdk/shim.ts");
const fake = loader({ Math, Number, Array, Object, String })("app/apps/evenhub/fake-location.ts");

const WESTMINSTER = { latitude: 51.5007, longitude: -0.1246 };
/** One degree of latitude on the sphere the module uses, in meters. */
const METERS_PER_DEGREE_LATITUDE = (Math.PI / 180) * 6371000;
const NOW = 1700000000000;
const plain = (value) => JSON.parse(JSON.stringify(value));

// ---- the description text ----

test("empty text is off, one point is a place, several are a route", () => {
  assert.equal(fake.parseFakeLocation("").kind, "off");
  assert.equal(fake.parseFakeLocation("   ").kind, "off");
  assert.deepEqual(plain(fake.parseFakeLocation("51.5007, -0.1246")), { kind: "place", point: WESTMINSTER });
  const route = fake.parseFakeLocation("0,0; 1,0; 1 1");
  assert.equal(route.kind, "route");
  assert.equal(route.points.length, 3);
  assert.equal(route.speedMps, fake.FAKE_LOCATION.defaultSpeedMps);
  assert.ok(Math.abs(route.lengthMeters - 2 * METERS_PER_DEGREE_LATITUDE) < 50, "one degree north then one degree east at 1 N");
});

test("a speed can lead the text, and must be sensible", () => {
  assert.equal(fake.parseFakeLocation("speed 5; 0,0; 1,0").speedMps, 5);
  assert.equal(fake.parseFakeLocation("speed=12.5;0,0;1,0").speedMps, 12.5);
  assert.equal(fake.parseFakeLocation("speed 0; 0,0; 1,0").kind, "error");
  assert.equal(fake.parseFakeLocation("speed 9999; 0,0; 1,0").kind, "error");
});

test("GPX text gives its track, route and way points in order", () => {
  const gpx = '<gpx><trk><trkseg><trkpt lat="10" lon="20"><ele>1</ele></trkpt> <trkpt lon=\'21\' lat=\'10.5\'/></trkseg></trk><wpt lat="11" lon="22"/></gpx>';
  assert.deepEqual(plain(fake.parseFakeLocation(gpx).points), [
    { latitude: 10, longitude: 20 }, { latitude: 10.5, longitude: 21 }, { latitude: 11, longitude: 22 },
  ]);
  assert.equal(fake.parseFakeLocation("<gpx></gpx>").kind, "error");
  assert.equal(fake.parseFakeLocation('<trkpt lat="x" lon="1">').kind, "error");
});

test("text that is not coordinates is an error that names the bad part", () => {
  for (const text of ["hello", "91, 0", "0, 181", "1,2,3", "1", "0,0; nope"]) {
    const plan = fake.parseFakeLocation(text);
    assert.equal(plan.kind, "error", text);
    assert.ok(plan.message.length > 0);
    assert.equal(fake.fakeFixAt(plan, 0, NOW), null);
  }
  assert.match(fake.parseFakeLocation("0,0; nope").message, /nope/);
});

// ---- the fix a plan gives ----

test("a place stands still with a good accuracy", () => {
  assert.deepEqual(plain(fake.fakeFixAt(fake.parseFakeLocation("51.5007,-0.1246"), 99999, NOW)), {
    ...WESTMINSTER, accuracyMeters: fake.FAKE_LOCATION.accuracyMeters, bearingDeg: null, speedMps: 0, timestampMs: NOW,
  });
});

test("a route is walked at its speed, turns at its corners, and stops at its end", () => {
  // North one degree, then east; 1000 m/s is not allowed, so use the top speed.
  const speed = fake.FAKE_LOCATION.maxSpeedMps;
  const plan = fake.parseFakeLocation(`speed ${speed}; 0,0; 1,0; 1,1`);
  const start = fake.fakeFixAt(plan, 0, NOW);
  assert.deepEqual([start.latitude, start.longitude, start.speedMps], [0, 0, speed]);
  assert.ok(Math.abs(start.bearingDeg) < 0.001, "heading north");
  const halfLegMs = (METERS_PER_DEGREE_LATITUDE / 2 / speed) * 1000;
  const half = fake.fakeFixAt(plan, halfLegMs, NOW);
  assert.ok(Math.abs(half.latitude - 0.5) < 0.0001 && half.longitude === 0);
  const second = fake.fakeFixAt(plan, halfLegMs * 2.5, NOW);
  assert.equal(second.latitude, 1);
  assert.ok(second.longitude > 0 && second.longitude < 1);
  assert.ok(Math.abs(second.bearingDeg - 90) < 1, "heading east");
  const end = fake.fakeFixAt(plan, 1e12, NOW);
  assert.deepEqual([end.latitude, end.longitude, end.speedMps, end.bearingDeg], [1, 1, 0, null]);
});

test("a repeated point in a route does not break it", () => {
  const plan = fake.parseFakeLocation("0,0; 0,0; 0,1");
  const fix = fake.fakeFixAt(plan, 1000, NOW);
  assert.ok(Number.isFinite(fix.latitude) && Number.isFinite(fix.longitude) && fix.longitude > 0);
});

test("a source restarts its route when the text changes, and only then", () => {
  const source = new fake.FakeLocationSource();
  assert.equal(source.fix("", NOW), null);
  const text = "speed 100; 0,0; 1,0";
  assert.equal(source.fix(text, NOW).latitude, 0);
  const later = source.fix(` ${text} `, NOW + 10000).latitude;
  assert.ok(later > 0, "the same text keeps walking");
  assert.equal(source.fix("speed 100; 5,5; 6,5", NOW + 20000).latitude, 5);
  assert.equal(source.fix("rubbish", NOW + 30000), null);
});

test("each kind of plan has a one-line description", () => {
  assert.match(fake.describeFakeLocation(fake.parseFakeLocation("")), /^Off/);
  assert.match(fake.describeFakeLocation(fake.parseFakeLocation("51.5007,-0.1246")), /51\.50070, -0\.12460/);
  assert.match(fake.describeFakeLocation(fake.parseFakeLocation("0,0;1,0")), /2 points, 111\.19 km at 1\.4 m\/s/);
});

// ---- the page-side calls ----

function page({ fix = { latitude: 1, longitude: 2, accuracy: 5, timestamp: NOW }, started = true } = {}) {
  const calls = [];
  const win = { JSON, Promise, Array, Object, Error, String, Math, Number, Int16Array, Date, isFinite,
    console: { log() {}, info() {}, warn() {}, error() {} }, setInterval: () => 1, clearInterval() {}, addEventListener() {} };
  win.window = win;
  win.__faceclawEvenHub = { postMessage() {} };
  win.flutter_inappwebview = { callHandler(name, json) {
    const message = JSON.parse(json);
    calls.push(message);
    if (message.method === "getAppLocation") return Promise.resolve(fix);
    if (message.method === "startAppLocationUpdates") return Promise.resolve(started);
    return Promise.resolve(true);
  } };
  vm.createContext(win);
  vm.runInContext(FACECLAW_SDK_SCRIPT, win);
  const push = (data) => win._listenEvenAppMessage({ method: "appLocationChanged", data });
  return { sdk: win.faceclawSdk, calls, push };
}

test("get gives one reading with nulls for what the phone left out", async () => {
  const { sdk, calls } = page();
  assert.deepEqual(plain(await sdk.location.get()), { latitude: 1, longitude: 2, accuracy: 5, speed: null, heading: null, time: NOW });
  assert.equal(calls[0].method, "getAppLocation");
  assert.equal(sdk.supports("location"), true);
});

test("get rejects when the phone gives nothing", async () => {
  const { sdk } = page({ fix: null });
  await assert.rejects(sdk.location.get(), /no location; declare the location permission/);
});

test("watch starts the stream, passes readings on, and stops it when the last watcher stops", async () => {
  const { sdk, calls, push } = page();
  const seen = [];
  const stopFirst = await sdk.location.watch((fix) => seen.push(plain(fix)));
  const stopSecond = await sdk.location.watch(() => {}, { intervalMs: 250 });
  push({ latitude: 3, longitude: 4, accuracy: 8, speed: 1.5, heading: 90, timestamp: NOW });
  assert.deepEqual(seen, [{ latitude: 3, longitude: 4, accuracy: 8, speed: 1.5, heading: 90, time: NOW }]);
  stopFirst();
  stopFirst();
  push({ latitude: 5, longitude: 6 });
  assert.equal(seen.length, 1, "a stopped watcher hears nothing more");
  assert.equal(calls.some((call) => call.method === "stopAppLocationUpdates"), false, "another watcher is still on");
  stopSecond();
  assert.deepEqual(calls.map((call) => [call.method, call.data && call.data.intervalMs]), [
    ["startAppLocationUpdates", 1000], ["startAppLocationUpdates", 250], ["stopAppLocationUpdates", undefined],
  ]);
});

test("watch rejects when the phone refuses, and leaves no listener behind", async () => {
  const { sdk, calls, push } = page({ started: false });
  const seen = [];
  await assert.rejects(sdk.location.watch((fix) => seen.push(fix)), /no location/);
  push({ latitude: 1, longitude: 1 });
  assert.deepEqual(seen, []);
  assert.equal(calls.filter((call) => call.method === "stopAppLocationUpdates").length, 1);
});

// ---- the session, with Developer > Fake location set ----

function session({ permissions = [{ name: "location" }], fakeText = "" } = {}) {
  const state = { fakeText, intervals: [], cleared: [], permissionAsks: 0, gpsReads: 0, clock: NOW };
  const face = { lineHeight: 27, measureLine: (text) => text.length * 10, wrap: (text) => text.split("\n"), drawText() {}, drawTextWrapped() {} };
  const load = loader({
    global: { isIOS: true }, Promise, Math, Number,
    Date: { now: () => state.clock },
    setTimeout: () => 1, clearTimeout() {},
    setInterval: (fn, ms) => { state.intervals.push({ fn, ms }); return state.intervals.length; },
    clearInterval: (id) => { state.cleared.push(id); },
  }, {
    "@nativescript/core": { ApplicationSettings: { getString: (_key, fallback) => fallback, setString() {} } },
    "upng-js": require("upng-js"),
    "../../graphics/evenhub-font": { EvenHubFont: { get: () => face } },
    "./fonts": { containerFace: () => face, availableFontFamilies: () => [], measureContainerText: () => ({ width: 0, lineHeight: 27 }) },
    "../../ui/dashboard-settings": { developerFakeLocationSetting: { get: () => state.fakeText } },
    "../../ui/sound-effects": {}, "./api-key-dialog": {}, "./sdk/ai": {},
    "./mic-router": { evenHubMicRouter: {} }, "./imu-router": { evenHubImuRouter: {} },
    "./compass-router": { evenHubCompassRouter: {} }, "../../assistant/tool-registry": {},
    "../../native/location": { getCurrentLocation: () => { state.gpsReads++; return Promise.resolve({ latitude: 40, longitude: -74, accuracyMeters: 12, timestampMs: NOW }); } },
    "../../native/location-tracker": {},
    "../../native/location-permissions": { ensureFineLocationPermission: () => { state.permissionAsks++; return Promise.resolve(true); } },
    "../../native/image-rgba": { decodeImageRgba: () => null },
  });
  const api = load("app/apps/evenhub/session.ts");
  const made = new api.EvenHubSession({ name: "Probe", packageId: "test.location", permissions }, "/test/dist", () => {}, "");
  made.attachWindow({ requestRender() {}, windowId: "probe", closeWindow() {} });
  const web = vm.createContext({ Promise, Map, Date, console });
  web.window = web;
  web.__faceclawEvenHub = { postMessage: (name, args, id) => made.handleBridgeCall(name, args, id) };
  made.attachWebView({ evaluateJs: (script) => vm.runInContext(script, web), destroy() {} });
  vm.runInContext(api.EVENHUB_BRIDGE_INJECT_SCRIPT, web);
  const pushed = [];
  web._listenEvenAppMessage = (value) => {
    const message = typeof value === "string" ? JSON.parse(value) : value;
    if (message.method === "appLocationChanged") pushed.push(plain(message.data));
  };
  const call = (method, data = {}) => web.flutter_inappwebview.callHandler("evenAppMessage", JSON.stringify({ method, data }));
  return { state, call, pushed };
}

test("with the fake off, the session reads the real GPS after asking for permission", async () => {
  const h = session();
  assert.deepEqual(plain(await h.call("getAppLocation")), { latitude: 40, longitude: -74, accuracy: 12, timestamp: NOW });
  assert.deepEqual([h.state.permissionAsks, h.state.gpsReads], [1, 1]);
});

test("a fake place answers the one-shot call without touching the GPS or its permission", async () => {
  const h = session({ fakeText: "51.5007, -0.1246" });
  assert.deepEqual(plain(await h.call("getAppLocation")), { ...WESTMINSTER, accuracy: 5, timestamp: NOW });
  assert.deepEqual([h.state.permissionAsks, h.state.gpsReads], [0, 0]);
});

test("an app that declares no location permission gets nothing, fake or not", async () => {
  const h = session({ permissions: [], fakeText: "51.5007, -0.1246" });
  assert.equal(await h.call("getAppLocation"), null);
  assert.equal(await h.call("startAppLocationUpdates"), false);
  assert.equal(h.state.intervals.length, 0);
});

test("a fake route feeds the subscription at the asked pace until it is stopped", async () => {
  const h = session({ fakeText: "speed 100; 0,0; 1,0" });
  assert.equal(await h.call("startAppLocationUpdates", { intervalMs: 50 }), true);
  assert.equal(await h.call("startAppLocationUpdates"), true, "a second start joins the first");
  assert.equal(h.state.intervals.length, 1);
  assert.equal(h.state.intervals[0].ms, 200, "never faster than the real tracker's floor");
  h.state.intervals[0].fn();
  h.state.clock += 10000;
  h.state.intervals[0].fn();
  assert.equal(h.pushed.length, 2);
  assert.deepEqual([h.pushed[0].latitude, h.pushed[0].speed, h.pushed[0].accuracy], [0, 100, 5]);
  assert.ok(Math.abs(h.pushed[0].heading) < 0.001);
  assert.ok(h.pushed[1].latitude > 0.008 && h.pushed[1].latitude < 0.01, "1 km north after ten seconds");
  // Turned off in the Developer page mid-run: nothing more is sent.
  h.state.fakeText = "";
  h.state.intervals[0].fn();
  assert.equal(h.pushed.length, 2);
  assert.equal(await h.call("stopAppLocationUpdates"), true);
  assert.deepEqual(h.state.cleared, [1]);
  assert.equal(h.state.permissionAsks, 0);
});
