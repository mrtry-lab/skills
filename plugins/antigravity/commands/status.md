---
description: Show active and recent Antigravity jobs for this workspace
argument-hint: '[job-id] [--all]'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" status $ARGUMENTS`

If the user did not pass a job ID:
- Render the command output as a single compact Markdown table.
- Preserve the job ID, status, elapsed time, and task summary. Add no prose around it.

If the user did pass a job ID:
- Present the full command output as-is. Do not summarize or condense it.
