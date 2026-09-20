# Knowledge Labs

## 1. Propósito

Ambiente persistente de **conhecimento indexado (RAG)** por projeto — labs com sources, chunks, notes, artifacts, grafo de entidades e ingestão de histórico do projeto. Agentes não escrevem diretamente; usam `propose_knowledge_note` via workspace tools.

Ver também ADR completo: `src/server/lilka/knowledge-labs/KNOWLEDGE-LABS.md`.

## 2. Entidades principais

- **`KnowledgeLabEntity`** — `projectId`, `isDefault`, `autoIngestConversations`, tags
- **`KnowledgeSourceEntity`** / **`KnowledgeSourceVersionEntity`** — fontes versionadas (file, url, text, repository, connector)
- **`KnowledgeChunkEntity`** — fragmentos indexados (FTS5 + sqlite-vec)
- **`KnowledgeNoteEntity`** — notas propostas/aceitas/rejeitadas
- **`KnowledgeArtifactEntity`** — deliverables (draft/published)
- **`KnowledgeEntityEdgeEntity`** — grafo de co-ocorrência
- **`AgentKnowledgeLabBindingEntity`** — binding agente ↔ lab
- **`KnowledgeIngestionJobEntity`** — jobs duráveis de ingestão

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryLabs` | Query | Labs do projeto |
| `queryLabById` | Query | Detalhe com sources/artifacts |
| `createLab` / `updateLab` / `deleteLab` | Mutation | CRUD (default lab protegido) |
| `querySources` | Query | Sources do lab |
| `addSource` / `removeSource` / `processSource` | Mutation | Pipeline source → chunks |
| `querySourceVersions` | Query | Versões paginadas |
| `queryIngestionJobs` | Query | Jobs de ingestão |
| `searchKnowledge` | Query | Busca híbrida FTS + vector + graph |
| `retrieveKnowledge` | Query | Retrieval para UI/debug |
| `queryNotes` / `createNote` / `updateNote` / `deleteNote` | Query/Mutation | Notas |
| `queryArtifacts` / `createArtifact` / `updateArtifact` / `deleteArtifact` | Query/Mutation | Artifacts |
| `incorporateDerived` | Mutation | Incorpora note/artifact como source |
| `queryPendingIngestion` | Query | Contagens pendentes (project memory) |
| `ingestProjectHistory` | Mutation | Ingestão manual de conversas/chronicles/memories |
| `queryKnowledgeGraph` | Query | Nós e arestas do grafo |

## 4. Fluxos de execução

1. **Source → Chunk** — `ProcessKnowledgeSourceUseCase` extrai texto, chunka, gera embeddings (Ollama), indexa FTS5 + `sqlite-vec`.
2. **Retrieval automático** — `KnowledgeContextAdapter.prepareContext` (se `injectKnowledgeContext` e binding ativo).
3. **Project memory** — default lab recebe ingestão idempotente pós-memória ou manual via `ingestProjectHistory`.
4. **Graph expansion** — `KnowledgeRetrievalService` expande 1 hop no grafo de entidades.

Kill-switch: `LILKA_KNOWLEDGE_V2=false` desabilita injeção automática.

## 5. Integrações com outros módulos

| Módulo | Contrato |
|--------|----------|
| Messages | `KnowledgeContextAdapter` |
| Conversations | `ConversationAutoIngestAdapter` |
| Memories | `IngestProjectHistoryUseCase` |
| Agents | bindings + toggles |
| Workspace Tools | 8 tools de knowledge |
| Connectors | sources tipo `connector` |
| Database | `SqliteVecExtensionService` |

## 6. Arquivos-chave

- `src/server/lilka/knowledge-labs/knowledge-labs.module.ts`
- `src/server/lilka/knowledge-labs/inbound/routers/knowledge-labs.router.ts`
- `src/server/lilka/knowledge-labs/KNOWLEDGE-LABS.md`
- `src/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service.ts`
- `src/server/lilka/knowledge-labs/domain/services/knowledge-vector-store.service.ts`
