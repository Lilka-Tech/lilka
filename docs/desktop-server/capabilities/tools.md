# Tools

## 1. Propósito

Catálogo de **ferramentas operacionais** expostas a agentes — registro em DB, sync de metadata, executores autorizados e descoberta obrigatória pela Action Surface. Ver `src/server/lilka/tools/TOOLS.md`.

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
2. **Discovery obrigatório** — o provider oferece `search_tool`; o catálogo autorizado fica no runtime e não é enviado integralmente ao engine.
3. **Materialização** — o provider cria ações com argumentos fixos e campos `generate` explícitos, respeitando os limites e permissões.
4. **Choice** — o engine seleciona um ID da surface. System 1 aceita apenas ações sem geração; System 2 gera os campos declarados depois da escolha.
5. **Execução** — o runtime revalida a ação e usa os executores existentes; permissões e hooks continuam aplicados. A observação seguinte atualiza a surface.

Veja [Action Surface](../agent-orchestration/action-surface.md) para contratos, providers, configuração e validação. Os antigos modos de entrega permanecem em estruturas legadas e integrações de transporte; não tornam discovery opcional no ciclo dos engines Lilka.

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
