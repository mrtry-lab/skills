---
description: Delegate a task to the Antigravity CLI, optionally under a named or file-defined agent
argument-hint: "[--background|--wait] [--resume|--fresh] [--agent <name>] [--agent-file <path>] [--model <slug>] [--effort <low|medium|high>] [--read-only] [what Antigravity should do]"
allowed-tools: Bash(node:*), AskUserQuestion, Agent
---

Invoke the `antigravity:agy-task` subagent via the `Agent` tool (`subagent_type: "antigravity:agy-task"`), forwarding the raw user request as the prompt.
`antigravity:agy-task` is a subagent, not a skill — do not call `Skill(antigravity:agy-task)` or `Skill(antigravity:task)` (that re-enters this command and hangs the session). This command runs inline so the `Agent` tool stays in scope.
The final user-visible response must be the companion's output verbatim.

Raw user request:
$ARGUMENTS

Execution mode:

- If the request includes `--background`, run the `antigravity:agy-task` subagent in the background.
- If the request includes `--wait`, run it in the foreground.
- If neither flag is present, default to foreground.
- `--background` and `--wait` control Claude-side execution. Forward them to the companion so it can pick foreground or detached execution, but never treat them as part of the natural-language task text.
- Foreground runs are capped at 5 minutes so they finish inside the Bash timeout. If the user describes something long-running or open-ended, prefer `--background`.

Resume handling:

- If the request includes `--resume` or `--fresh`, do not ask. The user already chose.
- Otherwise, before starting Antigravity, check for a resumable conversation:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" task-resume-candidate
```

- If that helper reports `available: true`, use `AskUserQuestion` exactly once with these two choices:
  - `Continue current Antigravity conversation`
  - `Start a new Antigravity conversation`
- If the user is clearly giving a follow-up instruction such as "continue", "keep going", "resume", or "dig deeper", put `Continue current Antigravity conversation (Recommended)` first. Otherwise put `Start a new Antigravity conversation (Recommended)` first.
- Add `--resume` or `--fresh` to the forwarded request according to the answer.
- If the helper reports `available: false`, do not ask. Route normally.

Agent definitions:

- `--agent <name>` selects an agent Antigravity already knows.
- `--agent-file <path>` points at a markdown definition. The companion installs it into a customization root's `agents/` directory, then runs under that name. Pass both flags through untouched.
- `--agent-scope workspace|global` chooses that root. Workspace is the default; global is `~/.gemini/config/agents/`. If the companion reports that Antigravity does not resolve the agent, relay the note as-is — do not silently rerun with a different scope.
- If the user describes an agent by file path without the flag (for example "run this with ./agents/reviewer.md"), convert it to `--agent-file ./agents/reviewer.md` and drop the path from the task text.

Operating rules:

- The subagent is a thin forwarder. It makes one `Bash` call to `node "${CLAUDE_PLUGIN_ROOT}/scripts/agy-companion.mjs" task ...` and returns that stdout as-is.
- Do not paraphrase, summarize, rewrite, or add commentary around it.
- Do not ask the subagent to inspect files, poll `/antigravity:status`, fetch `/antigravity:result`, call `/antigravity:cancel`, or do follow-up work of its own.
- Leave `--model` and `--effort` unset unless the user explicitly asks for them.
- If the companion reports that Antigravity is missing or unauthenticated, stop and tell the user to run `/antigravity:setup`.
- If the user did not supply a request, ask what Antigravity should do.
