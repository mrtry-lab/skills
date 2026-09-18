/**
 * Handing agent definitions to Antigravity.
 *
 * `agy --agent <name>` selects an agent the CLI can resolve. Antigravity finds
 * agents in the `agents/` directory of a customization root, accepting either
 * `agents/<name>.md` or `agents/<name>/AGENT.md`. Two roots matter here:
 *
 *   workspace  <repo>/.agents/agents/        project-scoped, committable
 *   global     ~/.gemini/config/agents/      applies to every project
 *
 * Verified against agy 1.1.11 and re-checked on 1.2.6. Workspace
 * customizations are only picked up in folders Antigravity trusts, so an
 * install is always verified with `agy agents` rather than assumed to have
 * worked.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listRegisteredAgents } from './capabilities.mjs';
import { resolveWorkspace } from './state.mjs';

export const AGENT_SCOPES = new Set(['workspace', 'global']);

export class AgentDefinitionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AgentDefinitionError';
    this.code = 'AGENT_DEFINITION';
  }
}

export function globalAgentsDir() {
  return path.join(os.homedir(), '.gemini', 'config', 'agents');
}

export function workspaceAgentsDir(cwd = process.cwd()) {
  return path.join(resolveWorkspace(cwd), '.agents', 'agents');
}

/**
 * Where a definition gets written. ANTIGRAVITY_AGENTS_DIR overrides both
 * scopes, as an escape hatch if a future release moves the directory.
 */
export function agentsDir(cwd = process.cwd(), scope = 'workspace') {
  const override = process.env.ANTIGRAVITY_AGENTS_DIR;
  if (override) return path.resolve(override);
  return scope === 'global' ? globalAgentsDir() : workspaceAgentsDir(cwd);
}

/** Read `name:` out of YAML frontmatter, if the file has any. */
export function readDefinitionName(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;
  const name = match[1].match(/^\s*name\s*:\s*(.+?)\s*$/m)?.[1];
  if (!name) return null;
  return name.replace(/^["']|["']$/g, '').trim() || null;
}

function slugify(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Copy a definition into the discovery directory and return the agent name to
 * pass to `agy --agent`.
 *
 * An identical file already in place is left alone so repeated runs do not
 * churn the working tree.
 */
export function installAgentDefinition({ file, cwd = process.cwd(), name = null, scope = 'workspace' }) {
  if (!AGENT_SCOPES.has(scope)) {
    throw new AgentDefinitionError(`--agent-scope must be workspace or global (got "${scope}")`);
  }

  const source = path.resolve(cwd, file);
  let content;
  try {
    content = fs.readFileSync(source, 'utf8');
  } catch (error) {
    throw new AgentDefinitionError(`Cannot read agent definition "${file}": ${error.message}`);
  }

  const derived = name || readDefinitionName(content) || path.basename(source).replace(/\.md$/i, '');
  const agentName = slugify(derived);
  if (!agentName) {
    throw new AgentDefinitionError(`Cannot derive an agent name from "${file}".`);
  }

  const dir = agentsDir(cwd, scope);
  const target = path.join(dir, `${agentName}.md`);

  if (path.resolve(target) === source) {
    return { name: agentName, path: target, scope, action: 'already-in-place' };
  }

  let action = 'installed';
  if (fs.existsSync(target)) {
    action = fs.readFileSync(target, 'utf8') === content ? 'unchanged' : 'overwritten';
  }
  if (action !== 'unchanged') {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }

  return { name: agentName, path: target, scope, action };
}

/**
 * Confirm Antigravity actually resolves the freshly installed agent.
 *
 * Workspace customizations are ignored in untrusted folders, and a silently
 * ignored definition would otherwise surface as a confusing run under the
 * default agent.
 */
export function verifyAgentRegistered(name, { cwd = process.cwd() } = {}) {
  const agents = listRegisteredAgents({ cwd });
  if (agents === null) return { verified: false, reason: 'unavailable', agents: null };
  if (agents.includes(name)) return { verified: true, agents };
  return { verified: false, reason: 'not-discovered', agents };
}

/** Definitions present in a scope's directory, whether or not agy loads them. */
export function listAgentDefinitions(cwd = process.cwd(), scope = 'workspace') {
  const dir = agentsDir(cwd, scope);
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  return entries
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      // Definitions are commonly symlinked in from another checkout, and
      // Dirent reports a symlink as neither file nor directory, so resolve the
      // target rather than trusting the entry type.
      let stats;
      try {
        stats = fs.statSync(full);
      } catch {
        return [];
      }

      if (stats.isFile() && entry.name.endsWith('.md')) {
        return [{ name: entry.name.replace(/\.md$/, ''), path: full, scope }];
      }
      // Antigravity also accepts the directory form, agents/<name>/AGENT.md.
      if (stats.isDirectory() && fs.existsSync(path.join(full, 'AGENT.md'))) {
        return [{ name: entry.name, path: path.join(full, 'AGENT.md'), scope }];
      }
      return [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const internals = { slugify };
