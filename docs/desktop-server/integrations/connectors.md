# Connectors

## 1. Propósito

Integrações **read-only** com serviços externos (Jira, Confluence, etc.) — conexões configuráveis usadas como fontes de Knowledge Labs (`connector` sources) e tools de leitura.

## 2. Entidades principais

**`ConnectorEntity`** (`connectors/domain/entities/connector.entity.ts`):

- `id`, `providerId`, `config` (encrypted fields)
- Status de teste, metadados readOnly

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `listProviders` | Query | Providers disponíveis |
| `listConnections` | Query | Conexões configuradas |
| `getConnection` | Query | Detalhe |
| `createConnection` | Mutation | Cria conexão |
| `deleteConnection` | Mutation | Remove |
| `testConnection` | Mutation | Testa credenciais |
| `updateConfig` | Mutation | Atualiza config |

## 4. Fluxos de execução

1. Console OAuth/config → `createConnection`.
2. Knowledge source tipo `connector` referencia `connectorId` + `toolName` read-only.
3. Paginação limitada (100 páginas) na ingestão KL.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Knowledge Labs | sources connector |
| OAuth Connections | auth de providers |

## 6. Arquivos-chave

- `src/server/lilka/connectors/connectors.module.ts`
- `src/server/lilka/connectors/inbound/routers/connector.router.ts`
- `src/server/lilka/connectors/domain/entities/connector.entity.ts`
