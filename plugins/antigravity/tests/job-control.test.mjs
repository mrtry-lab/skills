import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cancelJob,
  createJobRecord,
  isAlive,
  listJobs,
  newJobId,
  patchJob,
  readJob,
  reconcile,
} from '../scripts/lib/job-control.mjs';
import { makeSandbox } from './helpers.mjs';

function withHome(sandbox, fn) {
  const previous = process.env.ANTIGRAVITY_PLUGIN_HOME;
  process.env.ANTIGRAVITY_PLUGIN_HOME = sandbox.home;
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env.ANTIGRAVITY_PLUGIN_HOME;
    else process.env.ANTIGRAVITY_PLUGIN_HOME = previous;
  }
}

const baseSpec = (cwd) => ({ prompt: 'investigate the flake', cwd });

test('job ids are unique and readable', () => {
  const a = newJobId();
  const b = newJobId();
  assert.match(a, /^agy-\d{8}T\d{6}-[0-9a-f]{4}$/);
  assert.notEqual(a, b);
});

test('a created job round-trips through disk', () => {
  const sandbox = makeSandbox('agy-jobs');
  try {
    withHome(sandbox, () => {
      const record = createJobRecord(baseSpec(sandbox.workspace), { cwd: sandbox.workspace });
      const loaded = readJob(record.id);
      assert.equal(loaded.status, 'queued');
      assert.equal(loaded.prompt, 'investigate the flake');
      assert.equal(loaded.cwd, sandbox.workspace);
    });
  } finally {
    sandbox.cleanup();
  }
});

test('jobs are scoped to the workspace that created them', () => {
  const one = makeSandbox('agy-scope-a');
  const two = makeSandbox('agy-scope-b');
  try {
    // Both sandboxes share a plugin home so the filter, not the directory, does the work.
    const previous = process.env.ANTIGRAVITY_PLUGIN_HOME;
    process.env.ANTIGRAVITY_PLUGIN_HOME = one.home;
    try {
      createJobRecord(baseSpec(one.workspace), { cwd: one.workspace });
      createJobRecord(baseSpec(two.workspace), { cwd: two.workspace });

      assert.equal(listJobs({ cwd: one.workspace }).length, 1);
      assert.equal(listJobs({ cwd: two.workspace }).length, 1);
      assert.equal(listJobs({ cwd: one.workspace, all: true }).length, 2);
    } finally {
      if (previous === undefined) delete process.env.ANTIGRAVITY_PLUGIN_HOME;
      else process.env.ANTIGRAVITY_PLUGIN_HOME = previous;
    }
  } finally {
    one.cleanup();
    two.cleanup();
  }
});

test('a running record whose process died is reconciled to orphaned', () => {
  const sandbox = makeSandbox('agy-orphan');
  try {
    withHome(sandbox, () => {
      const record = createJobRecord(baseSpec(sandbox.workspace), { cwd: sandbox.workspace });
      // A pid that cannot exist; reconcile must notice rather than trust the record.
      patchJob(record.id, { status: 'running', pid: 2 ** 22, startedAt: new Date().toISOString() });

      const reconciled = reconcile(readJob(record.id));
      assert.equal(reconciled.status, 'orphaned');
    });
  } finally {
    sandbox.cleanup();
  }
});

test('a freshly queued job is not treated as orphaned', () => {
  const sandbox = makeSandbox('agy-queued');
  try {
    withHome(sandbox, () => {
      const record = createJobRecord(baseSpec(sandbox.workspace), { cwd: sandbox.workspace });
      assert.equal(reconcile(readJob(record.id)).status, 'queued');
    });
  } finally {
    sandbox.cleanup();
  }
});

test('cancelling a finished job reports why it did nothing', () => {
  const sandbox = makeSandbox('agy-cancel-done');
  try {
    withHome(sandbox, () => {
      const record = createJobRecord(baseSpec(sandbox.workspace), { cwd: sandbox.workspace });
      patchJob(record.id, { status: 'completed', endedAt: new Date().toISOString() });

      const outcome = cancelJob(record.id);
      assert.equal(outcome.ok, false);
      assert.equal(outcome.reason, 'already-finished');
    });
  } finally {
    sandbox.cleanup();
  }
});

test('cancelling an unknown job is not fatal', () => {
  const sandbox = makeSandbox('agy-cancel-missing');
  try {
    withHome(sandbox, () => {
      assert.deepEqual(cancelJob('agy-does-not-exist'), { ok: false, reason: 'not-found' });
    });
  } finally {
    sandbox.cleanup();
  }
});

test('isAlive recognises this process', () => {
  assert.equal(isAlive(process.pid), true);
  assert.equal(isAlive(null), false);
});
