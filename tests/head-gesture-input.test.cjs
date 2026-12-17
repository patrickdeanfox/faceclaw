const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const SAMPLE_MS = 40;
const TICK_MS = 250;
const RADIANS = Math.PI / 180;
const RING = 2;

/** The service over a fake accelerometer, clock and timers. */
function setup({ wanted = true, usedByOthers = false } = {}) {
  const world = { now: 10_000, wanted, usedByOthers, listeners: [] };
  const calls = [], injected = [], logs = [], timers = new Map();
  let timerId = 0;
  const imu = {
    addImuListener(listener) {
      calls.push('listen');
      world.listeners.push(listener);
      return () => { calls.push('unlisten'); world.listeners = world.listeners.filter((other) => other !== listener); };
    },
    setImuReportEnabled(on) { calls.push(on ? 'on' : 'off'); },
  };
  const { HeadGestureInput } = loader({
    Date: { now: () => world.now },
    setInterval: (callback) => { timers.set(++timerId, callback); return timerId; },
    clearInterval: (id) => { timers.delete(id); },
  }, { '../native/imu': imu })('app/g2/head-gesture-input.ts');
  const input = new HeadGestureInput({
    wanted: () => world.wanted, usedByOthers: () => world.usedByOthers,
    inject: (kind) => injected.push(kind), log: (line) => logs.push(line),
  });
  const tick = (ms = TICK_MS) => { world.now += ms; for (const callback of [...timers.values()]) callback(); };
  /** Feeds a head whose pitch and roll follow pose(ms) for `lengthMs`, the way the glasses report it. */
  const play = (lengthMs, pose, source = 1) => {
    for (let ms = 0; ms < lengthMs; ms += SAMPLE_MS) {
      world.now += SAMPLE_MS;
      const [pitch, roll] = pose(ms);
      const reading = { x: Math.sin(pitch * RADIANS), y: Math.cos(pitch * RADIANS) * Math.sin(roll * RADIANS),
        z: Math.cos(pitch * RADIANS) * Math.cos(roll * RADIANS), source };
      for (const listener of [...world.listeners]) listener(reading);
    }
  };
  return { world, input, calls, injected, logs, timers, tick, play };
}

const level = () => [0, 0];
const nod = (ms) => [ms < 300 ? -20 : 0, 0];
const tiltRight = (ms) => [0, ms < 300 ? 20 : 0];

test('nothing is listened to or switched on until the setting is on, and all of it ends when it is off', () => {
  const env = setup();
  assert.deepEqual([env.calls, env.timers.size], [[], 0]);
  env.input.setEnabled(true);
  assert.deepEqual([env.calls, env.timers.size], [['listen', 'on'], 1]);
  env.input.setEnabled(true);
  assert.deepEqual([env.calls.length, env.timers.size], [2, 1]);
  env.input.setEnabled(false);
  assert.deepEqual([env.calls, env.timers.size], [['listen', 'on', 'unlisten', 'off'], 0]);
  env.input.setEnabled(false);
  assert.equal(env.calls.length, 4);
});

test('the stream follows what is wanted, and is left on while something else uses it', () => {
  const env = setup({ wanted: false });
  env.input.setEnabled(true);
  assert.deepEqual(env.calls, []);
  env.world.wanted = true; env.tick();
  assert.deepEqual(env.calls, ['listen', 'on']);
  env.world.wanted = false; env.world.usedByOthers = true; env.tick();
  assert.deepEqual(env.calls, ['listen', 'on', 'unlisten']);
  env.world.wanted = true; env.world.usedByOthers = false; env.tick();
  env.world.wanted = false; env.tick();
  assert.deepEqual(env.calls.slice(3), ['listen', 'on', 'unlisten', 'off']);
});

test('a nod taps, two nods double tap, a tilt to the right swipes down', () => {
  const env = setup();
  env.input.setEnabled(true);
  env.play(1000, level);
  env.play(300, nod); env.play(1500, level);
  assert.deepEqual(env.injected, ['click']);
  env.play(500, nod); env.play(200, level); env.play(300, nod); env.play(1500, level);
  assert.deepEqual(env.injected, ['click', 'double-click']);
  env.play(400, tiltRight); env.play(1000, level);
  assert.deepEqual(env.injected, ['click', 'double-click', 'scroll-down']);
  assert.deepEqual(env.logs, ['head gesture: nod', 'head gesture: double-nod', 'head gesture: tilt-right']);
});

test('a waiting nod is sent by the timer when no more samples come', () => {
  const env = setup();
  env.input.setEnabled(true);
  env.play(1000, level); env.play(700, nod);
  assert.deepEqual(env.injected, []);
  for (let waited = 0; waited < 1500; waited += TICK_MS) env.tick();
  assert.deepEqual(env.injected, ['click']);
});

test('the ring\'s readings, and a second temple\'s, are ignored', () => {
  const env = setup();
  env.input.setEnabled(true);
  env.play(1000, level); // locks onto the right temple (1)
  env.play(400, nod, RING); env.play(400, nod, 3); env.play(1500, level);
  assert.deepEqual(env.injected, []);
  env.play(300, nod, 1); env.play(1500, level);
  assert.deepEqual(env.injected, ['click']);
});

test('a stream that goes quiet is asked for again, and said so once', () => {
  const env = setup();
  env.input.setEnabled(true);
  env.play(1000, level);
  for (let waited = 0; waited < 7000; waited += TICK_MS) env.tick();
  assert.equal(env.calls.filter((call) => call === 'on').length, 3);
  assert.equal(env.logs.filter((line) => line.includes('no accelerometer samples')).length, 1);
  env.play(1000, level);
  env.play(300, nod); env.play(1500, level);
  assert.deepEqual(env.injected, ['click']);
});
