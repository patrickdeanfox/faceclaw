const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, deps = {}, globals = {}) {
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, console, ...globals, require(name) {
    assert.ok(name in deps, `Unexpected import ${name} in ${file}`);
    return deps[name];
  } });
  return exports;
}

const { spokenReply } = load('app/native/speech-out-text.ts');

test('spokenReply drops tool status lines and markdown marks, and collapses spaces', () => {
  const reply = '→ calendar.list_events\n**Lunch** is at _noon_.\n\n  Bring   `notes`.';
  assert.equal(spokenReply(reply), 'Lunch is at noon. Bring notes.');
});

test('spokenReply of only status lines or blanks is empty', () => {
  assert.equal(spokenReply('→ timer.set\n   \n'), '');
  assert.equal(spokenReply(''), '');
});

/** Android bridge, with a fake native speaker and application context. */
function androidBridge({ isAndroid = true } = {}) {
  const calls = [];
  const speaker = {
    speak: (context, text) => calls.push(['speak', context, text]),
    stop: () => calls.push(['stop']),
  };
  const bridge = load('app/native/speech-out.ts', {
    '@nativescript/core': { Utils: { android: { getApplicationContext: () => 'APP_CONTEXT' } } },
    './speech-out-text': { spokenReply },
  }, { global: { isAndroid }, com: { faceclaw: { app: { FaceclawSpeaker: speaker } } } });
  return { bridge, calls };
}

test('Android: a reply is read aloud with the application context, cleaned first', () => {
  const { bridge, calls } = androidBridge();
  bridge.speakReply('**Yes**, the 9 am slot is free.');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'speak');
  assert.equal(calls[0][1], 'APP_CONTEXT');
  assert.equal(calls[0][2], 'Yes, the 9 am slot is free.');
});

test('Android: an empty reply is not spoken, and stop calls the speaker', () => {
  const { bridge, calls } = androidBridge();
  bridge.speakReply('→ timer.set');
  assert.equal(calls.length, 0);
  bridge.stopSpeaking();
  assert.equal(calls[0][0], 'stop');
});

test('Android bridge does nothing off Android', () => {
  const { bridge, calls } = androidBridge({ isAndroid: false });
  bridge.speakReply('hello');
  bridge.stopSpeaking();
  assert.equal(calls.length, 0);
});

test('iOS bridge speaks the cleaned reply through the shared speaker, and stops it', () => {
  const calls = [];
  const speaker = {
    shared: () => ({
      speak: (text) => calls.push(['speak', text]),
      stop: () => calls.push(['stop']),
    }),
  };
  const bridge = load('app/native/speech-out.ios.ts', { './speech-out-text': { spokenReply } }, { FaceclawSpeaker: speaker });
  bridge.speakReply('→ alarm.set\n_Done_.');
  bridge.speakReply('→ timer.set');
  bridge.stopSpeaking();
  assert.deepEqual(calls.map((call) => call.join(':')), ['speak:Done.', 'stop']);
});
