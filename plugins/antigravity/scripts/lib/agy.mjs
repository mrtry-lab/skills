/**
 * Thin wrapper around headless `agy` runs.
 *
 * Everything the plugin knows about invoking Antigravity lives here: argv
 * construction, output normalization, and error classification. Callers get
 * one shape back regardless of which CLI version answered.
 */

import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { agyBinary, detectCapabilities } from './capabilities.mjs';
import { lastConversationId } from './state.mjs';

export class AgyError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'AgyError';
    this.code = code;
    Object.assign(this, details);
  }
}

const UNAUTHENTICATED_PATTERN =
  /authentication required|not authenticated|unauthenticated|please (sign|log) in|no credentials/i;

/**
 * agy 1.2.6 prints a structured failure line on stderr before exiting with
 * code 3: `AGY_ERROR: {"status":...,"code":...,"retryable":...,"error_id":...}`.
 * Older builds exited 1 with prose only, so this is best-effort: a miss just
 * leaves the raw stderr as the diagnosis.
 */
export function parseAgyError(stderr) {
  const line = (stderr || '').split('\n').find((candidate) => candidate.includes('AGY_ERROR:'));
  if (!line) return null;
  const start = line.indexOf('{', line.indexOf('AGY_ERROR:'));
  if (start === -1) return null;
  try {
    return JSON.parse(line.slice(start));
  } catch {
    return null;
  }
}

/**
 * Build the argv for one headless run.
 *
 * `capabilities.flags` gates every optional flag, so an older binary simply
 * gets a shorter command line instead of failing on an unknown option. Skipped
 * options are reported in `warnings` so the caller can tell the user why a
 * request was not honoured.
 */
export function buildArgv(spec, capabilities) {
  const flags = capabilities?.flags || {};
  const argv = ['-p', spec.prompt];
  const warnings = [];

  const supports = (flag) => flags[flag] !== false;

  if (supports('--output-format')) {
    argv.push('--output-format', 'json');
  } else {
    warnings.push('This agy build has no --output-format; falling back to text parsing.');
  }

  if (spec.model) {
    if (supports('--model')) argv.push('--model', spec.model);
    else warnings.push('This agy build has no --model; the request ran on the default model.');
  }

  if (spec.effort) {
    if (supports('--effort')) argv.push('--effort', spec.effort);
    else warnings.push('This agy build has no --effort; the request ran at the default effort.');
  }

  if (spec.agent) {
    if (supports('--agent')) argv.push('--agent', spec.agent);
    else warnings.push(`This agy build has no --agent; "${spec.agent}" was not applied.`);
  }

  if (spec.jsonSchema) {
    if (supports('--json-schema')) argv.push('--json-schema', spec.jsonSchema);
    else warnings.push('This agy build has no --json-schema; output is unstructured.');
  }

  // An explicit conversation id beats --continue: --continue resumes the most
  // recent conversation globally, which may belong to a different workspace.
  const resumeId = spec.conversationId || (spec.resumeLast ? spec.storedConversationId : null);
  if (resumeId && supports('--conversation')) {
    argv.push('--conversation', resumeId);
  } else if (spec.resumeLast && supports('--continue')) {
    argv.push('--continue');
  } else if (spec.resumeLast) {
    warnings.push('Nothing to resume for this workspace; started a fresh conversation.');
  }

  // agy 1.2.6 changed the headless default from five minutes to unlimited, so
  // an omitted timeout now means "wait forever" rather than "wait five
  // minutes". The companion always supplies one; a direct caller that does not
  // gets told what it just signed up for.
  if (spec.timeout && supports('--print-timeout')) {
    argv.push('--print-timeout', spec.timeout);
  } else if (!spec.timeout && supports('--print-timeout')) {
    warnings.push('No timeout was set; agy 1.2.6 and later run headless prompts without a limit.');
  }

  if (spec.sandbox && supports('--sandbox')) argv.push('--sandbox');

  if (spec.yolo) {
    if (supports('--dangerously-skip-permissions')) argv.push('--dangerously-skip-permissions');
    else warnings.push('This agy build has no --dangerously-skip-permissions.');
  } else if (spec.write) {
    // Only pass the flag when the binary advertises it. Guessing a spelling
    // would fail the whole run, and a write request must never silently
    // escalate to skipping every permission check.
    if (flags['--mode'] === true) {
      argv.push('--mode=accept-edits');
    } else {
      warnings.push(
        'No write-permission flag detected on this agy build. Edits then depend on toolPermission ' +
          'in ~/.gemini/antigravity-cli/settings.json and may be soft-denied.',
      );
    }
  }

  return { argv, warnings };
}

/**
 * Pull a result object out of stdout.
 *
 * JSON mode prints a single object, but diagnostics occasionally share the
 * stream, so we also try the last balanced `{...}` block before giving up and
 * treating stdout as the response text.
 */
export function parseOutput(stdout) {
  const text = (stdout || '').trim();
  if (!text) return { raw: null, response: '' };

  try {
    return { raw: JSON.parse(text), response: null };
  } catch {
    // Not a clean JSON document; keep looking.
  }

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return { raw: JSON.parse(text.slice(start, end + 1)), response: null };
    } catch {
      // Fall through to plain text.
    }
  }

  return { raw: null, response: text };
}

/** agy reports `SUCCESS` in upper case (1.1.11 through 1.2.6), so matching must ignore casing. */
const FAILED_STATUS = /^(error|fail|cancel|abort|timeout)/i;

export function normalizeResult({ raw, response }, { exitCode, stderr, warnings = [] }) {
  const usage = raw?.usage || null;
  const status = raw?.status ? String(raw.status) : null;
  const structuredError = parseAgyError(stderr);
  return {
    ok: exitCode === 0 && !(status && FAILED_STATUS.test(status)),
    status: status || (exitCode === 0 ? 'completed' : 'error'),
    conversationId: raw?.conversation_id || raw?.conversationId || null,
    response: raw?.response ?? response ?? '',
    durationSeconds: raw?.duration_seconds ?? null,
    numTurns: raw?.num_turns ?? null,
    usage: usage
      ? {
          input: usage.input_tokens ?? usage.input ?? null,
          output: usage.output_tokens ?? usage.output ?? null,
          total: usage.total_tokens ?? usage.total ?? null,
        }
      : null,
    structuredOutput: raw?.structured_output ?? null,
    error: raw?.error || structuredError || null,
    exitCode,
    stderr: (stderr || '').trim(),
    warnings,
  };
}

function classifyFailure({ exitCode, stderr, spawnError }) {
  if (spawnError?.code === 'ENOENT') {
    return new AgyError(
      'AGY_NOT_FOUND',
      `Antigravity CLI not found (looked for "${agyBinary()}"). Run /antigravity:setup.`,
    );
  }
  if (spawnError) {
    return new AgyError('AGY_SPAWN_FAILED', spawnError.message, { cause: spawnError });
  }
  const structured = parseAgyError(stderr);
  if (structured && /unauthenticated|permission_denied/i.test(String(structured.status || ''))) {
    return new AgyError(
      'AGY_UNAUTHENTICATED',
      'Antigravity rejected the request as unauthenticated. Run `agy` once in an interactive terminal to sign in.',
      { exitCode, stderr, structured },
    );
  }
  if (UNAUTHENTICATED_PATTERN.test(stderr || '')) {
    return new AgyError(
      'AGY_UNAUTHENTICATED',
      'Antigravity has no cached credentials. Run `agy` once in an interactive terminal to sign in.',
      { exitCode, stderr },
    );
  }
  return null;
}

/**
 * Run one headless task and resolve with a normalized result.
 * Rejects only when the CLI could not be run at all; a failed-but-answered run
 * resolves with `ok: false` so the caller can still show what came back.
 */
export function runTask(spec, { capabilities, signal, onStderr } = {}) {
  const caps = capabilities || detectCapabilities();

  if (!caps.installed) {
    return Promise.reject(
      new AgyError(
        'AGY_NOT_FOUND',
        `Antigravity CLI not found (looked for "${agyBinary()}"). Run /antigravity:setup.`,
      ),
    );
  }

  // An explicit `storedConversationId: null` means "resume nothing"; only look
  // the id up when the caller left the field out entirely.
  const resolved = {
    ...spec,
    storedConversationId:
      'storedConversationId' in spec ? spec.storedConversationId : lastConversationId(spec.cwd),
  };
  const { argv, warnings } = buildArgv(resolved, caps);

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(agyBinary(), argv, {
        cwd: resolved.cwd,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        signal,
        windowsHide: true,
      });
    } catch (error) {
      reject(classifyFailure({ spawnError: error }) || error);
      return;
    }

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      onStderr?.(String(chunk));
    });

    child.on('error', (error) => {
      reject(classifyFailure({ spawnError: error }) || error);
    });

    child.on('close', (exitCode) => {
      const failure = exitCode === 0 ? null : classifyFailure({ exitCode, stderr });
      if (failure) {
        reject(failure);
        return;
      }
      resolve(normalizeResult(parseOutput(stdout), { exitCode, stderr, warnings }));
    });
  });
}

/** Read a prompt from `--prompt-file`, used for prompts too long for argv. */
export function readPromptFile(file) {
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch (error) {
    throw new AgyError('PROMPT_FILE_UNREADABLE', `Cannot read prompt file "${file}": ${error.message}`);
  }
}

export const internals = { UNAUTHENTICATED_PATTERN, classifyFailure };
