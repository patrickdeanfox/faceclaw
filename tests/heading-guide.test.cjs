const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const COMPASS_CHANGED = 15;

test('degrees off go the short way round, minus when facing left of the target', () => {
  const { degreesOff } = loader()('app/ui/guides/bearing.ts');
  assert.equal(degreesOff(350, 0), -10);
  assert.equal(degreesOff(10, 350), 20);
  assert.equal(degreesOff(0, 0), 0);
  assert.equal(degreesOff(180, 0), 180);
  assert.equal(degreesOff(90, 300), 150);
});

test('which way to turn: steady at the edge of the target and behind the wearer', () => {
  const { turnFor } = loader()('app/ui/guides/bearing.ts');
  assert.equal(turnFor(-40, null), 'right');
  assert.equal(turnFor(40, null), 'left');
  assert.equal(turnFor(12, 'left'), 'left');
  assert.equal(turnFor(9, 'left'), 'none');
  assert.equal(turnFor(12, 'none'), 'none');
  assert.equal(turnFor(16, 'none'), 'left');
  assert.equal(turnFor(-178, 'left'), 'left');
  assert.equal(turnFor(178, 'right'), 'right');
});

test('sounds come sooner the further there is to turn, at most two a second, each shorter than its gap', () => {
  const load = loader();
  const { turnSoundEveryMs, TURN_SOUNDS, ON_TARGET_SOUND } = load('app/ui/guides/bearing.ts');
  const { phraseDurationMs } = load('app/ui/sound-effects.ts');
  assert.ok(turnSoundEveryMs(20) > turnSoundEveryMs(60));
  assert.equal(turnSoundEveryMs(-60), turnSoundEveryMs(60));
  assert.equal(turnSoundEveryMs(90), turnSoundEveryMs(180));
  assert.ok(turnSoundEveryMs(180) >= 500);
  for (const sound of [TURN_SOUNDS.left, TURN_SOUNDS.right, ON_TARGET_SOUND]) assert.ok(phraseDurationMs(sound) < turnSoundEveryMs(180) / 2);
  const highest = (steps) => Math.max(...steps.map((step) => step.freq));
  assert.ok(highest(TURN_SOUNDS.left) < highest(TURN_SOUNDS.right));
});

function guide() {
  let now = 100000, compass = null, presence = { worn: true }, presenceChanged = null;
  let id = 0;
  const timers = new Map();
  const played = [], icons = [], compassOn = [];
  const load = loader({
    setInterval: (tick) => { timers.set(++id, { run: tick, every: 100, at: now + 100 }); return id; }, clearInterval: (key) => timers.delete(key),
    setTimeout: (run, ms) => { timers.set(++id, { run, at: now + ms }); return id; }, clearTimeout: (key) => timers.delete(key),
    Date: { now: () => now },
  }, {
    '../../apps/compass/calibration': { needsCalibrationTurn: (diagnostics) => diagnostics?.magneticAccuracy === 0 },
    '../../apps/compass/compass-rose': { cardinalDirection: () => 'E' },
    '../../apps/compass/declination': { refreshDeclination() {} },
    '../../apps/compass/heading': { resolveHeading: (raw) => ({ displayDegrees: raw }) },
    '../../g2/glasses-presence': { getGlassesPresence: () => presence, onGlassesPresenceChanged: (cb) => { presenceChanged = cb; return () => { presenceChanged = null; }; } },
    '../../graphics/image': { GrayImage: class { drawText(_font, _x, _y, text) { this.text = text; } } },
    '../../graphics/fonts': { getFont: () => ({ measureText: () => 10 }) }, '../../graphics/bdffont': { getFont: () => ({ measureText: () => 10 }) },
    '../../native/compass': { COMPASS_CHANGED, addCompassListener: (cb) => { compass = cb; return () => { compass = null; }; },
      setCompassEnabled: (on, owner) => { assert.equal(owner, 'guide'); compassOn.push(on); } },
    '../../native/location-permissions': { hasLocationPermission: () => false },
    '../shell/shell': { shell: { setTrayIcon: (_owner, image) => icons.push(image && image.text) } },
    '../sound-desk': { soundDesk: { play: (kind, steps) => { assert.equal(kind, 'guide'); played.push({ at: now, steps }); } } },
    '../sound-effects': { ...loader()('app/ui/sound-effects.ts'), buildSoundSequencePayload: (steps) => steps },
  });
  const { headingGuide } = load('app/ui/guides/heading-guide.ts');
  const bearing = load('app/ui/guides/bearing.ts');
  const name = ({ steps }) => (steps === bearing.TURN_SOUNDS.left ? 'left' : steps === bearing.TURN_SOUNDS.right ? 'right' : 'there');
  return {
    it: headingGuide, icons, compassOn, played, names: () => played.map(name),
    face: (degrees, diagnostics) => compass({ command: COMPASS_CHANGED, headingDegrees: degrees, diagnostics }),
    pass: (ms) => { for (const end = now + ms; now < end;) {
      now += 100;
      for (const [key, timer] of [...timers]) {
        if (timer.at > now) continue;
        if (timer.every) timer.at += timer.every; else timers.delete(key);
        timer.run();
      }
    } },
    timers: () => timers.size,
    takeOff: () => { presence = { worn: false }; presenceChanged(); },
  };
}

test('turning to north by ear: right, then a note on arriving, then silence', () => {
  const env = guide();
  env.it.start(0);
  env.pass(1000);
  assert.deepEqual(env.names(), [], 'nothing before the compass has spoken');
  env.face(270);
  env.pass(1000);
  assert.ok(env.names().length >= 2 && env.names().every((name) => name === 'right'));
  env.face(355);
  assert.equal(env.names().at(-1), 'there');
  const count = env.played.length;
  env.face(358); env.pass(2000); env.face(2); env.pass(2000);
  assert.equal(env.played.length, count);
  env.face(40); env.pass(700);
  assert.equal(env.names().at(-1), 'left');
  assert.deepEqual(env.icons, ['N ?', 'N >', 'N', '< N']);
});

test('sounds keep their distance even when the heading jumps about', () => {
  const env = guide();
  env.it.start(0);
  for (let i = 0; i < 50; i++) { env.face(i % 2 ? 60 : 300); env.pass(100); }
  for (let i = 1; i < env.played.length; i++) assert.ok(env.played[i].at - env.played[i - 1].at >= 600);
});

test('it keeps quiet without a fresh or trustworthy heading', () => {
  const env = guide();
  env.it.start(90);
  env.face(0, { magneticAccuracy: 0 }); env.pass(1000);
  assert.deepEqual(env.names(), []);
  assert.equal(env.it.current().needsCalibrating, true);
  env.face(0); env.pass(2900);
  const count = env.played.length;
  assert.ok(count > 0);
  env.pass(5000);
  assert.ok(env.played.length <= count + 1);
});

test('it ends when stopped, taken off or forgotten, and lets go of the compass', () => {
  for (const end of [(env) => env.it.stop(), (env) => env.takeOff(), (env) => env.pass(10 * 60 * 1000 + 200)]) {
    const env = guide();
    env.it.start(0);
    env.it.start(120);
    assert.deepEqual(env.compassOn, [true], 'another target does not switch the compass again');
    end(env);
    assert.equal(env.it.current(), null);
    assert.deepEqual(env.compassOn, [true, false]);
    assert.equal(env.icons.at(-1), null);
    assert.equal(env.timers(), 0);
  }
});

test('without a target it keeps the way the wearer faces when the compass first says', () => {
  const env = guide();
  env.it.start(null);
  assert.equal(env.it.current().name, 'Here');
  env.face(200); env.pass(1000);
  assert.equal(env.it.current().target, 200);
  assert.deepEqual(env.names(), []);
  env.face(150); env.pass(200);
  assert.deepEqual(env.names(), ['right']);
});

test('nearness: sooner and higher the nearer, then a trill', () => {
  const { nearnessSound, nearnessSoundEveryMs } = loader()('app/ui/guides/nearness.ts');
  assert.ok(nearnessSound(0.8)[0].freq > nearnessSound(0.2)[0].freq);
  assert.ok(nearnessSoundEveryMs(0.8) < nearnessSoundEveryMs(0.2));
  assert.deepEqual(nearnessSound(0.96), nearnessSound(1));
  assert.ok(nearnessSound(1).length > nearnessSound(0.9).length);
  assert.deepEqual([nearnessSoundEveryMs(-3), nearnessSoundEveryMs(7)], [nearnessSoundEveryMs(0), nearnessSoundEveryMs(1)]);
});

test("the assistant's tools start and stop the guide", async () => {
  const tools = new Map(), started = [];
  let on = null, hasCompass = true;
  loader({}, {
    '../ui/dashboard-settings': { glassesHaveCompass: () => hasCompass },
    '../ui/guides/heading-guide': { describeHeadingGuide: () => 'facing north',
      headingGuide: { start: (target) => { started.push(target); on = {}; }, stop: () => { on = null; }, current: () => on } },
    './tool-registry': { toolRegistry: {} },
  })('app/assistant/guide-tools.ts').registerGuideTools({ registerSystemTool: (spec, handler) => tools.set(spec.name, handler) });
  const start = tools.get('guide.start'), stop = tools.get('guide.stop');
  assert.equal(start({ heading: 90 }).ok, true);
  assert.equal(start({}).ok, true);
  assert.deepEqual(started, [90, null]);
  for (const heading of [360, -1, 'north']) assert.equal(start({ heading }).ok, false);
  assert.match(stop().content, /facing north/);
  assert.equal(stop().content, 'No guide was on.');
  hasCompass = false;
  assert.equal(start({}).ok, false);
});
