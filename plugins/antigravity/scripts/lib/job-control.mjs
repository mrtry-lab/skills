/**
 * Background job bookkeeping.
 *
 * A background run is a detached `node agy-companion.mjs exec-job --job <id>`
 * process. The parent writes the record and exits immediately so Claude gets a
 * job id back; the detached child owns the actual `agy` run and writes the
 * result into the same record when it finishes.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { ensureDir, jobsDir, readJson, sessionKey, writeJsonAtomic } from './state.mjs';

export const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'orphaned']);

export function newJobId() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '');
  return `agy-${stamp}-${randomBytes(2).toString('hex')}`;
}

export function jobFile(id) {
  return path.join(jobsDir(), `${id}.json`);
}

export function jobLogFile(id) {
  return path.join(jobsDir(), `${id}.log`);
}

export function readJob(id) {
  return readJson(jobFile(id));
}

export function writeJob(record) {
  ensureDir(jobsDir());
  writeJsonAtomic(jobFile(record.id), { ...record, updatedAt: new Date().toISOString() });
  return record;
}

export function patchJob(id, patch) {
  const current = readJob(id);
  if (!current) return null;
  const next = { ...current, ...patch };
  writeJob(next);
  return next;
}

export function isAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * A record can claim to be running after its process died (machine restart,
 * SIGKILL). Reading a job always reconciles that claim against the OS.
 */
export function reconcile(record) {
  if (!record) return record;
  if (TERMINAL_STATUSES.has(record.status)) return record;
  if (record.pid && isAlive(record.pid)) return record;
  if (record.status === 'queued' && Date.now() - Date.parse(record.createdAt) < 10_000) {
    return record; // The detached child may not have claimed the record yet.
  }
  return patchJob(record.id, { status: 'orphaned', endedAt: new Date().toISOString() });
}

export function listJobs({ cwd = process.cwd(), all = false } = {}) {
  const { id: session } = sessionKey(cwd);
  let entries;
  try {
    entries = fs.readdirSync(jobsDir());
  } catch {
    return [];
  }

  return entries
    .filter((entry) => entry.endsWith('.json'))
    .map((entry) => readJob(entry.replace(/\.json$/, '')))
    .filter(Boolean)
    .filter((record) => all || record.sessionId === session)
    .map(reconcile)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function latestJob(options) {
  return listJobs(options)[0] || null;
}

export function createJobRecord(spec, { cwd = process.cwd() } = {}) {
  const { id: sessionId, workspace } = sessionKey(cwd);
  return writeJob({
    id: newJobId(),
    status: 'queued',
    createdAt: new Date().toISOString(),
    startedAt: null,
    endedAt: null,
    pid: null,
    sessionId,
    workspace,
    cwd: spec.cwd,
    prompt: spec.prompt,
    spec,
    conversationId: null,
    result: null,
    error: null,
  });
}

/**
 * Launch the detached worker for an existing job record.
 * `companionPath` is the absolute path of agy-companion.mjs.
 */
export function spawnWorker(record, companionPath) {
  ensureDir(jobsDir());
  const log = fs.openSync(jobLogFile(record.id), 'a');

  const child = spawn(process.execPath, [companionPath, 'exec-job', '--job', record.id], {
    cwd: record.cwd,
    env: process.env,
    detached: true,
    stdio: ['ignore', log, log],
  });
  child.unref();
  fs.closeSync(log);

  return patchJob(record.id, { pid: child.pid, status: 'running', startedAt: new Date().toISOString() });
}

/**
 * Stop a running job. The worker is detached into its own process group, so
 * signalling the group also reaches the `agy` grandchild.
 */
export function cancelJob(id) {
  const record = reconcile(readJob(id));
  if (!record) return { ok: false, reason: 'not-found' };
  if (TERMINAL_STATUSES.has(record.status)) {
    return { ok: false, reason: 'already-finished', record };
  }
  if (!record.pid) return { ok: false, reason: 'no-pid', record };

  let signalled = false;
  for (const target of [-record.pid, record.pid]) {
    try {
      process.kill(target, 'SIGTERM');
      signalled = true;
      break;
    } catch {
      // Try the bare pid next; the group may not exist on this platform.
    }
  }

  const next = patchJob(id, {
    status: 'cancelled',
    endedAt: new Date().toISOString(),
    error: signalled ? null : 'Process was already gone when cancel ran.',
  });
  return { ok: true, signalled, record: next };
}

export function readJobLog(id, { maxBytes = 8000 } = {}) {
  try {
    const text = fs.readFileSync(jobLogFile(id), 'utf8');
    return text.length > maxBytes ? `…\n${text.slice(-maxBytes)}` : text;
  } catch {
    return '';
  }
}
