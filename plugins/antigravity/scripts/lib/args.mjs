/**
 * Argument handling for the Antigravity companion.
 *
 * Claude Code hands us a single raw string that mixes routing flags with the
 * natural-language task text. We tokenize it once, pull the flags we know
 * about, and treat everything left over as the prompt.
 */

/** Flags that take a value. Everything else is treated as a boolean flag. */
const VALUE_FLAGS = new Set([
  '--model',
  '--effort',
  '--agent',
  '--agent-file',
  '--agent-scope',
  '--prompt-file',
  '--timeout',
  '--cwd',
  '--job',
  '--conversation',
  '--json-schema',
]);

const KNOWN_BOOLEAN_FLAGS = new Set([
  '--background',
  '--wait',
  '--resume-last',
  '--resume',
  '--fresh',
  '--write',
  '--read-only',
  '--sandbox',
  '--yolo',
  '--json',
  '--all',
  '--last',
  '--quiet',
]);

const VALID_EFFORTS = new Set(['low', 'medium', 'high']);

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
    this.code = 'USAGE';
  }
}

/**
 * Split a raw command string into tokens, honouring single and double quotes
 * plus backslash escapes. Node gives us `process.argv` already split when the
 * caller quotes properly, but Claude often passes one big string, so both
 * paths funnel through here.
 */
export function tokenize(input) {
  if (Array.isArray(input)) return input.flatMap((part) => tokenize(part));
  if (typeof input !== 'string') return [];

  const tokens = [];
  let current = '';
  let quote = null;
  let started = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];

    if (char === '\\' && quote !== "'" && i + 1 < input.length) {
      current += input[i + 1];
      started = true;
      i += 1;
      continue;
    }

    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      started = true;
      continue;
    }

    if (/\s/.test(char)) {
      if (started) {
        tokens.push(current);
        current = '';
        started = false;
      }
      continue;
    }

    current += char;
    started = true;
  }

  if (started) tokens.push(current);
  return tokens;
}

/**
 * Separate flags from free text.
 *
 * Unknown `--flags` are kept in `flags` too, so a newer Antigravity option can
 * be passed through without a companion release. They never leak into the
 * prompt text.
 */
export function parseArgs(input) {
  const tokens = tokenize(input);
  const flags = Object.create(null);
  const positional = [];
  let passthroughOnly = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];

    if (passthroughOnly) {
      positional.push(token);
      continue;
    }

    if (token === '--') {
      passthroughOnly = true;
      continue;
    }

    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }

    const eq = token.indexOf('=');
    if (eq !== -1) {
      flags[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }

    const name = token.slice(2);
    if (VALUE_FLAGS.has(token)) {
      const value = tokens[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new UsageError(`${token} requires a value`);
      }
      flags[name] = value;
      i += 1;
      continue;
    }

    flags[name] = true;
  }

  return { flags, positional, text: positional.join(' ').trim() };
}

/**
 * Turn parsed flags into the task specification the runtime consumes.
 * Validation lives here so every entry point (foreground, background worker,
 * tests) sees the same rules.
 */
export function buildTaskSpec(parsed, { cwd = process.cwd() } = {}) {
  const { flags, text } = parsed;

  if (flags.effort && !VALID_EFFORTS.has(String(flags.effort))) {
    throw new UsageError(
      `--effort must be one of ${[...VALID_EFFORTS].join(', ')} (got "${flags.effort}")`,
    );
  }

  if (flags.write && flags['read-only']) {
    throw new UsageError('--write and --read-only cannot be combined');
  }

  if (flags.resume && flags.fresh) {
    throw new UsageError('--resume and --fresh cannot be combined');
  }

  const agentScope = flags['agent-scope'] ? String(flags['agent-scope']) : 'workspace';
  if (!['workspace', 'global'].includes(agentScope)) {
    throw new UsageError(`--agent-scope must be workspace or global (got "${agentScope}")`);
  }

  const resumeLast = Boolean(flags['resume-last'] || flags.resume) && !flags.fresh;

  return {
    prompt: text,
    promptFile: flags['prompt-file'] ? String(flags['prompt-file']) : null,
    cwd: flags.cwd ? String(flags.cwd) : cwd,
    model: flags.model ? String(flags.model) : null,
    effort: flags.effort ? String(flags.effort) : null,
    agent: flags.agent ? String(flags.agent) : null,
    agentFile: flags['agent-file'] ? String(flags['agent-file']) : null,
    agentScope,
    jsonSchema: flags['json-schema'] ? String(flags['json-schema']) : null,
    conversationId: flags.conversation ? String(flags.conversation) : null,
    resumeLast,
    background: Boolean(flags.background) && !flags.wait,
    write: Boolean(flags.write) && !flags['read-only'],
    readOnly: Boolean(flags['read-only']),
    sandbox: Boolean(flags.sandbox),
    yolo: Boolean(flags.yolo),
    timeout: flags.timeout ? String(flags.timeout) : null,
    json: Boolean(flags.json),
  };
}

export const internals = { VALUE_FLAGS, KNOWN_BOOLEAN_FLAGS, VALID_EFFORTS };
