# Tools

## 1. Propósito

Catálogo de **ferramentas operacionais** expostas a agentes — registro em DB, sync de metadata, modos `direct` vs `discovery`, e montagem do tool set em runtime. Ver `src/server/lilka/tools/TOOLS.md`.

## 2. Entidades principais

- **`ToolEntity`** — definição persistida (name, group, schema, enabled)
- **`ToolGroupEntity`** — agrupamento UI (`system`, `workspace`, `skills`, etc.)

Layout de código:

- `outbound/tools/operational/` — tools user-facing
- `outbound/tools/runtime/` — proxies discovery + prompt catalog

## 3. Procedures tRPC

Routers: `ToolRouter`, `ToolGroupRouter`, `CustomToolRouter`, `AppPermissionRouter`, `OfficeRouter`.

| Procedure | Router | Descrição |
|-----------|--------|-----------|
| `queryTools` | tool | Lista tools |
| `queryToolById` | tool | Detalhe |
| `queryCapabilityCatalog` | tool | Catálogo unificado tools/skills/MCP |
| `queryToolGroups` / `queryToolGroupBySlug` | tool-group | Grupos |
| `setSecret` / `removeSecret` | custom-tool | Secrets de custom tools |
| `removePack` / `bindMcp` | custom-tool | Packs e MCP bindings |
| `listAppPermissions` / `alwaysAllowApp` / `revokeApp` | app-permission | Permissões macOS TCC |
| `documentToMarkdown` / `markdownToDocument` | office | Conversão Office |

## 4. Fluxos de execução

1. **Sync seed** — `ToolMetadataSyncSeed` sincroniza definições code → DB.
2. **Direct mode** — cada tool permitida vira native function call.
3. **Discovery mode** — expõe `search_tools` + `execute_tool` (e analogs para skills/MCP).
4. **Execução** — `ToolRegistryAdapter` resolve handler; permissions checadas via `ToolCallPermissionsModule`.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tool Call Permissions | allowlist por agente |
| Messages | `ToolSetBuilderAdapter` |
| Filesystem, Terminal, LSP, DAP | tools operacionais |
| MCPs | tools expandidas de servidores MCP |
| Workspace Tools | tools de knowledge (módulo separado) |

## 6. Arquivos-chave

- `src/server/lilka/tools/tools.module.ts`
- `src/server/lilka/tools/TOOLS.md`
- `src/server/lilka/tools/inbound/routers/tool.router.ts`
- `src/server/lilka/tools/domain/services/tool-discovery.service.ts`
- `src/server/lilka/tools/outbound/adapters/tool-registry.adapter.ts`
