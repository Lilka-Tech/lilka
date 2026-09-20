# MCPs

## 1. Propósito

Gerencia **servidores MCP** (Model Context Protocol) — configuração, conexão/desconexão e expansão de tools MCP no tool set do agente.

## 2. Entidades principais

**`McpEntity`** (`mcps/domain/entities/mcp.entity.ts`):

- `id`, `name`, `command`, `args`, `env`, `cwd`
- `status` (connected/disconnected), `capabilities`
- Transport config (stdio, etc.)

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryMcps` | Query | Lista servidores |
| `queryMcpById` | Query | Detalhe |
| `createMcp` | Mutation | Cria config |
| `updateMcp` | Mutation | Atualiza |
| `deleteMcp` | Mutation | Remove |
| `connectMcp` | Mutation | Inicia conexão |
| `disconnectMcp` | Mutation | Encerra conexão |

## 4. Fluxos de execução

1. Usuário configura MCP no Console → `createMcp`.
2. `connectMcp` spawna processo e handshake MCP.
3. **Direct mode** — tools MCP expandidas no tool set.
4. **Discovery mode** — `find_mcp` + `execute_mcp` proxies.
5. Permissões via `toolCallPermissions` (`kind: mcp`).

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tools | `McpToolClientAdapter` |
| Tool Call Permissions | allowlist |
| Messages | montagem de tool set |
| Projects | `queryProjectMcps` |

## 6. Arquivos-chave

- `src/server/lilka/mcps/mcps.module.ts`
- `src/server/lilka/mcps/inbound/routers/mcp.router.ts`
- `src/server/lilka/mcps/domain/entities/mcp.entity.ts`
