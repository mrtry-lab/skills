/**
 * Feature detection for the local `agy` binary.
 *
 * The Antigravity CLI is young and its headless flags have moved between
 * releases (`--output-format` was missing from early builds, and the
 * write-permission flag is spelled differently depending on version). Rather
 * than pin one spelling, we read `agy --help` once per version and build argv
 * only from flags the installed binary actually advertises.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cacheDir, ensureDir, readJson, writeJsonAtomic } from './state.mjs';

/** Flags the companion wants to use, in the order we probe for them. */
const PROBED_FLAGS = [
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

export function agyBinary() {
  return process.env.ANTIGRAVITY_AGY_BIN || 'agy';
}

function runAgy(args, { timeout = 15000, cwd } = {}) {
  return spawnSync(agyBinary(), args, {
    encoding: 'utf8',
    timeout,
    cwd,
    windowsHide: true,
  });
}

/**
 * Agent names `agy` can currently resolve, via its `agents` subcommand.
 * Returns null when the subcommand is unavailable, which is different from an
 * install that simply has no agents defined.
 */
export function listRegisteredAgents({ cwd } = {}) {
  const result = runAgy(['agents'], { cwd });
  if (result.error || result.status !== 0) return null;
  return (result.stdout || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * Locate the binary and read its version.
 * Returns `{ installed: false, reason }` instead of throwing so that `setup`
 * can report a diagnosis rather than a stack trace.
 */
export function probeBinary() {
  const result = runAgy(['--version']);

  if (result.error && result.error.code === 'ENOENT') {
    return { installed: false, reason: 'not-found', binary: agyBinary() };
  }
  if (result.error) {
    return { installed: false, reason: String(result.error.message), binary: agyBinary() };
  }

  const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
  const version = output.match(/\d+\.\d+\.\d+[\w.-]*/)?.[0] || output.split('\n')[0] || 'unknown';
  return { installed: true, version, binary: agyBinary() };
}

/**
 * `agy --help` lists every flag, print-mode ones included, so one call is
 * enough. Never probe with `-p --help`: `-p` takes a value, so that would run
 * "--help" as an actual prompt and bill a real model call.
 */
function helpText() {
  const result = runAgy(['--help']);
  if (result.error) return '';
  return `${result.stdout || ''}\n${result.stderr || ''}`;
}

function detectFromHelp(text) {
  const flags = {};
  for (const flag of PROBED_FLAGS) {
    // Match the flag only at a token boundary so `--mode` does not match
    // `--modes-list` and `--continue` does not match `--continuation`.
    flags[flag] = new RegExp(`${flag}(?![\\w-])`).test(text);
  }
  return flags;
}

/**
 * Capabilities of the installed binary, cached per version.
 * Set ANTIGRAVITY_SKIP_CAPABILITY_CACHE=1 to always re-probe.
 */
export function detectCapabilities({ refresh = false } = {}) {
  const binary = probeBinary();
  if (!binary.installed) return { ...binary, flags: {} };

  const key = createHash('sha256')
    .update(`${binary.binary}@${binary.version}`)
    .digest('hex')
    .slice(0, 16);
  const cacheFile = path.join(cacheDir(), `capabilities-${key}.json`);
  const useCache = !refresh && !process.env.ANTIGRAVITY_SKIP_CAPABILITY_CACHE;

  if (useCache) {
    const cached = readJson(cacheFile);
    if (cached?.flags) return { ...binary, flags: cached.flags, cached: true };
  }

  const flags = detectFromHelp(helpText());
  try {
    ensureDir(cacheDir());
    writeJsonAtomic(cacheFile, { version: binary.version, flags });
  } catch {
    // A read-only home directory should not break the run.
  }
  return { ...binary, flags, cached: false };
}

export function clearCapabilityCache() {
  try {
    for (const entry of fs.readdirSync(cacheDir())) {
      if (entry.startsWith('capabilities-')) fs.rmSync(path.join(cacheDir(), entry));
    }
  } catch {
    // Nothing cached yet.
  }
}

export const internals = { PROBED_FLAGS, detectFromHelp };
