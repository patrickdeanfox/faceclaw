const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/load-typescript.cjs');

const fixedRandom = () => 0.5;

function desk() {
  const load = loader();
  const { SoundDesk } = load('app/ui/sound-desk.ts');
  const { buildSoundSequencePayload } = load('app/ui/sound-effects.ts');
  const { voiceActivity } = load('app/ui/shell/voice-activity.ts');
  const played = [];
  let now = 1000;
  const it = new SoundDesk(() => now);
  it.setOutput((payload) => { played.push(payload); });
  const sound = (ms) => buildSoundSequencePayload([{ freq: 1000, ms }]);
  return { it, played, voiceActivity, sound, wait: (ms) => { now += ms; } };
}

test('a less important sound is dropped while another plays, and never played late', () => {
  const env = desk();
  const alarm = env.sound(300);
  env.it.play('alarm', alarm);
  env.it.play('voice', env.sound(100));
  env.it.play('app', env.sound(100));
  assert.deepEqual(env.played, [alarm]);
  env.wait(1000);
  assert.equal(env.played.length, 1);
  env.it.play('voice', env.sound(100));
  assert.equal(env.played.length, 2);
});

test('a sound as important, or more, replaces the one that plays', () => {
  const env = desk();
  env.it.play('voice', env.sound(300));
  env.it.play('voice', env.sound(300));
  env.it.play('alarm', env.sound(300));
  assert.equal(env.played.length, 3);
});

test('the voice keeps quiet while the microphone is open; alarms and apps do not', () => {
  const env = desk();
  env.voiceActivity.setActive(true);
  env.it.play('voice', env.sound(100));
  assert.equal(env.played.length, 0);
  env.it.play('app', env.sound(100));
  env.it.play('alarm', env.sound(100));
  assert.equal(env.played.length, 2);
});

test('the microphone is told to wait for the voice only', () => {
  const env = desk();
  assert.equal(env.it.voiceEndsInMs(), 0);
  env.it.play('voice', env.sound(170));
  assert.ok(env.it.voiceEndsInMs() >= 170);
  env.wait(5000);
  assert.equal(env.it.voiceEndsInMs(), 0);
  env.it.play('alarm', env.sound(1000));
  assert.equal(env.it.voiceEndsInMs(), 0);
});

test('every mood fits one message and stays where the buzzer is heard', () => {
  const load = loader();
  const { MOODS, moodSteps } = load('app/ui/voice-moods.ts');
  const { CFW_SEQ_MAX, buildSoundSequencePayload, payloadDurationMs, phraseDurationMs } = load('app/ui/sound-effects.ts');
  for (const mood of MOODS) {
    const steps = moodSteps(mood, fixedRandom);
    assert.ok(steps.length <= CFW_SEQ_MAX, mood);
    for (const step of steps) if (step.duty) assert.ok(step.freq >= 700 && step.freq <= 4000, `${mood}: ${step.freq}`);
    // Whole milliseconds on the wire: at most half of one lost or gained a step.
    assert.ok(Math.abs(payloadDurationMs(buildSoundSequencePayload(steps)) - phraseDurationMs(steps)) <= steps.length / 2, mood);
  }
  assert.notEqual(moodSteps('done', () => 0)[0].freq, moodSteps('done', () => 1)[0].freq);
});

test('every signal fits one message, stays where the buzzer is heard, is always the same and unlike the others', () => {
  const load = loader();
  const { SIGNALS, signalSteps } = load('app/ui/signals.ts');
  const { CFW_SEQ_MAX } = load('app/ui/sound-effects.ts');
  for (const signal of SIGNALS) {
    const steps = signalSteps(signal);
    assert.ok(steps.length <= CFW_SEQ_MAX && steps[0].duty && steps.at(-1).duty, signal);
    for (const step of steps) if (step.duty) assert.ok(step.freq >= 700 && step.freq <= 4000, `${signal}: ${step.freq}`);
    assert.deepEqual(signalSteps(signal), steps);
  }
  assert.equal(new Set(SIGNALS.map((signal) => JSON.stringify(signalSteps(signal)))).size, SIGNALS.length);
});

function assistant(setting) {
  const said = [], timers = new Map();
  let id = 0, listener, now = 10000;
  const load = loader({
    setInterval: (run) => { timers.set(++id, run); return id; }, clearInterval: (key) => timers.delete(key),
    Date: { now: () => now },
  }, {
    './dashboard-settings': { assistantSoundsSetting: { get: () => setting } },
    './sound-desk': { soundDesk: { play: (kind, mood) => { assert.equal(kind, 'voice'); said.push(mood); } } },
    './sound-effects': { buildSoundSequencePayload: (mood) => mood },
    './signals': { playSignal: (signal) => { said.push(signal); } },
    './voice-moods': { moodSteps: (mood) => mood, asksBack: loader()('app/ui/voice-moods.ts').asksBack },
  });
  load('app/ui/assistant-voice.ts').startAssistantVoice({ onAssistantActivity: (cb) => { listener = cb; } });
  return { said, timers, tell: (phase, text = '') => listener({ phase, text }), wait: (ms) => { now += ms; },
    tick: () => [...timers.values()].forEach((run) => run()) };
}

test('few sounds: listening, the answer and errors, but nothing while waiting', () => {
  const env = assistant('few');
  env.tell('listening'); env.tell('thinking'); env.tick(); env.tell('working', 'Weather');
  env.tell('streaming', 'It is'); env.tell('done', 'It is sunny.');
  env.tell('thinking'); env.tell('done', 'Which day? '); env.tell('error', 'no network');
  assert.deepEqual(env.said, ['listening', 'done', 'needs-input', 'error']);
});

test('all sounds: waiting repeats a few times, stops at the answer, and ticks keep apart', () => {
  const env = assistant('all');
  env.tell('thinking');
  for (let i = 0; i < 10; i++) env.tick();
  assert.deepEqual(env.said, Array(5).fill('waiting'));
  assert.equal(env.timers.size, 0);
  env.said.length = 0;
  env.tell('thinking'); env.tell('streaming', 'Hel');
  assert.equal(env.timers.size, 0);
  env.tell('thinking'); env.tell('closed');
  assert.equal(env.timers.size, 0);
  env.tell('working', 'a'); env.tell('working', 'b'); env.wait(1500); env.tell('working', 'c');
  assert.deepEqual(env.said, ['working', 'working']);
});

test('off: the assistant is silent', () => {
  const env = assistant('off');
  env.tell('listening'); env.tell('thinking'); env.tick(); env.tell('done', 'Yes.');
  assert.deepEqual(env.said, []);
});
