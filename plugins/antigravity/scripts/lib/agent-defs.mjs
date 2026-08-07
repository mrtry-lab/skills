/**
 * Handing agent definitions to Antigravity.
 *
 * `agy --agent <name>` selects an agent the CLI already knows about. To run an
 * agent that only exists as a markdown file, the definition has to be placed
 * where Antigravity discovers it first. Antigravity reads agent definitions
 * from `.agents/skills/` in the project root; ANTIGRAVITY_AGENTS_DIR overrides
 * that if a future release moves the directory.
 */

import fs from 'node:fs';
import path from 'node:path';
import { resolveWorkspace } from './state.mjs';

const DEFAULT_AGENTS_SUBDIR = path.join('.agents', 'skills');

export class AgentDefinitionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AgentDefinitionError';
    this.code = 'AGENT_DEFINITION';
  }
}

export function agentsDir(cwd = process.cwd()) {
  const override = process.env.ANTIGRAVITY_AGENTS_DIR;
  if (override) return path.resolve(override);
  return path.join(resolveWorkspace(cwd), DEFAULT_AGENTS_SUBDIR);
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
 * Copy a definition file into the discovery directory and return the agent
 * name to pass to `agy --agent`.
 *
 * An identical file already in place is left alone so repeated runs do not
 * churn the working tree.
 */
export function installAgentDefinition({ file, cwd = process.cwd(), name = null }) {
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

  const dir = agentsDir(cwd);
  const target = path.join(dir, `${agentName}.md`);

  if (path.resolve(target) === source) {
    return { name: agentName, path: target, action: 'already-in-place' };
  }

  let action = 'installed';
  if (fs.existsSync(target)) {
    action = fs.readFileSync(target, 'utf8') === content ? 'unchanged' : 'overwritten';
  }
  if (action !== 'unchanged') {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }

  return { name: agentName, path: target, action };
}

/** Agent definitions Antigravity can currently discover for this workspace. */
export function listAgentDefinitions(cwd = process.cwd()) {
  const dir = agentsDir(cwd);
  try {
    return fs
      .readdirSync(dir)
      .filter((entry) => entry.endsWith('.md'))
      .map((entry) => ({ name: entry.replace(/\.md$/, ''), path: path.join(dir, entry) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export const internals = { DEFAULT_AGENTS_SUBDIR, slugify };
