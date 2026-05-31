# Tools module

## Execution modes

Each agent configures three independent capability modes:

| Field | Governs |
|-------|---------|
| `toolUseMode` | Operational tools, including subagents |
| `skillUseMode` | Skills attached to the agent |
| `mcpUseMode` | MCP servers permitted for the agent |

Modes: `direct` or `discovery` (`AgentCapabilityMode.DIRECT` / `DISCOVERY`).

### Direct

Exposes native tool definitions to the LLM with full schemas.

- **Tools:** each permitted tool is a native function call.
- **Skills:** metadata (name, description, file list) is injected into the system prompt; `read_skill` and `execute_skill_script` are exposed as native tools scoped to attached skills. `search_skills` is not exposed in direct mode.
- **MCP:** each MCP tool from permitted servers is expanded into the tool set.

### Discovery

Exposes runtime proxy tools instead of the full catalog.

- **Tools:** `search_tools` + `execute_tool`
- **Skills:** `search_skills` + `read_skill` + `execute_skill_script` via the same proxy pool
- **MCP:** `find_mcp` + `execute_mcp`

Prompt instructions for each discovery family are injected into the system prompt when that family uses discovery mode.

## Permissions

| Capability | Source |
|------------|--------|
| Tools | `toolCallPermissions` (`kind: tool`) |
| MCPs | `toolCallPermissions` (`kind: mcp`) |
| Skills | `agent.skills` relation |

Skill access tools are not toggled in the tools catalog UI. They are derived from attached skills and the skill mode.

Subagents (`spawn_subagent`, `spawn_subagent_team`) are normal tools. They follow `toolUseMode` like any other tool.

## Code layout

```
outbound/tools/
├── operational/   # user-facing tools (system, lilka workspace)
└── runtime/       # discovery proxies + prompt catalog entries
```

Runtime entries:

- are not selectable in the agent tools UI
- use `persist: false` for discovery proxies
- may use `dbSource: instruction` for editable prompt catalog text

## Adding a new operational tool

1. Implement `ToolDefinition` with `execute`.
2. Register via the appropriate provider or orchestrator.
3. Assign a group (`system`, `workspace`, `skills`, etc.).
4. Ensure the tool appears in DB sync via `ToolMetadataSyncSeed`.

Do not add `execute` to runtime catalog entries. Use `executeIn: 'discovery'` for proxies or `dbSource: 'instruction'` for prompt catalog text.
