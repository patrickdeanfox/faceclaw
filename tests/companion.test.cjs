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
  let tick = null, now = 1000, renders = 0;
  const poses = [];
  const { Companion } = loader({ Date: { now: () => now }, setInterval: (run) => { tick = run; return 1; }, clearInterval: () => { tick = null; } }, {
    '../../graphics/image': graphics, '../halo/halo': { HALO_MARGIN: 20 },
    '../shell/geometry': { appViewportRect: () => ({ x: 0, y: 96, width: 576, height: 288 }), minWindowHeight: () => 288, minWindowTop: () => 96 },
    './blob': { drawCompanion: (...args) => poses.push(args) },
  })('app/ui/companion/companion.ts');
  const it = new Companion(() => renders++);
  return { it, poses, renders: () => renders, moving: () => tick !== null, pass: (ms) => { for (const end = now + ms; now < end;) { now += 200; tick?.(); } } };
}

test('it goes on moving while the assistant works, and comes to rest after an answer', () => {
  const env = companion();
  env.it.paint({});
  assert.equal(env.poses.length, 0, 'nothing before it has a mood');
  env.it.feel('thinking');
  env.pass(10000);
  assert.equal(env.moving(), true);
  env.it.feel('done');
  env.pass(10000);
  assert.equal(env.moving(), false);
  const renders = env.renders();
  env.pass(10000);
  assert.equal(env.renders(), renders, 'a still companion costs no pictures');
  env.it.paint({});
  assert.equal(env.poses.length, 1);
  env.it.feel('thinking');
  env.it.stop();
  assert.equal(env.moving(), false);
  env.it.paint({});
  assert.equal(env.poses.length, 1);
});
