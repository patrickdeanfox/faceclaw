const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// The matcher imports nothing, so it loads on its own.
function load(file) {
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, console });
  return exports;
}

const vc = load('app/ui/voice-commands.ts');
const SCREEN = [
  { phrase: 'go back', id: 'up' },
  { phrase: 'back', id: 'back' },
  { phrase: 'next page', id: 'next' },
];

test('normalizeSpeech lower-cases, drops punctuation and collapses spaces', () => {
  assert.equal(vc.normalizeSpeech("  Go,  BACK!  "), 'go back');
  assert.equal(vc.normalizeSpeech("it's fine"), "it's fine");
});

test('a phrase matches whole words inside a sentence, ignoring case and punctuation', () => {
  assert.equal(vc.matchVoiceCommand('Okay, back up.', SCREEN), 'back');
  assert.equal(vc.matchVoiceCommand('NEXT   page please', SCREEN), 'next');
});

test('a longer phrase beats a shorter one it contains', () => {
  assert.equal(vc.matchVoiceCommand('please go back now', SCREEN), 'up');
});

test('a word inside another word does not match', () => {
  assert.equal(vc.matchVoiceCommand('backup the file', SCREEN), null);
  assert.equal(vc.matchVoiceCommand('feedback', SCREEN), null);
});

test('no match, empty text and an empty command list give null', () => {
  assert.equal(vc.matchVoiceCommand('good morning', SCREEN), null);
  assert.equal(vc.matchVoiceCommand('', SCREEN), null);
  assert.equal(vc.matchVoiceCommand('back', []), null);
});

test('shell words are back and home', () => {
  assert.equal(vc.matchVoiceCommand('take me home', vc.SHELL_VOICE_COMMANDS), 'home');
  assert.equal(vc.matchVoiceCommand('go back', vc.SHELL_VOICE_COMMANDS), 'back');
});

test('the pill lists the phrases the screen accepts, and is empty for none', () => {
  assert.equal(vc.voiceCommandPill(vc.SHELL_VOICE_COMMANDS), 'Say: back · home');
  assert.equal(vc.voiceCommandPill([]), '');
});
