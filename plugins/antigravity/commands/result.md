---
description: Collect the output of an Antigravity job, defaulting to the most recent one
argument-hint: '[job-id]'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" result $ARGUMENTS`

Output rules:
- Present the command output verbatim. It is Antigravity's answer, not a report about it.
- Do not paraphrase, summarize, re-order, or add commentary before or after it.
- If the job is still running, say so and suggest rerunning `/antigravity:result` later. Do not poll in a loop.
