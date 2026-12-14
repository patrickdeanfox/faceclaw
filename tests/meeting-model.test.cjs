const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// The model imports nothing, so it loads on its own.
function load(file) {
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, console });
  return exports;
}

const model = load('app/apps/meeting/meeting-model.ts');
const line = (text, atMs = 0) => ({ atMs, text });
const texts = (lines) => lines.map((entry) => entry.text).join('|');

test('appendLine trims text, drops blanks and keeps only the newest lines', () => {
  let lines = [];
  lines = model.appendLine(lines, line('  Hello there  ', 5));
  lines = model.appendLine(lines, line('   '));
  assert.equal(texts(lines), 'Hello there');
  assert.equal(lines[0].atMs, 5);
  for (let index = 0; index < model.MEETING_LINE_LIMIT + 5; index++) {
    lines = model.appendLine(lines, line(`line ${index}`));
  }
  assert.equal(lines.length, model.MEETING_LINE_LIMIT);
  assert.equal(lines[lines.length - 1].text, `line ${model.MEETING_LINE_LIMIT + 4}`);
});

test('isQuestion: a question mark or a question word opens it', () => {
  assert.equal(model.isQuestion('Ship it on Monday?'), true);
  assert.equal(model.isQuestion('What did we decide'), true);
  assert.equal(model.isQuestion('Where is the budget'), true);
  assert.equal(model.isQuestion('We shipped the build'), false);
  assert.equal(model.isQuestion('Whatever happens'), false);
});

test('lastQuestion returns the newest question, or null', () => {
  const lines = [line('What about Tuesday?'), line('We agreed on Friday.'), line('Who owns the release?'), line('Sam will do it.')];
  assert.equal(model.lastQuestion(lines), 'Who owns the release?');
  assert.equal(model.lastQuestion([line('Just talking.')]), null);
  assert.equal(model.lastQuestion([]), null);
});

test('lastClaim skips questions and short lines', () => {
  const lines = [line('The launch is in March.'), line('Is that right?'), line('Okay.')];
  assert.equal(model.lastClaim(lines), 'The launch is in March.');
  assert.equal(model.lastClaim([line('Yes.'), line('No.')]), null);
});

test('highlightEntry shows local HH:MM and cuts long text', () => {
  const at = new Date(2026, 11, 13, 9, 5).getTime();
  assert.equal(model.highlightEntry(line('Ship on Monday', at)), '[09:05] Ship on Monday');
  const long = 'x'.repeat(model.MEETING_HIGHLIGHT_CHARS + 50);
  assert.equal(model.highlightEntry(line(long, at)).length, '[09:05] '.length + model.MEETING_HIGHLIGHT_CHARS);
});

test('addHighlight keeps only the newest highlights', () => {
  let saved = [];
  for (let index = 0; index < model.MEETING_HIGHLIGHT_LIMIT + 3; index++) saved = model.addHighlight(saved, `h${index}`);
  assert.equal(saved.length, model.MEETING_HIGHLIGHT_LIMIT);
  assert.equal(saved[0], 'h3');
});

test('parseHighlights reads a JSON string array and treats anything else as none', () => {
  assert.equal(JSON.stringify(model.parseHighlights('["a","b"]')), JSON.stringify(['a', 'b']));
  assert.equal(JSON.stringify(model.parseHighlights('["a",3,null]')), JSON.stringify(['a']));
  assert.equal(JSON.stringify(model.parseHighlights('not json')), JSON.stringify([]));
  assert.equal(JSON.stringify(model.parseHighlights('{"a":1}')), JSON.stringify([]));
});

test('answerPrompt carries the question and only the recent talk', () => {
  const lines = [];
  for (let index = 0; index < model.MEETING_CONTEXT_LINES + 4; index++) lines.push(line(`talk ${index}`));
  const prompt = model.answerPrompt('What did Sam say?', lines);
  assert.match(prompt, /Question: What did Sam say\?$/);
  assert.match(prompt, /talk 4\n/);
  assert.doesNotMatch(prompt, /talk 3\n/);
});

test('factCheckPrompt asks for a verdict word and quotes the claim', () => {
  const prompt = model.factCheckPrompt('The launch is in March.');
  assert.match(prompt, /True, False or Unclear/);
  assert.match(prompt, /Claim: The launch is in March\.$/);
});
