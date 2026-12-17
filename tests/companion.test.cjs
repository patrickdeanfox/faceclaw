const test = require('node:test');
const assert = require('node:assert/strict');
const graphics = require('../.test-build/app/graphics/image.js');
const { loader } = require('./helpers/load-typescript.cjs');

const { poseAt } = loader()('app/ui/companion/poses.ts');
const { MOODS } = loader()('app/ui/voice-moods.ts');
const { drawCompanion } = loader({}, { '../../graphics/image': graphics })('app/ui/companion/blob.ts');
const ALL = ['resting', ...MOODS];

test('it has a pose for every mood its voice has, and keeps inside its square all along', () => {
  const size = 60, margin = 20;
  for (const mood of ALL) {
    for (let t = 0; t < 4; t += 0.2) {
      const image = new graphics.GrayImage(size + 2 * margin, size + 2 * margin, 0);
      drawCompanion(image, margin, margin, size, poseAt(mood, t));
      let lit = 0;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          if (image.getPixel(x, y) === 0) continue;
          lit++;
          assert.ok(x >= margin && x < margin + size && y >= margin && y < margin + size, `${mood} at ${t}: ${x},${y}`);
        }
      }
      assert.ok(lit > 300, `${mood} at ${t}: ${lit} pixels`);
    }
  }
});

test('the moods look different from one another', () => {
  const seen = new Map();
  for (const mood of ALL) {
    const image = new graphics.GrayImage(88, 88, 0);
    drawCompanion(image, 0, 0, 88, poseAt(mood, 2));
    const look = Buffer.from(image.pixels).toString('base64');
    assert.ok(!seen.has(look), `${mood} looks like ${seen.get(look)}`);
    seen.set(look, mood);
  }
});

function companion() {
  let tick = null, now = 1000, renders = 0, kept = true, halo = true;
  const poses = [];
  const { Companion } = loader({ Date: { now: () => now }, setInterval: (run) => { tick = run; return 1; }, clearInterval: () => { tick = null; } }, {
    '../../graphics/image': graphics, '../halo/halo': { haloStyle: () => halo }, '../dashboard-settings': { assistantCompanionSetting: { get: () => kept } },
    './blob': { drawCompanion: (...args) => poses.push(args) },
  })('app/ui/companion/companion.ts');
  const it = new Companion(() => renders++);
  return { it, poses, keep: (on) => { kept = on; }, style: (on) => { halo = on; }, renders: () => renders, moving: () => tick !== null,
    pass: (ms) => { for (const end = now + ms; now < end;) { now += 200; tick?.(); } } };
}

test('it goes on moving while the assistant works, and comes to rest after an answer', () => {
  const env = companion();
  env.it.paint({}, 0, 0, 64);
  assert.equal(env.poses.length, 0, 'nothing before it has a mood');
  env.it.feel('thinking');
  env.pass(20000);
  assert.equal(env.moving(), true);
  env.it.feel('listening');
  env.pass(5000);
  assert.equal(env.moving(), true);
  env.pass(6000);
  assert.equal(env.moving(), false, 'a long wait costs no pictures');
  env.it.feel('done');
  env.pass(10000);
  const renders = env.renders();
  env.it.feel('done');
  env.pass(10000);
  assert.equal(env.renders(), renders, 'the same mood again does not start it anew');
  env.it.paint({}, 7, 8, 64);
  assert.deepEqual(env.poses[0].slice(1, 4), [7, 8, 64]);
  env.it.feel('thinking');
  env.it.stop();
  assert.equal(env.moving(), false);
  env.it.paint({}, 0, 0, 64);
  assert.equal(env.poses.length, 1);
});

test('it stays away when the wearer keeps none, and in the boxed style', () => {
  const env = companion();
  env.it.feel('thinking');
  assert.equal(env.it.shown, true);
  env.keep(false);
  env.it.feel('thinking');
  assert.equal(env.it.shown, false);
  assert.equal(env.moving(), false);
  env.keep(true);
  env.style(false);
  env.it.feel('thinking');
  assert.equal(env.it.shown, false);
});

const canvas = loader()('app/apps/evenhub/sdk/canvas.ts');

test('an app draws it in any mood; a wrong mood, size or time is left out', () => {
  const paint = (...op) => canvas.paintSdkFrame([['cp', ...op]], { width: 200, height: 200 }, () => null);
  for (const mood of ALL) {
    const { image, skipped } = paint(10, 10, 64, 400, mood);
    assert.equal(skipped, 0, mood);
    assert.ok(image.to8bppBuffer().some((value) => value > 200), mood);
  }
  for (const op of [[10, 10, 64, 0, 'angry'], [10, 10, 10, 0, 'done'], [10, 10, 999, 0, 'done'], [10, 10, 64, -1, 'done'], [10, 10, 64, 0]]) {
    assert.equal(paint(...op).skipped, 1, JSON.stringify(op));
  }
});
