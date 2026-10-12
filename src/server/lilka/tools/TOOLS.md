# Tools module

## Execution modes

Authorized tools, skills and MCPs reach the LLM **only through discovery proxies** (`AgentCapabilityMode.DISCOVERY`, stored as `progressive`). Legacy `direct` values are normalized on write and migrated at boot.

| Proxy family | Runtime tools |
|--------------|---------------|
| Tools (incl. subagents, custom project tools) | `search_tools` + `execute_tool` |
| Skills | `search_skills` + `read_skill` + `execute_skill_script` |
| MCPs | `find_mcp` + `execute_mcp` |

Prompt instructions for each family are injected when the agent has permissions in that family. Synthetic advisor tools (`ask_advisor_*`) and agency runtime tools remain declaration-only exceptions outside this catalog.

## Permissions

| Capability | Source |
|------------|--------|
| Tools | `toolCallPermissions` (`kind: tool`) |
| MCPs | `toolCallPermissions` (`kind: mcp`) |
| Skills | `agent.skills` relation |

Skill access tools are not toggled in the tools catalog UI. They are derived from attached skills and exposed via the skill proxy family.

Subagents (`spawn_subagent`, `spawn_subagent_team`) are normal permitted tools executed through `execute_tool`.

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
