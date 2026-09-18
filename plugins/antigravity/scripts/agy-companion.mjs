#!/usr/bin/env node
/**
 * Antigravity companion — the single entry point every slash command calls.
 *
 * Usage:
 *   agy-companion.mjs setup [--json] [--no-probe] [--refresh]
 *   agy-companion.mjs task "<task text>" [--background] [--resume|--fresh]
 *                                        [--model M] [--effort low|medium|high]
 *                                        [--agent NAME] [--agent-file FILE]
 *                                        [--prompt-file FILE] [--json-schema S]
 *                                        [--write|--read-only] [--sandbox] [--yolo]
 *                                        [--timeout DURATION] [--cwd DIR]
 *   agy-companion.mjs status [JOB_ID] [--all] [--json]
 *   agy-companion.mjs result [JOB_ID|--last] [--json]
 *   agy-companion.mjs cancel [JOB_ID|--all]
 *   agy-companion.mjs task-resume-candidate [--json]
 *   agy-companion.mjs exec-job --job JOB_ID        (internal worker)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { UsageError, buildTaskSpec, parseArgs } from './lib/args.mjs';
import { AgyError, readPromptFile, runTask } from './lib/agy.mjs';
import { clearCapabilityCache, detectCapabilities, listRegisteredAgents } from './lib/capabilities.mjs';
import {
  globalAgentsDir,
  installAgentDefinition,
  listAgentDefinitions,
  verifyAgentRegistered,
  workspaceAgentsDir,
} from './lib/agent-defs.mjs';
import {
  TERMINAL_STATUSES,
  cancelJob,
  createJobRecord,
  latestJob,
  listJobs,
  patchJob,
  readJob,
  readJobLog,
  reconcile,
  spawnWorker,
  writeJob,
} from './lib/job-control.mjs';
import { lastConversationId, writeSession } from './lib/state.mjs';
import {
  renderError,
  renderJobDetail,
  renderJobList,
  renderJobStarted,
  renderSetup,
  renderTaskResult,
} from './lib/render.mjs';

const COMPANION_PATH = fileURLToPath(import.meta.url);

/**
 * Foreground runs must finish inside Claude's Bash timeout; background runs
 * need not. These are the companion's own caps, not agy's: since 1.2.6 a
 * headless run with no --print-timeout has no limit at all, so leaving the
 * timeout unset would hang the Bash call rather than fall back to five minutes.
 */
const DEFAULT_FOREGROUND_TIMEOUT = '5m';
const DEFAULT_BACKGROUND_TIMEOUT = '30m';

const CRITICAL_FLAGS = ['--output-format', '--conversation'];

function out(text) {
  process.stdout.write(`${text.replace(/\s+$/, '')}\n`);
}

function outJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Resolve everything that must be settled before a run starts, so that a
 * background worker inherits a fully-specified job.
 */
function prepareSpec(parsed) {
  const spec = buildTaskSpec(parsed);

  if (spec.promptFile) {
    const fromFile = readPromptFile(spec.promptFile);
    spec.prompt = spec.prompt ? `${spec.prompt}\n\n${fromFile}` : fromFile;
  }
  if (!spec.prompt) {
    throw new UsageError('No task text supplied. Say what Antigravity should do.');
  }

  if (spec.agentFile) {
    const installed = installAgentDefinition({
      file: spec.agentFile,
      cwd: spec.cwd,
      name: spec.agent,
      scope: spec.agentScope,
    });
    spec.agent = installed.name;
    spec.agentInstall = installed;

    // A definition Antigravity does not load would silently run under the
    // default agent, so confirm it resolves before the task starts.
    const check = verifyAgentRegistered(installed.name, { cwd: spec.cwd });
    spec.agentInstall.verified = check.verified;
    if (!check.verified && check.reason === 'not-discovered') {
      spec.agentWarning =
        `Antigravity does not list "${installed.name}" after installing it to ${installed.path}. ` +
        (installed.scope === 'workspace'
          ? 'Workspace customizations are ignored in folders Antigravity does not trust. ' +
            'Trust this folder in Antigravity, or rerun with --agent-scope global.'
          : 'Check the definition frontmatter (name and description are required).');
    }
  }

  if (!spec.timeout) {
    spec.timeout = spec.background ? DEFAULT_BACKGROUND_TIMEOUT : DEFAULT_FOREGROUND_TIMEOUT;
  }

  spec.storedConversationId = lastConversationId(spec.cwd);
  return spec;
}

/** Surface an unresolved agent definition alongside the CLI's own warnings. */
function withAgentWarning(spec, result) {
  if (spec.agentWarning) result.warnings = [spec.agentWarning, ...(result.warnings || [])];
  return result;
}

/** Persist the conversation id so the next `--resume` continues this thread. */
function recordConversation(spec, result) {
  if (!result?.conversationId) return;
  writeSession({ conversationId: result.conversationId, lastPrompt: spec.prompt }, spec.cwd);
}

async function commandTask(parsed) {
  const spec = prepareSpec(parsed);

  if (spec.background) {
    const record = createJobRecord(spec, { cwd: spec.cwd });
    const started = spawnWorker(record, COMPANION_PATH);
    if (spec.json) {
      outJson({ ok: true, job: started });
      return 0;
    }
    out(renderJobStarted(started));
    return 0;
  }

  const record = writeJob({ ...createJobRecord(spec, { cwd: spec.cwd }), status: 'running', pid: process.pid, startedAt: new Date().toISOString() });

  try {
    const result = withAgentWarning(spec, await runTask(spec));
    recordConversation(spec, result);
    patchJob(record.id, {
      status: result.ok ? 'completed' : 'failed',
      endedAt: new Date().toISOString(),
      conversationId: result.conversationId,
      result,
    });

    if (spec.json) {
      outJson({ ok: result.ok, jobId: record.id, result });
      return result.ok ? 0 : 1;
    }
    out(renderTaskResult(result, { jobId: record.id }));
    return result.ok ? 0 : 1;
  } catch (error) {
    patchJob(record.id, {
      status: 'failed',
      endedAt: new Date().toISOString(),
      error: error.message,
    });
    throw error;
  }
}

/** Detached worker: owns one background job from start to finish. */
async function commandExecJob(parsed) {
  const id = parsed.flags.job;
  if (!id) throw new UsageError('exec-job requires --job <id>');

  const record = readJob(String(id));
  if (!record) throw new UsageError(`Unknown job "${id}"`);

  patchJob(record.id, { status: 'running', pid: process.pid, startedAt: new Date().toISOString() });

  try {
    const result = withAgentWarning(record.spec, await runTask(record.spec));
    recordConversation(record.spec, result);
    patchJob(record.id, {
      status: result.ok ? 'completed' : 'failed',
      endedAt: new Date().toISOString(),
      conversationId: result.conversationId,
      result,
    });
    return result.ok ? 0 : 1;
  } catch (error) {
    patchJob(record.id, {
      status: 'failed',
      endedAt: new Date().toISOString(),
      error: `${error.code || 'ERROR'}: ${error.message}`,
    });
    return 1;
  }
}

function commandStatus(parsed) {
  const id = parsed.positional[0];

  if (id) {
    const record = reconcile(readJob(id));
    if (!record) {
      out(`No job named \`${id}\`.`);
      return 1;
    }
    if (parsed.flags.json) outJson(record);
    else out(renderJobDetail(record, { log: readJobLog(record.id) }));
    return 0;
  }

  const jobs = listJobs({ all: Boolean(parsed.flags.all) });
  if (parsed.flags.json) outJson({ jobs });
  else out(renderJobList(jobs));
  return 0;
}

function commandResult(parsed) {
  const id = parsed.positional[0];
  const record = id ? reconcile(readJob(id)) : latestJob({});

  if (!record) {
    out(id ? `No job named \`${id}\`.` : 'No Antigravity jobs recorded for this workspace yet.');
    return 1;
  }

  if (parsed.flags.json) {
    outJson(record);
    return record.result?.ok ? 0 : 1;
  }

  if (record.result) {
    out(renderTaskResult(record.result, { jobId: record.id }));
    return record.result.ok ? 0 : 1;
  }

  out(renderJobDetail(record, { log: readJobLog(record.id) }));
  return TERMINAL_STATUSES.has(record.status) ? 1 : 0;
}

function commandCancel(parsed) {
  if (parsed.flags.all) {
    const active = listJobs({}).filter((job) => !TERMINAL_STATUSES.has(job.status));
    if (active.length === 0) {
      out('No running Antigravity jobs to cancel.');
      return 0;
    }
    const results = active.map((job) => cancelJob(job.id));
    out(`Cancelled ${results.filter((r) => r.ok).length} of ${active.length} running job(s).`);
    return 0;
  }

  const id = parsed.positional[0] || latestJob({})?.id;
  if (!id) {
    out('No job to cancel.');
    return 1;
  }

  const outcome = cancelJob(id);
  if (!outcome.ok) {
    const reasons = {
      'not-found': `No job named \`${id}\`.`,
      'already-finished': `Job \`${id}\` already finished (${outcome.record?.status}).`,
      'no-pid': `Job \`${id}\` has no process to signal.`,
    };
    out(reasons[outcome.reason] || `Could not cancel \`${id}\`.`);
    return 1;
  }
  out(`Cancelled job \`${id}\`.`);
  return 0;
}

/**
 * Tell the calling command whether a follow-up should offer to resume.
 * Used by /antigravity:task to decide if it asks the user at all.
 */
function commandResumeCandidate() {
  const conversationId = lastConversationId();
  outJson({
    available: Boolean(conversationId),
    conversationId,
    lastJob: latestJob({})?.id || null,
  });
  return 0;
}

/** Permission modes the Antigravity CLI accepts for `toolPermission`. */
const TOOL_PERMISSIONS = new Set(['request-review', 'proceed-in-sandbox', 'strict']);

/** The mode under which headless runs can execute without confirmation. */
const HEADLESS_FRIENDLY_PERMISSION = 'proceed-in-sandbox';

function settingsReport() {
  // The CLI reads ~/.gemini/antigravity-cli/settings.json. ~/.gemini/settings.json
  // belongs to the Gemini CLI and IDE, and is not consulted here.
  const file = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json');
  if (!fs.existsSync(file)) {
    return {
      settingsFound: false,
      toolPermission: null,
      settingsNote:
        `${file} not found, so the default permission mode applies. Headless runs soft-deny ` +
        `tools that would normally ask for confirmation; set "toolPermission": "${HEADLESS_FRIENDLY_PERMISSION}" ` +
        'to let write-capable delegation actually write.',
    };
  }

  const parsed = (() => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return null;
    }
  })();
  if (!parsed) {
    return { settingsFound: false, toolPermission: null, settingsNote: `${file} exists but is not valid JSON.` };
  }

  const mode = typeof parsed.toolPermission === 'string' ? parsed.toolPermission : null;
  const sandbox = parsed.enableTerminalSandbox === true;

  if (!mode) {
    return {
      settingsFound: false,
      toolPermission: null,
      settingsNote: `${file} has no toolPermission; the default applies and headless writes may be soft-denied.`,
    };
  }
  if (!TOOL_PERMISSIONS.has(mode)) {
    return {
      settingsFound: false,
      toolPermission: mode,
      settingsNote:
        `${file} sets toolPermission="${mode}", which is not one of ` +
        `${[...TOOL_PERMISSIONS].join(', ')}.`,
    };
  }

  const friendly = mode === HEADLESS_FRIENDLY_PERMISSION;
  return {
    settingsFound: friendly,
    toolPermission: mode,
    settingsNote:
      `${file} sets toolPermission="${mode}"${sandbox ? ' with the terminal sandbox enabled' : ''}. ` +
      (friendly
        ? 'Headless runs can execute safe commands without confirmation.'
        : `Headless runs have no prompt to answer, so tools needing confirmation are soft-denied. ` +
          `Use "${HEADLESS_FRIENDLY_PERMISSION}" if delegated work should be able to write.`),
  };
}

async function probeAuth(capabilities) {
  try {
    await runTask(
      {
        prompt: 'Reply with the single word: ready',
        cwd: process.cwd(),
        timeout: '60s',
        resumeLast: false,
        storedConversationId: null,
      },
      { capabilities },
    );
    return { authenticated: true, authNote: 'cached credentials accepted a probe request.' };
  } catch (error) {
    if (error.code === 'AGY_UNAUTHENTICATED') {
      return { authenticated: false, authNote: 'no cached credentials.' };
    }
    return {
      authenticated: false,
      authNote: `probe failed (${error.code || 'ERROR'}): ${error.message}`,
    };
  }
}

async function commandSetup(parsed) {
  if (parsed.flags.refresh) clearCapabilityCache();
  const capabilities = detectCapabilities({ refresh: Boolean(parsed.flags.refresh) });

  const report = {
    binary: capabilities.binary,
    installed: capabilities.installed,
    version: capabilities.version || null,
    flags: capabilities.flags || {},
    missingCritical: CRITICAL_FLAGS.filter((flag) => capabilities.flags?.[flag] === false),
    agentRoots: { workspace: workspaceAgentsDir(), global: globalAgentsDir() },
    agents: [...listAgentDefinitions(process.cwd(), 'workspace'), ...listAgentDefinitions(process.cwd(), 'global')],
    resolvedAgents: capabilities.installed ? listRegisteredAgents({ cwd: process.cwd() }) : null,
    authenticated: false,
    authChecked: false,
    authNote: 'not checked (--no-probe).',
    ...settingsReport(),
  };

  if (report.installed && !parsed.flags['no-probe']) {
    Object.assign(report, await probeAuth(capabilities), { authChecked: true });
  }

  if (parsed.flags.json) outJson(report);
  else out(renderSetup(report));

  // A skipped probe leaves authentication unknown, so only a confirmed
  // failure is reported as one.
  const ready = report.installed && (report.authenticated || !report.authChecked);
  return ready ? 0 : 1;
}

const COMMANDS = {
  setup: commandSetup,
  task: commandTask,
  'exec-job': commandExecJob,
  status: commandStatus,
  result: commandResult,
  cancel: commandCancel,
  'task-resume-candidate': commandResumeCandidate,
};

async function main(argv) {
  const [name, ...rest] = argv;
  const handler = COMMANDS[name];

  if (!handler) {
    out(
      [
        `Unknown command "${name ?? ''}".`,
        '',
        `Available: ${Object.keys(COMMANDS).filter((key) => key !== 'exec-job').join(', ')}`,
      ].join('\n'),
    );
    return 2;
  }

  const parsed = parseArgs(rest);
  return (await handler(parsed)) ?? 0;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    if (error instanceof UsageError || error instanceof AgyError || error.code) {
      out(renderError(error));
      process.exitCode = 1;
      return;
    }
    out(renderError({ message: error?.stack || String(error) }));
    process.exitCode = 1;
  });
