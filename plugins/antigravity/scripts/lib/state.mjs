/**
 * On-disk state for the Antigravity companion.
 *
 * Two things need to outlive a single command:
 *   - the last Antigravity conversation id per workspace, so `--resume` works
 *   - background job records, so /status, /result and /cancel have something
 *     to read
 *
 * Everything lives under ANTIGRAVITY_PLUGIN_HOME (default ~/.claude/antigravity).
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function pluginHome() {
  const override = process.env.ANTIGRAVITY_PLUGIN_HOME;
  if (override) return path.resolve(override);
  return path.join(os.homedir(), '.claude', 'antigravity');
}

export function sessionsDir() {
  return path.join(pluginHome(), 'sessions');
}

export function jobsDir() {
  return path.join(pluginHome(), 'jobs');
}

export function cacheDir() {
  return path.join(pluginHome(), 'cache');
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Resolve the workspace a run belongs to. The git root is preferred so that
 * running from a subdirectory still resumes the same conversation; a plain
 * directory is used when there is no repository.
 */
export function resolveWorkspace(cwd = process.cwd()) {
  try {
    const root = execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (root) return root;
  } catch {
    // Not a repository, or git is unavailable. Fall through to cwd.
  }
  return path.resolve(cwd);
}

/**
 * Key used to scope conversation state. A Claude session id, when the harness
 * exposes one, keeps separate Claude threads from stealing each other's
 * Antigravity conversation; otherwise the workspace is the unit.
 */
export function sessionKey(cwd = process.cwd()) {
  const workspace = resolveWorkspace(cwd);
  const claudeSession = process.env.CLAUDE_SESSION_ID || '';
  const digest = createHash('sha256')
    .update(`${workspace}::${claudeSession}`)
    .digest('hex')
    .slice(0, 16);
  const label = path.basename(workspace).replace(/[^\w.-]+/g, '-') || 'workspace';
  return { workspace, id: `${label}-${digest}` };
}

function sessionFile(cwd) {
  return path.join(sessionsDir(), `${sessionKey(cwd).id}.json`);
}

export function readSession(cwd = process.cwd()) {
  try {
    return JSON.parse(fs.readFileSync(sessionFile(cwd), 'utf8'));
  } catch {
    return null;
  }
}

export function writeSession(patch, cwd = process.cwd()) {
  ensureDir(sessionsDir());
  const current = readSession(cwd) || {};
  const next = {
    ...current,
    ...patch,
    workspace: sessionKey(cwd).workspace,
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(sessionFile(cwd), next);
  return next;
}

/** The conversation id a `--resume` run should continue, if any. */
export function lastConversationId(cwd = process.cwd()) {
  const session = readSession(cwd);
  return session?.conversationId || null;
}

export function writeJsonAtomic(file, value) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
}

export function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}
