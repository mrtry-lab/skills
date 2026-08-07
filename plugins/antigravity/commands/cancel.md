---
description: Stop a running Antigravity job
argument-hint: '[job-id] [--all]'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" cancel $ARGUMENTS`

With no job ID, the most recent job for this workspace is cancelled. `--all` stops every running job in this workspace.

Output rules:
- Report the command output as-is.
- Cancelling signals the worker's process group, so any edits Antigravity had already written to disk stay written. Say so if the user asks what happened to partial work.
