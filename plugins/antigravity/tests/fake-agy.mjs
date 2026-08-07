#!/usr/bin/env node
/**
 * Stand-in for the `agy` binary.
 *
 * Behaviour is driven by environment variables so a single fixture can play an
 * up-to-date build, an older build missing flags, an unauthenticated install,
 * or a long-running process that has to be cancelled.
 *
 *   FAKE_AGY_VERSION    version string reported by --version   (default 1.2.3)
 *   FAKE_AGY_FLAGS      comma-separated flags advertised by --help
 *   FAKE_AGY_MODE       ok | unauth | fail | slow              (default ok)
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
  process.stdout.write(`agy ${process.env.FAKE_AGY_VERSION || '1.2.3'}\n`);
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
