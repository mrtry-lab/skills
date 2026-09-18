---
name: agy-cli-runtime
description: Internal helper contract for calling the Antigravity companion runtime from Claude Code
user-invocable: false
---

# Antigravity Runtime

Use this skill only inside the `antigravity:agy-task` subagent.

Primary helper:

- `node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" task "<raw arguments>"`

## Execution rules

- The task subagent is a forwarder, not an orchestrator. Its only job is to invoke `task` once and return that stdout unchanged.
- Prefer the helper over hand-rolled `agy` command strings, `git`, or any other Bash activity.
- Do not call `setup`, `status`, `result`, `cancel`, or `exec-job` from `antigravity:agy-task`.
- Use `task` for every delegation, including diagnosis, planning, research, and explicit fix requests.
- Leave `--model` and `--effort` unset unless the user explicitly requested a value.

## Flag mapping

| Forwarded token | What `task` does with it |
| --- | --- |
| `--background` | Detaches a worker and returns a job ID immediately |
| `--wait` | Runs in the foreground and returns the answer |
| `--resume` | Continues the conversation stored for this workspace |
| `--fresh` | Starts a new conversation even if one is stored |
| `--agent <name>` | Passes `--agent` through to `agy` |
| `--agent-file <path>` | Installs the definition into a customization root's `agents/` directory, then runs under its derived name |
| `--agent-scope <workspace\|global>` | Which root. Default `workspace` (`<repo>/.agents/agents/`); `global` is `~/.gemini/config/agents/` |
| `--prompt-file <path>` | Reads the task text from a file, for prompts too long for one command line |
| `--model <slug>` | Passes `--model` through |
| `--effort <low\|medium\|high>` | Passes `--effort` through |
| `--json-schema <schema>` | Forces structured output |
| `--write` | Requests a write-capable run |
| `--read-only` | Suppresses write permission for review-only work |
| `--sandbox` | Enables Antigravity's terminal sandbox |
| `--yolo` | Adds `--dangerously-skip-permissions`. Only when the user explicitly asks |
| `--timeout <duration>` | Overrides the run timeout (default 5m foreground, 30m background) |

Those two defaults belong to the companion, not to `agy`. Since 1.2.6 a headless run without `--print-timeout` has no limit, so the companion always supplies one rather than relying on the CLI to stop.

The companion probes `agy --help` and drops flags the installed build does not support, reporting each drop as a note in its output. A flag that does nothing is therefore visible to the user rather than silently ignored.

After installing an `--agent-file` definition, the companion runs `agy agents` to confirm Antigravity resolves it. Workspace customizations are ignored in folders Antigravity does not trust, so an unverified agent produces a note telling the user to trust the folder or rerun with `--agent-scope global`. Do not retry the run yourself when that note appears — pass it through and let the user decide.

## Command selection

- Use exactly one `task` invocation per handoff.
- Foreground runs are capped at five minutes so they finish inside the Bash timeout. Choose `--background` for anything longer.
- A run that fails on an agent or model API error comes back with the CLI's structured reason (canonical status, HTTP code, whether it is retryable) instead of bare stderr. Pass it through; do not retry on the user's behalf.
- `--background` returns a job ID. Do not poll it — the user collects it with `/antigravity:result`.

## Safety rules

- Default to a write-capable run unless the user asked for read-only behaviour.
- Never add `--yolo` on your own. It disables every permission check.
- Preserve the user's task text as-is apart from stripping routing flags.
- Return the stdout of the `task` command exactly as-is.
- If the Bash call fails or Antigravity cannot be invoked, return nothing.
