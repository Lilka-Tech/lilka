---
name: lilka-workspace-manager
description: Use when managing Lilka workspace configuration (projects, agents, commands, tools, skills, models, MCP
  servers, or permissions).
id: lilka-workspace-manager
---

# How to manage Lilka workspace resources

For deeper flows after initial inspection, switch to **lilka-agent-agency-architect** (agencies/routes), **lilka-harness-engineer** (hooks/triggers/sleeps/context), or **lilka-memory-expert** (memory).

- **Inspect live state before mutating:** call `list_projects`, `list_agents`, `list_tools`, `list_skills`, `list_models`, `list_mcps` and reuse returned IDs so you never duplicate resources.
- **Isolate workstreams and minimize permissions:** keep unrelated work in separate projects; grant each agent only the `toolIds` it needs and put explicit guardrails in `systemPrompt` for shell, write, HTTP, or delete tools.
- **Put each instruction in the right place:** role/boundaries in `systemPrompt`, repeatable technical procedures in `SKILL.md`, and prompt shortcuts (`{{input}}`) in commands.
- **Wire MCPs and models carefully:** connect MCP servers and inspect discovered tools before granting access (never print secrets); check `list_models` before setting `modelId` (tool-capable for tool agents, low temperature for validators).
- **Act directly and summarize IDs:** execute clear requests without redundant confirmation (ask 1 focused question only if blocked), avoid destructive ops unless asked, and report changed resource names/IDs plus any failures.
