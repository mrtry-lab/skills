import assert from 'node:assert/strict';
import test from 'node:test';

import { buildArgv, normalizeResult, parseOutput, runTask } from '../scripts/lib/agy.mjs';
import { internals } from '../scripts/lib/capabilities.mjs';
import { makeSandbox, fakeAgyPath } from './helpers.mjs';

// runTask spawns whatever ANTIGRAVITY_AGY_BIN points at, so these in-process
// tests need the fixture wired up before any run starts.
process.env.ANTIGRAVITY_AGY_BIN = fakeAgyPath;

const ALL_FLAGS = Object.fromEntries(internals.PROBED_FLAGS.map((flag) => [flag, true]));
const NO_FLAGS = Object.fromEntries(internals.PROBED_FLAGS.map((flag) => [flag, false]));

function spec(overrides = {}) {
  return {
    prompt: 'do the thing',
    cwd: process.cwd(),
    model: null,
    effort: null,
    agent: null,
    jsonSchema: null,
    conversationId: null,
    resumeLast: false,
    storedConversationId: null,
    timeout: null,
    write: false,
    sandbox: false,
    yolo: false,
    ...overrides,
  };
}

test('buildArgv asks for JSON output on a current build', () => {
  const { argv } = buildArgv(spec(), { flags: ALL_FLAGS });
  assert.deepEqual(argv.slice(0, 2), ['-p', 'do the thing']);
  assert.ok(argv.includes('--output-format'));
  assert.equal(argv[argv.indexOf('--output-format') + 1], 'json');
});

test('buildArgv drops unsupported flags and warns instead of failing', () => {
  const { argv, warnings } = buildArgv(spec({ model: 'gemini-3.6-flash-high', effort: 'high' }), {
    flags: NO_FLAGS,
  });
  assert.deepEqual(argv, ['-p', 'do the thing']);
  assert.equal(warnings.length, 3);
  assert.ok(warnings.some((w) => /--output-format/.test(w)));
  assert.ok(warnings.some((w) => /--model/.test(w)));
});

test('a stored conversation id is preferred over --continue', () => {
  const { argv } = buildArgv(spec({ resumeLast: true, storedConversationId: 'conv-42' }), {
    flags: ALL_FLAGS,
  });
  assert.ok(argv.includes('--conversation'));
  assert.equal(argv[argv.indexOf('--conversation') + 1], 'conv-42');
  assert.ok(!argv.includes('--continue'));
});

test('resume without a stored id falls back to --continue', () => {
  const { argv } = buildArgv(spec({ resumeLast: true }), { flags: ALL_FLAGS });
  assert.ok(argv.includes('--continue'));
});

test('resume with no support at all warns rather than pretending', () => {
  const { argv, warnings } = buildArgv(spec({ resumeLast: true }), { flags: NO_FLAGS });
  assert.ok(!argv.includes('--continue'));
  assert.ok(warnings.some((w) => /Nothing to resume/.test(w)));
});

test('--write maps to accept-edits when the build supports --mode', () => {
  const { argv } = buildArgv(spec({ write: true }), { flags: ALL_FLAGS });
  assert.ok(argv.includes('--mode=accept-edits'));
});

test('--write never escalates to skipping permissions', () => {
  const { argv, warnings } = buildArgv(spec({ write: true }), {
    flags: { ...ALL_FLAGS, '--mode': false },
  });
  assert.ok(!argv.includes('--dangerously-skip-permissions'));
  assert.ok(warnings.some((w) => /permissions\.allow/.test(w)));
});

test('--yolo passes the skip-permissions flag explicitly', () => {
  const { argv } = buildArgv(spec({ yolo: true }), { flags: ALL_FLAGS });
  assert.ok(argv.includes('--dangerously-skip-permissions'));
});

test('parseOutput recovers JSON embedded in noisy stdout', () => {
  const { raw } = parseOutput('warming up\n{"status":"completed","response":"hi"}\n');
  assert.equal(raw.response, 'hi');
});

test('parseOutput falls back to plain text', () => {
  const { raw, response } = parseOutput('just a sentence');
  assert.equal(raw, null);
  assert.equal(response, 'just a sentence');
});

test('normalizeResult maps snake_case fields and token usage', () => {
  const result = normalizeResult(
    {
      raw: {
        conversation_id: 'c1',
        status: 'completed',
        response: 'done',
        duration_seconds: 3,
        num_turns: 2,
        usage: { input_tokens: 10, output_tokens: 4 },
      },
      response: null,
    },
    { exitCode: 0, stderr: '' },
  );
  assert.equal(result.ok, true);
  assert.equal(result.conversationId, 'c1');
  assert.equal(result.usage.input, 10);
  assert.equal(result.usage.output, 4);
});

test('status matching ignores casing, as agy reports SUCCESS', () => {
  const ok = normalizeResult({ raw: { status: 'SUCCESS', response: 'x' }, response: null }, { exitCode: 0, stderr: '' });
  assert.equal(ok.ok, true);
  assert.equal(ok.status, 'SUCCESS');

  for (const status of ['ERROR', 'Failed', 'CANCELLED', 'TIMEOUT']) {
    const bad = normalizeResult({ raw: { status, response: '' }, response: null }, { exitCode: 0, stderr: '' });
    assert.equal(bad.ok, false, `${status} should not count as success`);
  }
});

test('runTask returns a normalized result from the CLI', async () => {
  const sandbox = makeSandbox('agy-run');
  try {
    const result = await runTask(spec({ cwd: sandbox.workspace, prompt: 'hello' }), {
      capabilities: { installed: true, flags: ALL_FLAGS, binary: fakeAgyPath },
    });
    assert.equal(result.ok, true);
    assert.equal(result.response, 'handled: hello');
    assert.equal(result.conversationId, 'conv-new');
  } finally {
    sandbox.cleanup();
  }
});

test('runTask classifies a missing binary', async () => {
  await assert.rejects(
    () => runTask(spec(), { capabilities: { installed: false, flags: {} } }),
    (error) => error.code === 'AGY_NOT_FOUND',
  );
});

test('runTask classifies an unauthenticated install', async (t) => {
  const sandbox = makeSandbox('agy-unauth');
  const previous = process.env.FAKE_AGY_MODE;
  process.env.FAKE_AGY_MODE = 'unauth';
  t.after(() => {
    if (previous === undefined) delete process.env.FAKE_AGY_MODE;
    else process.env.FAKE_AGY_MODE = previous;
    sandbox.cleanup();
  });

  await assert.rejects(
    () =>
      runTask(spec({ cwd: sandbox.workspace }), {
        capabilities: { installed: true, flags: ALL_FLAGS, binary: fakeAgyPath },
      }),
    (error) => error.code === 'AGY_UNAUTHENTICATED',
  );
});
