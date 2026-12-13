const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, deps, globals = {}) {
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, console, setTimeout, clearTimeout, ...globals, require(name) {
    assert.ok(name in deps, `Unexpected import ${name} in ${file}`);
    return deps[name];
  } });
  return exports;
}

function fakeRegistry() {
  const tools = [];
  return {
    tools,
    registerSystemTool(spec, handler) { tools.push({ spec, handler }); },
  };
}

function setup({ isAndroid = true, available = true, context = { context: 'CTX', note: '2 conversations' }, throws = false } = {}) {
  const registry = fakeRegistry();
  const calls = [];
  const { registerMemoryTools } = load('app/assistant/memory-tools.ts', {
    '../apps/microphones/conversation-qa': {
      conversationQaAvailable: () => available,
      buildContext: (question) => {
        calls.push(question);
        if (throws) throw new Error('store closed');
        return context;
      },
    },
    './tool-registry': { toolRegistry: registry },
  }, { global: { isAndroid } });
  registerMemoryTools(registry);
  return { registry, calls, tool: registry.tools[0] };
}

test('registers one always-on memory.search tool with a question argument and a 15 s timeout', () => {
  const { registry, tool } = setup();
  assert.equal(registry.tools.length, 1);
  assert.equal(tool.spec.name, 'memory.search');
  assert.equal(tool.spec.inputSchema.required.join(), 'question');
  assert.equal(tool.spec.timeoutMs, 15_000);
  assert.equal(tool.spec.proactive, undefined);
});

test('registering twice adds nothing', () => {
  const registry = fakeRegistry();
  const { registerMemoryTools } = load('app/assistant/memory-tools.ts', {
    '../apps/microphones/conversation-qa': { conversationQaAvailable: () => true, buildContext: () => ({ context: '', note: '' }) },
    './tool-registry': { toolRegistry: registry },
  }, { global: { isAndroid: true } });
  registerMemoryTools(registry);
  registerMemoryTools(registry);
  assert.equal(registry.tools.length, 1);
});

test('returns the note and the retrieved context as the tool result', async () => {
  const { tool, calls } = setup();
  const result = await tool.handler({ question: 'What did we decide Monday?' });
  assert.equal(result.ok, true);
  assert.equal(result.content, '2 conversations\n\nCTX');
  assert.equal(calls.join('|'), 'What did we decide Monday?');
});

test('an empty question is an error and reads no store', async () => {
  const { tool, calls } = setup();
  const result = await tool.handler({ question: '   ' });
  assert.equal(result.ok, false);
  assert.match(result.error, /requires a question/);
  assert.equal(calls.length, 0);
});

test('on iOS the tool says conversations are Android only', async () => {
  const { tool, calls } = setup({ isAndroid: false, available: false });
  const result = await tool.handler({ question: 'anything' });
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Saved conversations are only available on Android.');
  assert.equal(calls.length, 0);
});

test('on Android without the downloaded model the tool says so', async () => {
  const { tool } = setup({ available: false });
  const result = await tool.handler({ question: 'anything' });
  assert.equal(result.ok, false);
  assert.match(result.error, /on-phone model isn't downloaded/);
});

test('a store failure comes back as an error, not a throw', async () => {
  const { tool } = setup({ throws: true });
  const result = await tool.handler({ question: 'anything' });
  assert.equal(result.ok, false);
  assert.match(result.error, /Could not read the conversation store: Error: store closed/);
});
