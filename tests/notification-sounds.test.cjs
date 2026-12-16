const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const { SIGNALS } = loader()('app/ui/signals.ts');

function sounds({ on = true, notifications = [] } = {}) {
  const played = [];
  let shown, now = 10000;
  const load = loader({ Date: { now: () => now } }, {
    '../native/notification-icons': { ALL_NOTIFICATIONS: 1, readActiveNotifications: () => notifications },
    './dashboard-settings': { notificationSoundsSetting: { get: () => on } },
    './sound-desk': { soundDesk: { play: (kind, steps) => { assert.equal(kind, 'notification'); played.push(steps); } } },
    './sound-effects': { buildSoundSequencePayload: (steps) => steps },
    './signals': { isSignal: (name) => SIGNALS.includes(name), signalSteps: (signal) => signal },
  });
  const module = load('app/ui/notification-sounds.ts');
  module.startNotificationSounds({ onNotificationShown: (listener) => { shown = listener; } });
  const name = (steps) => ['message', 'call', ...SIGNALS].find((kind) => module.notificationSteps(kind) === steps);
  return { show: (key) => shown(key), names: () => played.map(name), wait: (ms) => { now += ms; } };
}

test('messages, calls and the rest each have a sound, on Android and iPhone', () => {
  const categories = { a: 'msg', b: 'email', c: 'call', d: 'progress', e: '4', f: '1', g: '' };
  const env = sounds({ notifications: Object.entries(categories).map(([key, category]) => ({ key, category })) });
  for (const key of [...Object.keys(categories), 'gone']) { env.show(key); env.wait(5000); }
  assert.deepEqual(env.names(), ['message', 'message', 'call', 'attention', 'message', 'call', 'attention', 'attention']);
});

test('an alarm or an error is an alert, and a host can ask for any signal', () => {
  const categories = { a: 'alarm', b: 'err', c: 'needs-input', d: 'yes', e: 'no' };
  const env = sounds({ notifications: Object.entries(categories).map(([key, category]) => ({ key, category })) });
  for (const key of Object.keys(categories)) { env.show(key); env.wait(5000); }
  assert.deepEqual(env.names(), ['alert', 'alert', 'needs-input', 'yes', 'no']);
});

test('several at once make one sound, and the setting turns them off', () => {
  const env = sounds();
  env.show('a'); env.wait(300); env.show('b'); env.wait(300); env.show('c');
  assert.equal(env.names().length, 1);
  const off = sounds({ on: false });
  off.show('a');
  assert.equal(off.names().length, 0);
});

function finder(presence = { connected: true, worn: false }) {
  let tick = null, changed = null, now = 10000;
  const played = [];
  const load = loader({ Date: { now: () => now }, setInterval: (run) => { tick = run; return 1; }, clearInterval: () => { tick = null; } }, {
    '../g2/glasses-presence': { getGlassesPresence: () => presence, onGlassesPresenceChanged: (cb) => { changed = cb; return () => { changed = null; }; } },
    './sound-desk': { soundDesk: { play: (kind, payload) => { assert.equal(kind, 'alarm'); played.push(payload); } } },
  });
  const { glassesFinder } = load('app/ui/glasses-finder.ts');
  return { it: glassesFinder, played, steps: load('app/ui/sound-effects.ts').payloadSteps,
    pass: (ms) => { for (const end = now + ms; now < end;) { now += 2000; tick?.(); } }, become: (next) => changed(next) };
}

test('the glasses chirp until they are put on', () => {
  const env = finder();
  assert.equal(env.it.start(), null);
  assert.equal(env.played.length, 1, 'at once');
  env.pass(10000);
  assert.equal(env.played.length, 6);
  env.become({ connected: true, worn: true });
  assert.equal(env.it.isOn(), false);
  env.pass(10000);
  assert.equal(env.played.length, 6);
});

test('they do not chirp on a head, out of reach, or for ever', () => {
  assert.match(finder({ connected: true, worn: true }).it.start(), /wearing/);
  assert.match(finder({ connected: false, worn: null }).it.start(), /not connected/);
  const env = finder({ connected: true, worn: null });
  assert.equal(env.it.start(), null, 'not known yet whether they are worn');
  env.pass(6 * 60 * 1000);
  assert.equal(env.it.isOn(), false);
  assert.ok(env.played.length <= 151);
});

test('a chirp fits one message', () => {
  const env = finder();
  env.it.start();
  const steps = env.steps(env.played[0]);
  assert.ok(steps.length < 48);
  assert.equal(steps.at(-1).duty, 0);
});
