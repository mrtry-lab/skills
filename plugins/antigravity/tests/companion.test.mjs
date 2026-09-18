import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { makeSandbox, runCompanion, waitFor } from './helpers.mjs';

const JOB_ID = /agy-\d{8}T\d{6}-[0-9a-f]{4}/;

function argvLog(sandbox) {
  const file = path.join(sandbox.root, 'argv.log');
  const read = () => {
    try {
      return fs
        .readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    } catch {
      return [];
    }
  };

  return {
    file,
    read,
    /**
     * Real task invocations only. Capability probes (`--help`, `--version`)
     * and the agent listing (`agents`) share the same log.
     */
    runs() {
      return read().filter((argv) => argv.includes('-p'));
    },
  };
}

test('an unknown command explains itself', async () => {
  const sandbox = makeSandbox('agy-cmd');
  try {
    const { code, stdout } = await runCompanion(['nonsense'], { sandbox });
    assert.equal(code, 2);
    assert.match(stdout, /Unknown command/);
    assert.match(stdout, /Available: setup, task, status, result, cancel/);
  } finally {
    sandbox.cleanup();
  }
});

test('task with no text asks for a task instead of running', async () => {
  const sandbox = makeSandbox('agy-empty');
  try {
    const { code, stdout } = await runCompanion(['task'], { sandbox });
    assert.equal(code, 1);
    assert.match(stdout, /No task text supplied/);
  } finally {
    sandbox.cleanup();
  }
});

test('a foreground task returns the answer and records the conversation', async () => {
  const sandbox = makeSandbox('agy-fg');
  const log = argvLog(sandbox);
  try {
    const { code, stdout } = await runCompanion(['task', 'summarize the diff'], {
      sandbox,
      env: { FAKE_AGY_ARGV_LOG: log.file },
    });

    assert.equal(code, 0);
    assert.match(stdout, /handled: summarize the diff/);
    assert.match(stdout, /conversation conv-new/);
    assert.match(stdout, JOB_ID);

    const run = log.runs()[0];
    assert.deepEqual(run.slice(0, 2), ['-p', 'summarize the diff']);
    assert.ok(run.includes('--print-timeout'));
    assert.equal(run[run.indexOf('--print-timeout') + 1], '5m');
  } finally {
    sandbox.cleanup();
  }
});

test('a completed run becomes a resume candidate and is continued by --resume', async () => {
  const sandbox = makeSandbox('agy-resume');
  const log = argvLog(sandbox);
  try {
    await runCompanion(['task', 'first pass'], { sandbox });

    const candidate = await runCompanion(['task-resume-candidate'], { sandbox });
    const payload = JSON.parse(candidate.stdout);
    assert.equal(payload.available, true);
    assert.equal(payload.conversationId, 'conv-new');

    await runCompanion(['task', '--resume', 'keep going'], {
      sandbox,
      env: { FAKE_AGY_ARGV_LOG: log.file },
    });

    const run = log.runs()[0];
    assert.ok(run.includes('--conversation'));
    assert.equal(run[run.indexOf('--conversation') + 1], 'conv-new');
  } finally {
    sandbox.cleanup();
  }
});

test('--fresh ignores the stored conversation', async () => {
  const sandbox = makeSandbox('agy-fresh');
  const log = argvLog(sandbox);
  try {
    await runCompanion(['task', 'first pass'], { sandbox });
    await runCompanion(['task', '--fresh', 'unrelated work'], {
      sandbox,
      env: { FAKE_AGY_ARGV_LOG: log.file },
    });

    const run = log.runs()[0];
    assert.ok(!run.includes('--conversation'));
    assert.ok(!run.includes('--continue'));
  } finally {
    sandbox.cleanup();
  }
});

test('--agent-file installs into the workspace agents root and runs under its name', async () => {
  const sandbox = makeSandbox('agy-agent-file');
  const log = argvLog(sandbox);
  const installed = path.join(sandbox.workspace, '.agents', 'agents', 'strict-reviewer.md');
  try {
    const definition = path.join(sandbox.workspace, 'reviewer.md');
    fs.writeFileSync(definition, '---\nname: Strict Reviewer\n---\nBe strict.\n');

    const { code, stdout } = await runCompanion(['task', '--agent-file', definition, 'review the patch'], {
      sandbox,
      // Point the fixture's `agents` listing at the same root agy would scan.
      env: {
        FAKE_AGY_ARGV_LOG: log.file,
        FAKE_AGY_AGENT_DIRS: path.join(sandbox.workspace, '.agents', 'agents'),
      },
    });
    assert.equal(code, 0);
    assert.ok(fs.existsSync(installed), 'definition should land in <workspace>/.agents/agents/');
    assert.ok(!/does not list/.test(stdout), 'a resolved agent should not warn');

    const run = log.runs()[0];
    assert.equal(run[run.indexOf('--agent') + 1], 'strict-reviewer');
    assert.equal(run[run.indexOf('-p') + 1], 'review the patch');
  } finally {
    sandbox.cleanup();
  }
});

test('an agent Antigravity does not resolve is reported instead of running silently', async () => {
  const sandbox = makeSandbox('agy-agent-unresolved');
  try {
    const definition = path.join(sandbox.workspace, 'ghost.md');
    fs.writeFileSync(definition, '---\nname: ghost\n---\nBoo.\n');

    // No FAKE_AGY_AGENT_DIRS, so the fixture resolves nothing: the same shape
    // as an untrusted workspace whose customizations agy ignores.
    const { code, stdout } = await runCompanion(['task', '--agent-file', definition, 'do it'], {
      sandbox,
    });
    assert.equal(code, 0);
    assert.match(stdout, /does not list "ghost"/);
    assert.match(stdout, /--agent-scope global/);
  } finally {
    sandbox.cleanup();
  }
});

test('--agent-scope global installs outside the workspace', async () => {
  const sandbox = makeSandbox('agy-agent-global');
  const globalDir = path.join(sandbox.root, 'global-agents');
  try {
    const definition = path.join(sandbox.workspace, 'helper.md');
    fs.writeFileSync(definition, '---\nname: helper\n---\nHelp.\n');

    const { code } = await runCompanion(
      ['task', '--agent-file', definition, '--agent-scope', 'global', 'do it'],
      { sandbox, env: { ANTIGRAVITY_AGENTS_DIR: globalDir, FAKE_AGY_AGENT_DIRS: globalDir } },
    );
    assert.equal(code, 0);
    assert.ok(fs.existsSync(path.join(globalDir, 'helper.md')));
    assert.ok(!fs.existsSync(path.join(sandbox.workspace, '.agents')));
  } finally {
    sandbox.cleanup();
  }
});

test('an invalid --agent-scope is rejected before anything runs', async () => {
  const sandbox = makeSandbox('agy-agent-scope-bad');
  try {
    const { code, stdout } = await runCompanion(['task', '--agent-scope', 'sideways', 'do it'], {
      sandbox,
    });
    assert.equal(code, 1);
    assert.match(stdout, /--agent-scope must be workspace or global/);
  } finally {
    sandbox.cleanup();
  }
});

test('a background task returns a job id, then a collectable result', async () => {
  const sandbox = makeSandbox('agy-bg');
  try {
    const started = await runCompanion(['task', '--background', 'long investigation'], { sandbox });
    assert.equal(started.code, 0);
    const jobId = started.stdout.match(JOB_ID)?.[0];
    assert.ok(jobId, 'background run should print a job id');

    await waitFor(async () => {
      const status = await runCompanion(['status', jobId, '--json'], { sandbox });
      return JSON.parse(status.stdout).status === 'completed';
    });

    const result = await runCompanion(['result', jobId], { sandbox });
    assert.equal(result.code, 0);
    assert.match(result.stdout, /handled: long investigation/);

    const table = await runCompanion(['status'], { sandbox });
    assert.match(table.stdout, /\| job \| status \| elapsed \| task \|/);
    assert.match(table.stdout, new RegExp(jobId));
  } finally {
    sandbox.cleanup();
  }
});

test('result with no argument falls back to the most recent job', async () => {
  const sandbox = makeSandbox('agy-result-last');
  try {
    await runCompanion(['task', 'only run'], { sandbox });
    const { code, stdout } = await runCompanion(['result'], { sandbox });
    assert.equal(code, 0);
    assert.match(stdout, /handled: only run/);
  } finally {
    sandbox.cleanup();
  }
});

test('cancel stops a running background job', async () => {
  const sandbox = makeSandbox('agy-cancel');
  try {
    const started = await runCompanion(['task', '--background', 'never ends'], {
      sandbox,
      env: { FAKE_AGY_MODE: 'slow' },
    });
    const jobId = started.stdout.match(JOB_ID)[0];

    await waitFor(async () => {
      const status = await runCompanion(['status', jobId, '--json'], { sandbox });
      return JSON.parse(status.stdout).status === 'running';
    });

    const cancelled = await runCompanion(['cancel', jobId], { sandbox });
    assert.equal(cancelled.code, 0);
    assert.match(cancelled.stdout, /Cancelled job/);

    const after = await runCompanion(['status', jobId, '--json'], { sandbox });
    assert.equal(JSON.parse(after.stdout).status, 'cancelled');
  } finally {
    sandbox.cleanup();
  }
});

test('status is empty before anything has run', async () => {
  const sandbox = makeSandbox('agy-status-empty');
  try {
    const { stdout } = await runCompanion(['status'], { sandbox });
    assert.match(stdout, /No Antigravity jobs recorded/);
  } finally {
    sandbox.cleanup();
  }
});

test('setup reports the binary and the flags it advertises', async () => {
  const sandbox = makeSandbox('agy-setup');
  try {
    const { stdout } = await runCompanion(['setup', '--json', '--no-probe'], { sandbox });
    const report = JSON.parse(stdout);
    assert.equal(report.installed, true);
    assert.match(report.version, /1\.2\.6/);
    assert.equal(report.flags['--output-format'], true);
    assert.deepEqual(report.missingCritical, []);
  } finally {
    sandbox.cleanup();
  }
});

test('setup flags an older build that lacks critical options', async () => {
  const sandbox = makeSandbox('agy-setup-old');
  try {
    const { stdout } = await runCompanion(['setup', '--json', '--no-probe'], {
      sandbox,
      env: { FAKE_AGY_FLAGS: '--model,--effort' },
    });
    const report = JSON.parse(stdout);
    assert.equal(report.flags['--output-format'], false);
    assert.deepEqual(report.missingCritical, ['--output-format', '--conversation']);
  } finally {
    sandbox.cleanup();
  }
});

test('setup detects a missing binary and stays actionable', async () => {
  const sandbox = makeSandbox('agy-setup-missing');
  try {
    const { code, stdout } = await runCompanion(['setup'], {
      sandbox,
      env: { ANTIGRAVITY_AGY_BIN: '/nonexistent/agy' },
    });
    assert.equal(code, 1);
    assert.match(stdout, /install\.sh/);
  } finally {
    sandbox.cleanup();
  }
});

test('setup reports an unauthenticated install', async () => {
  const sandbox = makeSandbox('agy-setup-unauth');
  try {
    const { code, stdout } = await runCompanion(['setup', '--json'], {
      sandbox,
      env: { FAKE_AGY_MODE: 'unauth' },
    });
    assert.equal(code, 1);
    const report = JSON.parse(stdout);
    assert.equal(report.installed, true);
    assert.equal(report.authenticated, false);
    assert.match(report.authNote, /no cached credentials/);
  } finally {
    sandbox.cleanup();
  }
});

test('an unauthenticated task fails with setup guidance', async () => {
  const sandbox = makeSandbox('agy-task-unauth');
  try {
    const { code, stdout } = await runCompanion(['task', 'do something'], {
      sandbox,
      env: { FAKE_AGY_MODE: 'unauth' },
    });
    assert.equal(code, 1);
    assert.match(stdout, /no cached credentials/i);
    assert.match(stdout, /interactive terminal/);
  } finally {
    sandbox.cleanup();
  }
});

test('an older build without --output-format still returns text', async () => {
  const sandbox = makeSandbox('agy-old-build');
  try {
    const { code, stdout } = await runCompanion(['task', 'plain text please'], {
      sandbox,
      env: { FAKE_AGY_FLAGS: '--model,--effort' },
    });
    assert.equal(code, 0);
    assert.match(stdout, /handled: plain text please/);
    assert.match(stdout, /Note:.*--output-format/);
  } finally {
    sandbox.cleanup();
  }
});

test('setup distinguishes a skipped auth probe from a failed one', async () => {
  const sandbox = makeSandbox('agy-setup-noprobe');
  try {
    const { code, stdout } = await runCompanion(['setup', '--no-probe'], { sandbox });
    assert.equal(code, 0, 'a skipped probe is not a failure');
    assert.match(stdout, /➖ authentication: not checked/);
    assert.ok(!/sign in once interactively/.test(stdout), 'no sign-in prompt when auth was not checked');
  } finally {
    sandbox.cleanup();
  }
});

test('setup inspects the Antigravity CLI settings file, not the Gemini CLI one', async () => {
  const sandbox = makeSandbox('agy-settings');
  try {
    const home = path.join(sandbox.root, 'fakehome');
    const dir = path.join(home, '.gemini', 'antigravity-cli');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'settings.json'),
      JSON.stringify({ toolPermission: 'proceed-in-sandbox', enableTerminalSandbox: true }),
    );
    // A Gemini CLI settings file must not be mistaken for the Antigravity one.
    fs.writeFileSync(path.join(home, '.gemini', 'settings.json'), JSON.stringify({ security: {} }));

    const { stdout } = await runCompanion(['setup', '--json', '--no-probe'], {
      sandbox,
      env: { HOME: home },
    });
    const report = JSON.parse(stdout);
    assert.equal(report.toolPermission, 'proceed-in-sandbox');
    assert.equal(report.settingsFound, true);
    assert.match(report.settingsNote, /antigravity-cli\/settings\.json/);
    assert.match(report.settingsNote, /terminal sandbox enabled/);
  } finally {
    sandbox.cleanup();
  }
});

test('a confirmation-requiring permission mode is reported as unfit for headless runs', async () => {
  const sandbox = makeSandbox('agy-settings-strict');
  try {
    const home = path.join(sandbox.root, 'fakehome');
    const dir = path.join(home, '.gemini', 'antigravity-cli');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ toolPermission: 'strict' }));

    const { stdout } = await runCompanion(['setup', '--json', '--no-probe'], {
      sandbox,
      env: { HOME: home },
    });
    const report = JSON.parse(stdout);
    assert.equal(report.toolPermission, 'strict');
    assert.equal(report.settingsFound, false);
    assert.match(report.settingsNote, /soft-denied/);
    assert.match(report.settingsNote, /proceed-in-sandbox/);
  } finally {
    sandbox.cleanup();
  }
});
