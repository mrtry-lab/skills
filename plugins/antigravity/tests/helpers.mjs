import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const testDir = path.dirname(fileURLToPath(import.meta.url));
export const pluginRoot = path.resolve(testDir, '..');
export const companionPath = path.join(pluginRoot, 'scripts', 'agy-companion.mjs');
export const fakeAgyPath = path.join(testDir, 'fake-agy.mjs');

fs.chmodSync(fakeAgyPath, 0o755);

/** Isolated plugin home + workspace for one test. */
export function makeSandbox(label = 'agy') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${label}-`));
  const home = path.join(root, 'home');
  const workspace = path.join(root, 'workspace');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(workspace, { recursive: true });

  return {
    root,
    home,
    workspace,
    env: {
      ANTIGRAVITY_PLUGIN_HOME: home,
      ANTIGRAVITY_AGY_BIN: fakeAgyPath,
      ANTIGRAVITY_SKIP_CAPABILITY_CACHE: '1',
    },
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

/** Run the companion and capture stdout regardless of exit code. */
export async function runCompanion(args, { sandbox, env = {}, cwd } = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [companionPath, ...args], {
      cwd: cwd || sandbox.workspace,
      env: { ...process.env, ...sandbox.env, ...env },
      maxBuffer: 10 * 1024 * 1024,
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout || '', stderr: error.stderr || '' };
  }
}

export async function waitFor(predicate, { timeoutMs = 10_000, intervalMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error('waitFor timed out');
}
