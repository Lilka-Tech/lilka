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

## Modelos personalizados

Configurações → Modelos permite criar e editar uma sequência ordenada de modelos e conexões ACP. Cada etapa de modelo seleciona a chave principal do provedor ou uma chave adicional nomeada. O mesmo modelo pode aparecer com chaves diferentes. O Workshop seleciona uma única opção; a sequência de fallback pertence ao modelo personalizado.

`ModelEntity.executionSequence` armazena a sequência. `model.saveCustomModel` valida destinos e credenciais; `model.queryCustomModelSequence` retorna a definição efetiva, incluindo o conjunto automático inicial do Lilka Free. A hidratação do agente expande a sequência para o executor existente. Não há sequências recursivas.

O Lilka Free mantém seu guia de configuração. Ao editar sua sequência, a execução passa a usar as etapas salvas, preservando o ID e o nome do modelo. Sem uma edição, mantém a seleção automática de recursos gratuitos.

A sincronização local `.agents` e a exportação de projetos incluem as definições dos modelos personalizados, seus modelos concretos e os nomes das chaves, sem os segredos. A importação cria credenciais vazias e remapeia as referências para IDs locais. A conexão ACP exige um vínculo local explícito ou uma preferência do Perfil; uma seleção explícita prevalece sobre a preferência. Reimportações preservam as chaves configuradas no destino quando a identidade do provedor não mudou.
