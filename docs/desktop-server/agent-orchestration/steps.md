# Steps

## 1. Propósito

Representa **nós de um grafo de agency** — cada step associa um agente (ou sub-agency), instruções, retries, roteamento e contexto de execução. A semântica do grafo (tipos, handoffs, quality gates) está em [workflow-model.md](workflow-model.md).

## 2. Entidades principais

**`StepEntity`** (`steps/domain/entities/step.entity.ts`):

- `id`, `agencyId`, `name`, `description`
- `agentId` — agente executor (nullable se `subAgencyId`)
- `subAgencyId` — invoca sub-agency como executor
- `parentId` / `parallelChildren` — branches paralelas
- `stepKind` — `normal` | `quality_gate` | `final` | `fail`
- `allowedNextStepIds` — destinos permitidos para `send_task`
- `maxRetries` — tentativas / loops de quality gate
- `executionContext` — JSON persistido de contexto entre tentativas
- `curationStage` — pipelines de memória/behaviors
- `numberOfReexecutions` — contador de reexecuções

**Nota:** não há campo `order`; ordem de UI usa `stepKind` + `id`. Execução segue `entryStepId` da agency e arestas do grafo.

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `querySteps` | Query | Lista paginada global |
| `queryStepById` | Query | Step por ID |
| `getExecutionContext` | Query | Retorna `executionContext` do step |
| `queryStepsByAgency` | Query | Steps de uma agency |
| `createStep` | Mutation | Cria step |
| `updateStep` | Mutation | Atualiza step |
| `deleteStep` | Mutation | Remove step |
| `applyModelConfigToAgencyAgents` | Mutation | Propaga config de modelo aos agentes dos steps |

No client: `trpc.stepRouter.*`

## 4. Fluxos de execução

1. **Edição no Workshop** — CRUD de steps vinculados à agency (`/projects/:id/harness/workshop/...`).
2. **Execução de task** — `ExecuteTaskUseCase` percorre o grafo; handoffs via `send_task`; quality gates com `maxRetries`.
3. **Steps terminais** — `AgencyFinalStepService` / `TaskTerminalService` tratam `final` e `fail`.
4. **Bulk model config** — `ApplyModelConfigToAgencyAgentsUseCase` alinha modelos dos agentes participantes.

Ver [workflow-model.md](workflow-model.md) para roteamento, paralelo e sub-agencies.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Agencies | FK `agencyId`, `entryStepId` |
| Agents | executor por step |
| Tasks | orquestração step-by-step |
| Messages | geração por step |
| Models | overrides de modelo |

## 6. Arquivos-chave

- `src/server/lilka/steps/steps.module.ts`
- `src/server/lilka/steps/inbound/routers/step.router.ts`
- `src/server/lilka/steps/domain/entities/step.entity.ts`
- `src/server/lilka/steps/domain/services/agency-final-step.service.ts`
- `src/server/lilka/steps/domain/use-cases/`
