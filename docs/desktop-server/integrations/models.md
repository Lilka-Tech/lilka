# Models

## 1. Propósito

Catálogo de **modelos LLM** locais — sincronizados de providers, com pricing estimate e seleção em agents/conversations.

## 2. Entidades principais

**`ModelEntity`** (`models/domain/entities/model.entity.ts`):

- `id`, `providerId`, `modelId`, `displayName`
- Capabilities (vision, tools), pricing hints
- `contextWindow`, flags de availability

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryModels` | Query | Lista modelos |
| `syncAccountModels` | Mutation | Sync OAuth account models |
| `queryModelById` | Query | Detalhe |
| `queryModelsByProvider` | Query | Por provider |
| `createModel` | Mutation | Cria manual |
| `updateModel` | Mutation | Atualiza |
| `estimateCost` | Query | Estima custo de tokens |
| `deleteModel` | Mutation | Remove |

## 4. Fluxos de execução

1. Provider sync popula/atualiza modelos.
2. Agent `executionSequence` referencia model IDs.
3. `estimateCost` usado em analytics/usage UI.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Providers | origem dos modelos |
| Agents | execution backends |
| Messages | chamadas AI SDK |
| Execution Traces | model call telemetry |
| User Settings | model preferences |

## 6. Arquivos-chave

- `src/server/lilka/models/models.module.ts`
- `src/server/lilka/models/inbound/routers/model.router.ts`
- `src/server/lilka/models/domain/entities/model.entity.ts`
