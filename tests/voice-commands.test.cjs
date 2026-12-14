const test = require('node:test');
const assert = require('node:assert/strict');

// The matcher imports nothing, so it loads on its own.
const { matchVoiceCommand } = require('./helpers/load-typescript.cjs').loader()('app/ui/voice-commands.ts');

const APPS = [
  { appId: 'launcher', name: 'Apps' },
  { appId: 'weather', name: 'Weather' },
  { appId: 'ai-chat', name: 'AI Chat' },
  { appId: 'home-assistant', name: 'Home' },
  { appId: 'evenhub:com.example.next', name: 'Next' },
];

const match = (text, dictating) => {
  const command = matchVoiceCommand(text, APPS, dictating);
  return command && JSON.parse(JSON.stringify(command));
};

test('an app opens by its name, with or without a lead word, filler and "the ... app"', () => {
  for (const said of ['Weather', 'weather.', 'Open Weather', 'launch weather', 'go to weather', 'switch to Weather!',
    'please open the weather app', 'Open the Weather, please']) {
    assert.deepEqual(match(said), { kind: 'open', appId: 'weather' }, said);
  }
  assert.deepEqual(match('open apps'), { kind: 'open', appId: 'launcher' });
  assert.deepEqual(match('home'), { kind: 'open', appId: 'home-assistant' });
});

test('app names compare without spaces or dots', () => {
  for (const said of ['A.I. chat', 'open AI chat', 'open aichat']) {
    assert.deepEqual(match(said), { kind: 'open', appId: 'ai-chat' }, said);
  }
});

test('screen words stand in for ring gestures, and win over an app of the same name', () => {
  const gestures = {
    next: 'scroll-down', down: 'scroll-down', previous: 'scroll-up', up: 'scroll-up',
    'Yes.': 'click', open: 'click', select: 'click', 'OK': 'click', okay: 'click',
    back: 'double-click', 'Go back.': 'double-click', no: 'double-click', cancel: 'double-click', dismiss: 'double-click',
    menu: 'short-then-long-press', options: 'short-then-long-press',
  };
  for (const [said, gesture] of Object.entries(gestures)) {
    assert.deepEqual(match(said), { kind: 'gesture', gesture }, said);
  }
  assert.deepEqual(match('open next'), { kind: 'open', appId: 'evenhub:com.example.next' });
  assert.deepEqual(match('sleep'), { kind: 'sleep' });
  assert.deepEqual(match('go to sleep'), { kind: 'sleep' });
});

test('only a whole utterance counts; anything else is the assistant\'s', () => {
  for (const said of ['', '  ', 'go back to the store', 'what is the weather', 'start a five minute timer',
    'open the garage', 'yes please do that', 'next week']) {
    assert.equal(match(said), null, said);
  }
});

test('dictating into an app, only phrases with a lead word count', () => {
  for (const said of ['yes', 'no', 'next', 'back', 'menu', 'sleep', 'weather', 'open']) {
    assert.equal(match(said, true), null, said);
  }
  assert.deepEqual(match('open weather', true), { kind: 'open', appId: 'weather' });
  assert.deepEqual(match('go back', true), { kind: 'gesture', gesture: 'double-click' });
  assert.deepEqual(match('go to sleep', true), { kind: 'sleep' });
});
