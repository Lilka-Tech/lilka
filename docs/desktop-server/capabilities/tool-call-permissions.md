# Tool Call Permissions

## 1. Propósito

Allowlist de **capacidades por agente** — registra permissões para tools (`kind: tool`) e servidores MCP (`kind: mcp`). Skills usam relação M:N direta no agente, não este módulo.

## 2. Entidades principais

**`ToolCallPermissionEntity`** (`tool-call-permissions/domain/entities/tool-call-permission.entity.ts`):

- `id`, `agentId`, `kind` (`tool` | `mcp`)
- `sourceId` — ID da tool ou MCP permitida
- Metadados de escopo (project-local IDs)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `giveToolCallPermission` | Mutation | Concede permissão |
| `removeToolCallPermission` | Mutation | Revoga permissão |

## 4. Fluxos de execução

1. UI Config tab do agente toggles tools/MCPs → mutations give/remove.
2. `ToolSetBuilderAdapter` filtra catálogo pelas permissions do agente.
3. Copy agent cross-project remapeia `sourceId` locais (`CopyAgentToProjectUseCase`).

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agents | FK `agentId` |
| Tools | `kind: tool` |
| MCPs | `kind: mcp` |
| Messages | montagem de tool set |

## 6. Arquivos-chave

- `src/server/lilka/tool-call-permissions/tool-call-permissions.module.ts`
- `src/server/lilka/tool-call-permissions/inbound/routers/tool-call-permission.router.ts`
- `src/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity.ts`
