const test = require('node:test');
const assert = require('node:assert/strict');

// The detector only imports the pure IMU helpers, so it loads on its own.
const { HeadGestureDetector } = require('./helpers/load-typescript.cjs').loader()('app/g2/head-gestures.ts');

const SAMPLE_MS = 40;
const RADIANS = Math.PI / 180;

/** A reading for a head pitched up (positive) and rolled to the right (positive), in degrees. */
function reading(pitch, roll) {
  return { x: Math.sin(pitch * RADIANS), y: Math.cos(pitch * RADIANS) * Math.sin(roll * RADIANS), z: Math.cos(pitch * RADIANS) * Math.cos(roll * RADIANS) };
}

/** Feeds a head whose pitch and roll follow `pose(ms)`; every gesture it finds, with its time. */
function run(detector, fromMs, toMs, pose) {
  const found = [];
  for (let ms = fromMs; ms < toMs; ms += SAMPLE_MS) {
    const [pitch, roll] = pose(ms - fromMs);
    const gesture = detector.sample(reading(pitch, roll), ms);
    if (gesture) found.push([gesture, ms]);
  }
  return found;
}

const level = () => [0, 0];
/** A nod: the head dips for 300 ms. */
const nod = (ms) => [ms >= 0 && ms < 300 ? -20 : 0, 0];
/** A tilt to one side (+1 right, -1 left): the head leans for 300 ms. */
const tilt = (side) => (ms) => [0, ms >= 0 && ms < 300 ? 20 * side : 0];

/** A detector that has been resting level for a moment. */
function resting() {
  const detector = new HeadGestureDetector();
  run(detector, 0, 1000, level);
  return detector;
}

test('a nod is a gesture only once it is clear no second nod follows', () => {
  const detector = resting();
  const found = run(detector, 1000, 3000, nod);
  assert.equal(found.length, 1);
  assert.equal(found[0][0], 'nod');
  assert.ok(found[0][1] >= 1000 + 300 + 700, `nod came at ${found[0][1]}, before the wait for a second nod ran out`);
});

test('two quick nods are one double nod, never a nod as well', () => {
  const detector = resting();
  const found = run(detector, 1000, 4000, (ms) => nod(ms < 500 ? ms : ms - 500));
  assert.deepEqual(found.map(([gesture]) => gesture), ['double-nod']);
});

test('two nods far apart are two nods', () => {
  const detector = resting();
  const found = run(detector, 1000, 6000, (ms) => (ms < 2000 ? nod(ms) : nod(ms - 2500)));
  assert.deepEqual(found.map(([gesture]) => gesture), ['nod', 'nod']);
});

test('a tilt to a shoulder is tilt-right or tilt-left, at once', () => {
  for (const [side, expected] of [[1, 'tilt-right'], [-1, 'tilt-left']]) {
    const detector = resting();
    const found = run(detector, 1000, 3000, tilt(side));
    assert.deepEqual(found.map(([gesture]) => gesture), [expected]);
    assert.ok(found[0][1] < 1000 + 700, `${expected} waited for a second one`);
  }
});

test('a nod does not tilt and a tilt does not nod', () => {
  const nodding = run(resting(), 1000, 3000, nod);
  const tilting = run(resting(), 1000, 3000, tilt(1));
  assert.deepEqual(nodding.map(([gesture]) => gesture), ['nod']);
  assert.deepEqual(tilting.map(([gesture]) => gesture), ['tilt-right']);
});

test('looking down and staying there is no gesture, going down or coming back', () => {
  const detector = resting();
  const slowly = (ms) => [Math.max(-30, -ms / 100), 0];
  assert.deepEqual(run(detector, 1000, 6000, slowly), []);
  assert.deepEqual(run(detector, 6000, 12000, (ms) => [Math.min(0, -30 + ms / 100), 0]), []);
});

test('a lean held longer than a gesture takes becomes the new rest', () => {
  const detector = resting();
  assert.deepEqual(run(detector, 1000, 5000, (ms) => [ms < 3000 ? -20 : 0, 0]), []);
  // The head is level again, and a nod from there still works.
  assert.deepEqual(run(detector, 5000, 8000, nod).map(([gesture]) => gesture), ['nod']);
});

test('small movements of the head are no gesture', () => {
  const detector = resting();
  const bobbing = (ms) => [5 * Math.sin(ms / 150), 5 * Math.sin(ms / 220)];
  assert.deepEqual(run(detector, 1000, 8000, bobbing), []);
});

test('the firmware\'s empty samples are ignored', () => {
  const detector = resting();
  for (let ms = 1000; ms < 2000; ms += SAMPLE_MS) assert.equal(detector.sample({ x: 0, y: 0, z: 0 }, ms), null);
  assert.deepEqual(run(detector, 2000, 4000, tilt(-1)).map(([gesture]) => gesture), ['tilt-left']);
});

test('settle gives a waiting nod once its wait is over, without another sample', () => {
  const detector = resting();
  assert.deepEqual(run(detector, 1000, 1700, nod), []);
  assert.equal(detector.settle(1800), null);
  assert.equal(detector.settle(2600), 'nod');
  assert.equal(detector.settle(2700), null);
});

test('reset forgets a waiting nod and the rest level', () => {
  const detector = resting();
  run(detector, 1000, 1700, nod);
  detector.reset();
  assert.equal(detector.settle(5000), null);
  // The head now rests nose-down; that is the new level, not a nod.
  assert.deepEqual(run(detector, 5000, 8000, () => [-25, 0]), []);
});
