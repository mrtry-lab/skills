import assert from 'node:assert/strict';
import test from 'node:test';

import { UsageError, buildTaskSpec, parseArgs, tokenize } from '../scripts/lib/args.mjs';

test('tokenize honours quotes and escapes', () => {
  assert.deepEqual(tokenize('fix "the login bug" now'), ['fix', 'the login bug', 'now']);
  assert.deepEqual(tokenize("say 'it works'"), ['say', 'it works']);
  assert.deepEqual(tokenize('a\\ b c'), ['a b', 'c']);
  assert.deepEqual(tokenize(''), []);
});

test('parseArgs separates flags from prompt text', () => {
  const parsed = parseArgs('--background --model gemini-3.6-flash-high fix the flaky test');
  assert.equal(parsed.flags.background, true);
  assert.equal(parsed.flags.model, 'gemini-3.6-flash-high');
  assert.equal(parsed.text, 'fix the flaky test');
});

test('parseArgs supports --flag=value and passes unknown flags through', () => {
  const parsed = parseArgs('--effort=high --future-flag investigate');
  assert.equal(parsed.flags.effort, 'high');
  assert.equal(parsed.flags['future-flag'], true);
  assert.equal(parsed.text, 'investigate');
});

test('parseArgs stops flag parsing after --', () => {
  const parsed = parseArgs('--write -- --not-a-flag literal text');
  assert.equal(parsed.flags.write, true);
  assert.equal(parsed.text, '--not-a-flag literal text');
});

test('a value flag without a value is a usage error', () => {
  assert.throws(() => parseArgs('--model --write task'), UsageError);
});

test('buildTaskSpec validates effort', () => {
  assert.throws(() => buildTaskSpec(parseArgs('--effort turbo do it')), /--effort must be one of/);
});

test('buildTaskSpec rejects contradictory flags', () => {
  assert.throws(() => buildTaskSpec(parseArgs('--write --read-only x')), /cannot be combined/);
  assert.throws(() => buildTaskSpec(parseArgs('--resume --fresh x')), /cannot be combined/);
});

test('--fresh wins over a resume request', () => {
  const spec = buildTaskSpec(parseArgs('--resume-last --fresh keep going'));
  assert.equal(spec.resumeLast, false);
});

test('--wait overrides --background', () => {
  const spec = buildTaskSpec(parseArgs('--background --wait quick check'));
  assert.equal(spec.background, false);
});

test('buildTaskSpec carries agent selection through', () => {
  const spec = buildTaskSpec(parseArgs('--agent reviewer --agent-file ./defs/reviewer.md review this'));
  assert.equal(spec.agent, 'reviewer');
  assert.equal(spec.agentFile, './defs/reviewer.md');
  assert.equal(spec.prompt, 'review this');
});
