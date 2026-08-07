import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  AgentDefinitionError,
  agentsDir,
  installAgentDefinition,
  listAgentDefinitions,
  readDefinitionName,
} from '../scripts/lib/agent-defs.mjs';
import { makeSandbox } from './helpers.mjs';

function withAgentsDir(sandbox, fn) {
  const previous = process.env.ANTIGRAVITY_AGENTS_DIR;
  process.env.ANTIGRAVITY_AGENTS_DIR = path.join(sandbox.workspace, '.agents', 'skills');
  try {
    return fn();
  } finally {
    if (previous === undefined) delete process.env.ANTIGRAVITY_AGENTS_DIR;
    else process.env.ANTIGRAVITY_AGENTS_DIR = previous;
  }
}

test('readDefinitionName pulls name out of frontmatter', () => {
  assert.equal(readDefinitionName('---\nname: reviewer\ndescription: x\n---\nbody'), 'reviewer');
  assert.equal(readDefinitionName('---\nname: "quoted name"\n---\n'), 'quoted name');
  assert.equal(readDefinitionName('no frontmatter here'), null);
});

test('installAgentDefinition copies the file and derives the name', () => {
  const sandbox = makeSandbox('agy-defs');
  try {
    withAgentsDir(sandbox, () => {
      const source = path.join(sandbox.workspace, 'reviewer.md');
      fs.writeFileSync(source, '---\nname: Strict Reviewer\n---\nReview carefully.\n');

      const installed = installAgentDefinition({ file: source, cwd: sandbox.workspace });
      assert.equal(installed.name, 'strict-reviewer');
      assert.equal(installed.action, 'installed');
      assert.equal(fs.readFileSync(installed.path, 'utf8'), fs.readFileSync(source, 'utf8'));
      assert.equal(path.dirname(installed.path), agentsDir(sandbox.workspace));
    });
  } finally {
    sandbox.cleanup();
  }
});

test('installing the same definition twice leaves the file untouched', () => {
  const sandbox = makeSandbox('agy-defs-idem');
  try {
    withAgentsDir(sandbox, () => {
      const source = path.join(sandbox.workspace, 'agent.md');
      fs.writeFileSync(source, '---\nname: helper\n---\nbody\n');

      installAgentDefinition({ file: source, cwd: sandbox.workspace });
      const second = installAgentDefinition({ file: source, cwd: sandbox.workspace });
      assert.equal(second.action, 'unchanged');
    });
  } finally {
    sandbox.cleanup();
  }
});

test('a changed definition is overwritten and reported as such', () => {
  const sandbox = makeSandbox('agy-defs-update');
  try {
    withAgentsDir(sandbox, () => {
      const source = path.join(sandbox.workspace, 'agent.md');
      fs.writeFileSync(source, '---\nname: helper\n---\nv1\n');
      installAgentDefinition({ file: source, cwd: sandbox.workspace });

      fs.writeFileSync(source, '---\nname: helper\n---\nv2\n');
      const updated = installAgentDefinition({ file: source, cwd: sandbox.workspace });
      assert.equal(updated.action, 'overwritten');
      assert.match(fs.readFileSync(updated.path, 'utf8'), /v2/);
    });
  } finally {
    sandbox.cleanup();
  }
});

test('an explicit name overrides the frontmatter', () => {
  const sandbox = makeSandbox('agy-defs-name');
  try {
    withAgentsDir(sandbox, () => {
      const source = path.join(sandbox.workspace, 'agent.md');
      fs.writeFileSync(source, '---\nname: helper\n---\nbody\n');
      const installed = installAgentDefinition({ file: source, cwd: sandbox.workspace, name: 'Custom Name' });
      assert.equal(installed.name, 'custom-name');
    });
  } finally {
    sandbox.cleanup();
  }
});

test('a missing definition file is an actionable error', () => {
  const sandbox = makeSandbox('agy-defs-missing');
  try {
    assert.throws(
      () => installAgentDefinition({ file: path.join(sandbox.workspace, 'nope.md'), cwd: sandbox.workspace }),
      AgentDefinitionError,
    );
  } finally {
    sandbox.cleanup();
  }
});

test('listAgentDefinitions follows symlinked definitions', () => {
  const sandbox = makeSandbox('agy-defs-symlink');
  try {
    withAgentsDir(sandbox, () => {
      const dir = agentsDir(sandbox.workspace);
      fs.mkdirSync(dir, { recursive: true });

      // Definitions are often symlinked in from another checkout.
      const real = path.join(sandbox.workspace, 'elsewhere.md');
      fs.writeFileSync(real, '---\nname: linked\n---\nbody\n');
      fs.symlinkSync(real, path.join(dir, 'linked.md'));

      // The directory form must survive a symlink too.
      const realDir = path.join(sandbox.workspace, 'bundle');
      fs.mkdirSync(realDir, { recursive: true });
      fs.writeFileSync(path.join(realDir, 'AGENT.md'), '---\nname: bundled\n---\nbody\n');
      fs.symlinkSync(realDir, path.join(dir, 'bundled'));

      assert.deepEqual(
        listAgentDefinitions(sandbox.workspace).map((agent) => agent.name),
        ['bundled', 'linked'],
      );
    });
  } finally {
    sandbox.cleanup();
  }
});

test('a broken symlink is skipped rather than throwing', () => {
  const sandbox = makeSandbox('agy-defs-broken-link');
  try {
    withAgentsDir(sandbox, () => {
      const dir = agentsDir(sandbox.workspace);
      fs.mkdirSync(dir, { recursive: true });
      fs.symlinkSync(path.join(sandbox.workspace, 'gone.md'), path.join(dir, 'gone.md'));

      assert.deepEqual(listAgentDefinitions(sandbox.workspace), []);
    });
  } finally {
    sandbox.cleanup();
  }
});

test('listAgentDefinitions reports what Antigravity can discover', () => {
  const sandbox = makeSandbox('agy-defs-list');
  try {
    withAgentsDir(sandbox, () => {
      assert.deepEqual(listAgentDefinitions(sandbox.workspace), []);

      const dir = agentsDir(sandbox.workspace);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'b.md'), 'b');
      fs.writeFileSync(path.join(dir, 'a.md'), 'a');
      fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');

      assert.deepEqual(
        listAgentDefinitions(sandbox.workspace).map((agent) => agent.name),
        ['a', 'b'],
      );
    });
  } finally {
    sandbox.cleanup();
  }
});
