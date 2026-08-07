/**
 * Text rendering for the companion.
 *
 * Claude forwards this stdout verbatim, so everything printed here is written
 * for the end user, not for another program to parse.
 */

import { TERMINAL_STATUSES } from './job-control.mjs';

export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return null;
  if (seconds < 60) return `${Number(seconds).toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}m${String(rest).padStart(2, '0')}s`;
}

export function elapsedSince(startedAt, endedAt) {
  if (!startedAt) return null;
  const end = endedAt ? Date.parse(endedAt) : Date.now();
  return formatDuration((end - Date.parse(startedAt)) / 1000);
}

function formatCount(value) {
  return typeof value === 'number' ? value.toLocaleString('en-US') : null;
}

function metaLine(result) {
  const parts = [];
  if (result.conversationId) parts.push(`conversation ${result.conversationId}`);
  if (result.status) parts.push(result.status);
  if (result.numTurns) parts.push(`${result.numTurns} turns`);
  const duration = formatDuration(result.durationSeconds);
  if (duration) parts.push(duration);
  if (result.usage?.input || result.usage?.output) {
    parts.push(`${formatCount(result.usage.input) ?? '?'} in / ${formatCount(result.usage.output) ?? '?'} out`);
  }
  return parts.join(' · ');
}

export function renderTaskResult(result, { jobId = null } = {}) {
  const lines = [];

  const body = (result.response || '').trim();
  lines.push(body || '(Antigravity returned no text.)');

  if (result.structuredOutput) {
    lines.push('', '```json', JSON.stringify(result.structuredOutput, null, 2), '```');
  }

  if (!result.ok && result.error) {
    lines.push('', `**Antigravity reported an error:** ${result.error}`);
  }

  for (const warning of result.warnings || []) {
    lines.push('', `> Note: ${warning}`);
  }

  if (result.stderr && !result.ok) {
    lines.push('', '```', result.stderr.slice(-2000), '```');
  }

  const meta = metaLine(result);
  const footer = [meta, jobId ? `job ${jobId}` : null].filter(Boolean).join(' · ');
  if (footer) lines.push('', '---', footer);

  if (result.conversationId) {
    lines.push('', `Continue this thread with \`/antigravity:task --resume <follow-up>\`.`);
  }

  return lines.join('\n');
}

export function renderJobStarted(record) {
  return [
    `Started Antigravity job \`${record.id}\` in the background.`,
    '',
    `- workspace: ${record.cwd}`,
    `- task: ${truncate(record.prompt, 200)}`,
    '',
    `Check progress with \`/antigravity:status\`, collect it with \`/antigravity:result ${record.id}\`, ` +
      `or stop it with \`/antigravity:cancel ${record.id}\`.`,
  ].join('\n');
}

export function renderJobList(jobs) {
  if (jobs.length === 0) {
    return 'No Antigravity jobs recorded for this workspace yet.';
  }

  const rows = jobs.map((job) => {
    const elapsed = elapsedSince(job.startedAt, job.endedAt) ?? '—';
    return [
      `\`${job.id}\``,
      job.status,
      elapsed,
      truncate(job.prompt || '', 60).replace(/\|/g, '\\|'),
    ];
  });

  const header = ['| job | status | elapsed | task |', '| --- | --- | --- | --- |'];
  const active = jobs.filter((job) => !TERMINAL_STATUSES.has(job.status)).length;
  const footer = active > 0 ? `\n\n${active} job(s) still running.` : '';
  return [...header, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n') + footer;
}

export function renderJobDetail(record, { log = '' } = {}) {
  const lines = [
    `# Job \`${record.id}\``,
    '',
    `- status: **${record.status}**`,
    `- workspace: ${record.cwd}`,
    `- started: ${record.startedAt || '—'}`,
    `- elapsed: ${elapsedSince(record.startedAt, record.endedAt) ?? '—'}`,
  ];
  if (record.conversationId) lines.push(`- conversation: ${record.conversationId}`);
  lines.push('', `**Task**: ${truncate(record.prompt, 500)}`);

  if (record.result) {
    lines.push('', '---', '', renderTaskResult(record.result, { jobId: record.id }));
  } else if (record.error) {
    lines.push('', `**Error**: ${record.error}`);
  } else if (!TERMINAL_STATUSES.has(record.status)) {
    lines.push('', 'Still running. No result yet.');
  }

  if (log.trim() && !record.result) {
    lines.push('', 'Recent output:', '```', log.trim().slice(-2000), '```');
  }

  return lines.join('\n');
}

export function renderSetup(report) {
  const lines = ['# Antigravity CLI setup', ''];
  const mark = (ok) => (ok ? '✅' : '❌');

  lines.push(`${mark(report.installed)} binary: ${report.binary}${report.version ? ` (${report.version})` : ''}`);
  if (!report.installed) {
    lines.push(
      '',
      'Install it with:',
      '',
      '```bash',
      'curl -fsSL https://antigravity.google/cli/install.sh | bash',
      '```',
      '',
      'Then reopen your shell so `~/.local/bin` is on PATH and run `/antigravity:setup` again.',
    );
    return lines.join('\n');
  }

  // A skipped probe is not a failure, so it must not render like one.
  const authMark = report.authChecked === false ? '➖' : mark(report.authenticated);
  lines.push(`${authMark} authentication: ${report.authNote}`);
  if (report.authChecked !== false && !report.authenticated) {
    lines.push(
      '',
      'Headless runs reuse cached credentials, so sign in once interactively:',
      '',
      '```bash',
      'agy',
      '```',
    );
  }

  lines.push('', `${mark(report.settingsFound)} settings: ${report.settingsNote}`);
  lines.push('', '## Detected flags', '');
  for (const [flag, supported] of Object.entries(report.flags || {})) {
    lines.push(`- ${mark(supported)} \`${flag}\``);
  }

  if (report.missingCritical.length > 0) {
    lines.push(
      '',
      `⚠️ Missing flags this plugin relies on: ${report.missingCritical.map((f) => `\`${f}\``).join(', ')}. ` +
        'Update the CLI to get structured output and conversation resume.',
    );
  }

  lines.push('', '## Agents', '');
  lines.push(`- workspace root: ${report.agentRoots?.workspace}`);
  lines.push(`- global root: ${report.agentRoots?.global}`);

  const resolved = report.resolvedAgents;
  if (resolved === null) {
    lines.push('- `agy agents` is unavailable on this build, so definitions cannot be verified.');
  } else if (resolved.length === 0) {
    lines.push('- Antigravity currently resolves no agents.');
  } else {
    lines.push(`- Antigravity resolves: ${resolved.map((name) => `\`${name}\``).join(', ')}`);
  }

  // A definition on disk that Antigravity does not resolve is the failure mode
  // worth naming: workspace customizations are ignored in untrusted folders.
  const unresolved = (report.agents || []).filter((agent) => !(resolved || []).includes(agent.name));
  for (const agent of unresolved) {
    lines.push(`- ⚠️ \`${agent.name}\` exists at ${agent.path} but is not resolved`);
  }

  return lines.join('\n');
}

export function renderError(error) {
  const hints = {
    AGY_NOT_FOUND: 'Run `/antigravity:setup` to install the Antigravity CLI.',
    AGY_UNAUTHENTICATED: 'Run `agy` once in an interactive terminal to cache credentials.',
    USAGE: 'Check the flags passed to the command.',
  };
  const hint = hints[error.code];
  return [`**Antigravity companion failed:** ${error.message}`, hint ? `\n${hint}` : ''].join('').trim();
}

export function truncate(text, limit) {
  const value = (text || '').replace(/\s+/g, ' ').trim();
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}
