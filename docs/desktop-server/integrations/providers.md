# Providers

## 1. Propósito

Configura **provedores de LLM** — API keys, base URLs, OAuth linkage e teste de conectividade. Base para catalog de modelos.

## 2. Entidades principais

**`ProviderEntity`** (`providers/domain/entities/provider.entity.ts`):

- `id`, `name`, `type` (openai, anthropic, ollama, copilot, etc.)
- `apiKey`, `baseUrl`, config JSON
- Relação com `ModelEntity`

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryProviders` | Query | Lista providers |
| `queryProviderById` | Query | Detalhe |
| `createProvider` | Mutation | Cria |
| `updateProvider` | Mutation | Atualiza |
| `deleteProvider` | Mutation | Remove |
| `testProvider` | Mutation | Testa conexão |
| `syncAllModels` | Mutation | Sincroniza modelos de todos providers |

## 4. Fluxos de execução

1. Settings/Console Models → CRUD providers.
2. `syncAllModels` / ModelsModule `syncAccountModels` popula `ModelEntity`.
3. Agents referenciam modelos via `executionSequence`.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Models | FK providerId |
| Agents | executionSequence |
| OAuth Connections | providers OAuth-based |
| Messages | AI SDK adapter |

## 6. Arquivos-chave

- `src/server/lilka/providers/providers.module.ts`
- `src/server/lilka/providers/inbound/routers/provider.router.ts`
- `src/server/lilka/providers/domain/entities/provider.entity.ts`
