# Execution Traces

## 1. Propósito

**Telemetria de execução** — traces, runs, eventos de model/tool/message/compaction com export e inspeção detalhada. Alimenta Console "Execution" e debug de conversas/tasks.

## 2. Entidades principais

- **`ExecutionTraceEntity`** — trace raiz por run
- **`TraceEventEntity`** — eventos sequenciados
- **`ExecutionModelCallEntity`** — chamadas de modelo
- **`ContextSnapshotEntity`** / **`ContextCheckpointEntity`** — snapshots de contexto
- **`ResponsePartBatchEntity`** — batches de parts stream

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryExecutionTrace` | Query | Detalhe trace |
| `listExecutionRuns` | Query | Runs paginados |
| `getExecutionEventDetail` | Query | Evento individual |
| `listExecutionEvents` | Query | Página de eventos filtrada |
| `exportExecutionEvents` | Query | Export JSON |

## 4. Fluxos de execução

1. Messages/Tasks escrevem via `ExecutionTraceService` / `ExecutionJournalService` durante streaming.
2. Console Execution UI consulta runs/events.
3. History module usa `executionJournal` para batches de memória.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Messages | journal de geração |
| Tasks | timeline linkage |
| Memories | execution journal |
| Client Console | section `execution` |

## 6. Arquivos-chave

- `src/server/lilka/execution-traces/execution-traces.module.ts`
- `src/server/lilka/execution-traces/inbound/routers/execution-trace.router.ts`
- `src/server/lilka/execution-traces/application/services/execution-trace.service.ts`
- `src/server/lilka/execution-traces/application/services/execution-journal.service.ts`
