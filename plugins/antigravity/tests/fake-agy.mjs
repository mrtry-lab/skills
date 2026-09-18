#!/usr/bin/env node
/**
 * Stand-in for the `agy` binary.
 *
 * Behaviour is driven by environment variables so a single fixture can play an
 * up-to-date build, an older build missing flags, an unauthenticated install,
 * or a long-running process that has to be cancelled.
 *
 *   FAKE_AGY_VERSION    version string reported by --version   (default 1.2.6)
 *   FAKE_AGY_FLAGS      comma-separated flags advertised by --help
 *   FAKE_AGY_MODE       ok | unauth | fail | apierror | slow   (default ok)
 *   FAKE_AGY_AGENTS     comma-separated names listed by `agy agents`
 *   FAKE_AGY_AGENT_DIRS comma-separated dirs scanned for agent definitions
 *   FAKE_AGY_RESPONSE   response text in the JSON payload
 *   FAKE_AGY_ARGV_LOG   file to append the received argv to, one JSON array per line
 */

import fs from 'node:fs';

const argv = process.argv.slice(2);

if (process.env.FAKE_AGY_ARGV_LOG) {
  fs.appendFileSync(process.env.FAKE_AGY_ARGV_LOG, `${JSON.stringify(argv)}\n`);
}

const DEFAULT_FLAGS = [
  '--output-format',
  '--json-schema',
  '--model',
  '--effort',
  '--agent',
  '--continue',
  '--conversation',
  '--print-timeout',
  '--sandbox',
  '--dangerously-skip-permissions',
  '--mode',
];

function flags() {
  const configured = process.env.FAKE_AGY_FLAGS;
  if (configured === undefined) return DEFAULT_FLAGS;
  return configured.split(',').map((flag) => flag.trim()).filter(Boolean);
}

if (argv.includes('--version')) {
  process.stdout.write(`agy ${process.env.FAKE_AGY_VERSION || '1.2.6'}\n`);
  process.exit(0);
}

// `agy agents` lists resolvable agents. Real Antigravity scans the agents/
// directory of each customization root; the fixture scans whatever dirs the
// test points it at, so discovery can be simulated without the real CLI.
if (argv[0] === 'agents' || argv[0] === 'agent') {
  const names = new Set(
    (process.env.FAKE_AGY_AGENTS || '').split(',').map((name) => name.trim()).filter(Boolean),
  );
  for (const dir of (process.env.FAKE_AGY_AGENT_DIRS || '').split(',').filter(Boolean)) {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.md')) names.add(entry.name.replace(/\.md$/, ''));
      else if (entry.isDirectory()) names.add(entry.name);
    }
  }
  for (const name of names) process.stdout.write(`${name}\n`);
  process.exit(0);
}

if (argv.includes('--help')) {
  process.stdout.write('Usage: agy [options]\n\nOptions:\n');
  for (const flag of flags()) process.stdout.write(`  ${flag} <value>   description\n`);
  process.exit(0);
}

const mode = process.env.FAKE_AGY_MODE || 'ok';

if (mode === 'unauth') {
  process.stderr.write('error: authentication required. Run agy to sign in.\n');
  process.exit(1);
}

if (mode === 'fail') {
  process.stderr.write('error: something went wrong\n');
  process.exit(3);
}

// agy 1.2.6 reports agent and model API failures as a structured stderr line
// before exiting 3. FAKE_AGY_ERROR overrides the payload so a test can play
// any canonical status it needs.
if (mode === 'apierror') {
  const payload =
    process.env.FAKE_AGY_ERROR ||
    JSON.stringify({ status: 'RESOURCE_EXHAUSTED', code: 429, retryable: true, error_id: 'e-1' });
  process.stderr.write(`AGY_ERROR: ${payload}\n`);
  process.exit(3);
}

if (mode === 'slow') {
  // Stay alive until signalled, so cancellation has something to kill.
  setInterval(() => {}, 1000);
} else {
  const promptIndex = argv.indexOf('-p');
  const prompt = promptIndex === -1 ? '' : argv[promptIndex + 1];
  const wantsJson = argv.includes('--output-format') && argv[argv.indexOf('--output-format') + 1] === 'json';
  const response = process.env.FAKE_AGY_RESPONSE || `handled: ${prompt}`;

  if (!wantsJson) {
    process.stdout.write(`${response}\n`);
    process.exit(0);
  }

  const conversationIndex = argv.indexOf('--conversation');
  process.stdout.write(
    `${JSON.stringify({
      conversation_id: conversationIndex === -1 ? 'conv-new' : argv[conversationIndex + 1],
      status: 'completed',
      response,
      duration_seconds: 1.5,
      num_turns: 2,
      usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
    })}\n`,
  );
  process.exit(0);
}
