# Memories

## 1. Propósito

Pipeline de **memória de longo prazo** — histórico curado (sources, batches, chronicles), extração pós-conversa, runtime MCP scoped, export e operações de deletion/reassessment. Separado de Knowledge Labs mas alimenta o default lab via ingestão.

## 2. Entidades principais

- **`HistorySettingEntity`** — config por projeto (políticas, triggers)
- **`HistorySourceEntity`** — fontes de histórico ingeridas
- **`CurationBatchEntity`** — lotes de curadoria/extração
- **`MemoryCurationWriteEntity`** — writes curados persistidos
- **`ChronicleEntity`** — artefatos derivados locais (resumos)
- **`HistoryDeletionEntity`** — operações de apagamento GDPR-style

Routers: `MemoryRouter`, `HistoryRouter`, `HistoryDeletionRouter`.

## 3. Procedures tRPC

### Memory (`memory.router.ts`)

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryRuntimeStatus` | Query | Status MCP runtime de memória |
| `queryRuntimeTools` | Query | Tools expostas no runtime |
| `queryRuntimeOverview` | Query | Overview do runtime |
| `buildMemoryContext` | Query | Monta contexto para injeção |
| `exportProjectMemory` | Mutation | Export JSON do projeto |

### History (`history.router.ts`)

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `storageUsage` | Query | Uso de disco |
| `executionJournal` | Query | Journal de batch |
| `overview` | Query | Overview paginado |
| `configure` | Mutation | Configura history setting |
| `retryBatch` | Mutation | Reprocessa batch |
| `reauthorizeBatch` | Mutation | Reautoriza com policy |
| `readSource` | Query | Lê conteúdo de source |

### History Deletion (`history-deletion.router.ts`)

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `request` | Mutation | Solicita deletion |
| `status` / `list` | Query | Status e lista |
| `resume` | Mutation | Retoma operação |
| `reassess` | Mutation | Reavalia com modelo |

## 4. Fluxos de execução

1. **Pós-conversa** — a curadoria de History processa batches e persiste writes curados por seus próprios triggers.
2. **Injeção** — uma Action de retrieval selecionada no plano `context.before` pode fornecer memória de User ou Project ao contexto. A execução de Messages não injeta memória por um flag paralelo.
3. **Auto-ingest KL** — após extração, default Knowledge Lab pode ingerir via `ConversationAutoIngestAdapter`.
4. **Deletion** — pipeline assíncrono com reassessment model-assisted.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Messages | contexto selecionado por Hooks + Actions |
| Knowledge Labs | `IngestProjectHistoryUseCase` |
| Hooks + Actions | retrieval de memória no plano de contexto |
| Triggers | `HistoryTriggerService` |
| Execution Traces | journal linkage |

## 6. Arquivos-chave

- `src/server/lilka/memories/memories.module.ts`
- `src/server/lilka/memories/inbound/routers/memory.router.ts`
- `src/server/lilka/memories/inbound/routers/history.router.ts`
- `src/server/lilka/memories/inbound/routers/history-deletion.router.ts`
- `src/server/lilka/memories/domain/services/history-reassessment.service.ts`
