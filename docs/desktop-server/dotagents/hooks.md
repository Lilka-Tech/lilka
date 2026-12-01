# DotAgents hooks (`.agents/hooks`)

Hooks are portable project configuration. Each file under `<project>/.agents/hooks/`
(or the dedicated harness root) is a YAML definition with one or more steps. The
file is committed with the project, reviewed in pull requests and can be
published to the marketplace as a `hook` package.

SQLite stores a runtime index of the same definitions. Lilka exports on every
hook create/update and imports every `.agents/hooks/*.yaml` on startup, so
cloning the project is enough to reproduce the behavior.

## Format

```yaml
schema: 1
name: review-before-edit
description: Reviews the diff before the agent writes.
event: tool_calling_before
scope: project
resolution: compose
enabled: true
order: 0
condition:
  op: eq
  path: tool.name
  value: edit_file
steps:
  - name: reviewer
    action:
      kind: agent
      agent: agent:lilkagent
      input: Review the proposed change for {{tool.name}}.
      timeout_ms: 60000
    on_failure:
      kind: stop
  - name: policy
    parallel: true
    action:
      kind: agent
      agent: agent:policy-checker
      input: Check repository policy.
  - name: audit
    action:
      kind: command
      argv: [bun, run, audit]
      cwd: project
    enabled: false
```

### Steps

- Steps run in declaration order.
- A step with `parallel: true` joins the previous step and the group completes
  before the next sequential step starts.
- `enabled: false` keeps the step in the file but skips execution.
- `condition` uses the same metadata conditions as the hooks editor.
- `on_failure` accepts `continue`, `stop`, `retry` (`max_attempts`, `delay_ms`)
  or `fallback` (`step`).

### Actions

| kind | Fields | Purpose |
| --- | --- | --- |
| `agent` | `agent`, `input`, `engine_source`, `memory_scope`, `timeout_ms` | Calls an agent/model with a prompt. |
| `agency` | `agency`, `input`, `await_result`, `memory_scope`, `timeout_ms` | Runs an agency. |
| `command` | `argv`, `cwd`, `timeout_ms`, `output_limit` | Runs a local command. |
| `script` | `script`, `args`, `timeout_ms`, `output_limit` | Runs a registered Skill script. |
| `tool` | `tool`, `input` | Calls a native tool. |
| `mcp` | `server`, `tool`, `input` | Calls an MCP tool. |
| `retrieval` | `source`, `query`, `limit` | Retrieves context. |
| `transform` | `transform`, `config` | Applies a deterministic transform. |

References use `<kind>:<name-or-uuid>`. Names are resolved inside the project on
import; UUIDs remain valid for snapshots.

## Marketplace

A hook package is a `package.json` with `type: "hook"` and one YAML source, or a
`hooks` array for a bundle:

```json
{
  "schemaVersion": 1,
  "type": "hook",
  "name": "review-before-edit",
  "version": "1.0.0",
  "yaml": "schema: 1\nname: review-before-edit\n..."
}
```

A bundle uses `{ "hooks": [{ "name": "review", "yaml": "..." }, ...] }` instead of
the single `yaml` field. Every entry is validated before publication and
installed into the same `.agents/hooks` directory.

Installation writes the YAML under the target project `.agents/hooks/` and
imports it immediately. Publication validates the YAML before creating the
catalog entry.
