const test = require('node:test');
const assert = require('node:assert/strict');

// The hint words import only a type, so they load on their own.
const { haloHint, haloGlyphHint, haloIntentOf, setHeadGestureReader } = require('./helpers/load-typescript.cjs').loader()('app/ui/halo/intents.ts');

const TAP = '●', DOUBLE_TAP = '●●', SWIPE = '▲▼', HOLD = '—', TAP_HOLD = '●—';
const LAUNCHER = [['move', 'turn'], ['accept', 'open'], ['back', 'close']];
const GLYPHS = [[TAP, 'save'], [DOUBLE_TAP, 'back'], [SWIPE, 'move'], [HOLD, 'hold to talk'], [TAP_HOLD, 'menu']];

let headOn = false;
setHeadGestureReader(() => headOn);

test('with head gestures off, hints name only the ring', () => {
  headOn = false;
  assert.equal(haloHint(LAUNCHER), 'Swipe to turn · Tap to open · Double tap to close');
  assert.equal(haloGlyphHint(GLYPHS), 'Tap to save · Double tap to go back · Swipe to move · Hold to talk · Tap and hold for menu');
});

test('with head gestures on, hints name the nod, double nod and tilt beside the ring gesture', () => {
  headOn = true;
  assert.equal(haloHint(LAUNCHER), 'Swipe or tilt to turn · Tap or nod to open · Double tap or double nod to close');
  assert.equal(haloHint([['sleep', 'sleep']]), 'Double tap or double nod to sleep');
  assert.equal(haloGlyphHint(GLYPHS.slice(0, 2)), 'Tap or nod to save · Double tap or double nod to go back');
});

test('gestures with no head equivalent keep their words', () => {
  headOn = true;
  assert.equal(haloHint([['talk', 'talk'], ['menu', 'for menu']]), 'Hold to talk · Tap and hold for menu');
});

test('a caller can still say whether head gestures are named', () => {
  headOn = true;
  assert.equal(haloHint([['accept', 'open']], false), 'Tap to open');
  headOn = false;
  assert.equal(haloHint([['accept', 'open']], true), 'Tap or nod to open');
});

test('a hint that gets too long with the head words keeps the ring words only', () => {
  headOn = true;
  const long = [[TAP, 'change gamma'], [DOUBLE_TAP, 'go back'], [SWIPE, 'change the size']];
  assert.equal(haloGlyphHint(long), 'Tap to change gamma · Double tap to go back · Swipe to change the size');
  assert.ok(!haloGlyphHint(long).includes('nod'));
  assert.ok(haloHint([['move', 'turn'], ['accept', 'enter'], ['sleep', 'sleep']]).indexOf('nod') < 0);
});

test('an input event maps to the intent it carries', () => {
  const intent = (type) => haloIntentOf({ type, source: 'ring' });
  assert.deepEqual(['scroll-up', 'scroll-down', 'click', 'double-click', 'long-press', 'short-then-long-press', 'wake'].map(intent),
    ['move', 'move', 'accept', 'back', 'talk', 'menu', null]);
});
