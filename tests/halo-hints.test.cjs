const test = require('node:test');
const assert = require('node:assert/strict');

// The hint words import only a type, so they load on their own.
const { haloHint, haloGlyphHint, haloIntentOf } = require('./helpers/load-typescript.cjs').loader()('app/ui/halo/intents.ts');

const TAP = '●', DOUBLE_TAP = '●●', SWIPE = '▲▼', HOLD = '—', TAP_HOLD = '●—';

test('a hint line names each intent in the ring\'s words', () => {
  assert.equal(haloHint([['move', 'turn'], ['accept', 'open'], ['back', 'close']]), 'Swipe to turn · Tap to open · Double tap to close');
  assert.equal(haloHint([['talk', 'talk'], ['menu', 'for menu']]), 'Hold to talk · Tap and hold for menu');
});

test('a glyph hint line is said in words', () => {
  assert.equal(
    haloGlyphHint([[TAP, 'save'], [DOUBLE_TAP, 'back'], [SWIPE, 'move'], [HOLD, 'hold to talk'], [TAP_HOLD, 'menu']]),
    'Tap to save · Double tap to go back · Swipe to move · Hold to talk · Tap and hold for menu');
});

test('an input event maps to the intent it carries', () => {
  const intent = (type) => haloIntentOf({ type, source: 'ring' });
  assert.deepEqual(['scroll-up', 'scroll-down', 'click', 'double-click', 'long-press', 'short-then-long-press', 'wake'].map(intent),
    ['move', 'move', 'accept', 'back', 'talk', 'menu', null]);
});
