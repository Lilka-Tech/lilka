# MCP Action Surface expansion

## Purpose

Some MCP servers expose **list** or **search** tools whose JSON payload contains many homogeneous rows (repos, files, dashboards). Generic MCP Action Surface discovery materializes **one action per remote tool schema**, not per row.

**Expansion** adds providers `mcp-exp:{mcpId}:{expansionId}` that:

1. **Auto-fetch** the configured list tool via `execute_mcp` during discovery (no manual “list” choice in the happy path).
2. Parse the response (default `$.items`, with fallbacks such as `$.files`, `$.results`) into an array.
3. **Paginate internally** when the list schema exposes a cursor and the response includes a next token (up to 20 pages, bounded by the context-window item cap).
4. Materialize one **choice per item**, interpolating `{item}` / `{item.field}` into labels and `fixedArgs`, then execute through the normal Action Surface path.

Workspace file navigation remains the **filesystem** native provider; use MCP expansion for remote catalogs.

## Configuration (automatic)

Expansions are **inferred at runtime** from the connected MCP tool catalog (`permission.mcp.tools`). No JSON is required in Console.

Heuristics:

| Signal | Effect |
|--------|--------|
| Tool name `list_*`, `search_*`, `find_*`, … | Candidate list tool |
| Companion `read_*`, `get_*`, `open_*`, … | Action tool + `{item.path\|id\|name}` in `fixedArgs` |
| List schema property `cursor`, `pageToken`, … | Internal pagination (`cursorArg` + `$.nextCursor`) |

Legacy column `McpEntity.actionSurfaceExpansion` may still exist in the database but is **not** used for binding; connect the server so tools are cataloged and grant the agent MCP permission.

### Shape (for debugging / tests)

Validated by `McpActionSurfaceExpansionSchema` when constructed in code or tests:

| Field | Notes |
|-------|-------|
| `expansionId` | Stable id derived from the list tool name |
| `listTool` / `listArgs` | Listing call |
| `itemsPath` | Default `$.items`; ingest tries common paths |
| `pagination` | Optional `{ cursorArg, nextPath }` |
| `materialize` | Label/description/`fixedArgs` templates |
| `actions` | Usually `{ actionId: 'run', executeTool: 'execute_mcp' }` |

Typical `fixedArgs` when executing the action tool:

```json
{
  "name": "read_file",
  "args": { "path": "{item.path}" }
}
```

## Runtime notes

- `McpExpansionActionProvider.discover()` loads the list before materializing choices.
- `acceptResult` still ingests list payloads if a list effect runs through the generic execute path.
- Surface size is capped by context window policy (~150 tokens per candidate, max 255 choices).

## System 1 path history

Each choice request includes `actionPath` in state: recent tool effects (with `actionId`, label, provider) plus surface trace steps (`discovery`, `choice`, `execution`). This gives the choice model continuity across multi-step MCP navigation.
