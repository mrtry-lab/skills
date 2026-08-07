---
description: Check whether the local Antigravity CLI is installed, authenticated, and exposes the flags this plugin needs
argument-hint: '[--refresh] [--no-probe]'
allowed-tools: Bash(node:*), Bash(curl:*), AskUserQuestion
---

Run:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" setup --json $ARGUMENTS
```

The report tells you three things: whether the `agy` binary exists, whether cached credentials work, and which headless flags the installed build advertises.

If `installed` is false:
- Use `AskUserQuestion` exactly once to ask whether Claude should install the Antigravity CLI now.
- Use these two options, install first:
  - `Install Antigravity CLI (Recommended)`
  - `Skip for now`
- If the user chooses install, run:

```bash
curl -fsSL https://antigravity.google/cli/install.sh | bash
```

- Then rerun the setup command with `--refresh`. Tell the user to reopen their shell if the binary is still not on PATH (the installer writes to `~/.local/bin`).

If `installed` is true but `authenticated` is false:
- Do not try to authenticate from here. Headless runs reuse cached credentials, and the OAuth flow needs an interactive terminal.
- Tell the user to run `agy` once in their own terminal, then rerun `/antigravity:setup`.

If `missingCritical` is non-empty:
- Report which flags are missing and that updating the CLI restores structured output and conversation resume.

If `settingsFound` is false:
- Point out that headless runs soft-deny tools that would normally ask for confirmation, and that write-capable delegation needs `"toolPermission": "proceed-in-sandbox"` in `~/.gemini/antigravity-cli/settings.json`.

Output rules:
- Present the setup findings to the user as a short readable summary. Do not dump the raw JSON.
- Always state the binary path and version, the authentication verdict, and any missing critical flags.
