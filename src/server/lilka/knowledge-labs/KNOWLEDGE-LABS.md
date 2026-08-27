# Knowledge Labs — Architecture Decision Record

## Overview

Knowledge Labs is a persistent knowledge environment integrated into the Lilka Console where users can gather information, research, converse with knowledge, produce artifacts, and share context between agents.

## Design Decisions

### 1. Decoupled from Agents

Knowledge Labs and Agents are two separate concepts:
- **Agent** = behavior (how to act)
- **Knowledge Lab** = knowledge (what to know)

Agents interact with Knowledge Labs exclusively through **workspace tools**, not via tight coupling. The `knowledgeLabIds` field on `AgentEntity` is an optional binding that signals "this agent primarily works with these labs" — useful for context injection and tool scoping in future iterations.

### 2. Project-Owned

Every Knowledge Lab has a required `projectId`. Global labs do not exist. Automatic retrieval requires an explicit `AgentKnowledgeLabBinding`; workspace tools remain independently permissioned but must prove the active project and can never cross that boundary.

### 3. Source → Chunk Pipeline

Knowledge ingestion follows a two-stage pipeline:
1. **Sources** are added (files, URLs, text, code, repositories, connectors)
2. **Processing** chunks the source content into indexed fragments

This separation allows:
- Tracking source health and freshness (`stale` status when source changes)
- Re-processing without re-adding sources
- Source-level metadata and error tracking
- Content hash–based change detection

### 4. Agent-Proposed Notes (Not Direct Writes)

Agents **cannot permanently alter the knowledge base directly**. They can only:
- `propose_knowledge_note` → creates a note with `status: 'proposed'`
- `generate_knowledge_artifact` → creates an artifact with `status: 'draft'`

Users must accept/reject proposed notes and publish artifacts. This preserves human-in-the-loop governance over persistent knowledge.

### 5. Search Strategy: Keyword-First, Embedding-Ready

The initial implementation uses keyword-based search (SQLite LIKE queries with term decomposition). The `KnowledgeChunkEntity` has an `embedding` column (nullable float array) ready for vector similarity search when a local embedding model is available.

Future evolution path:
1. Current: keyword search (LIKE-based)
2. Next: local embedding generation (e.g., via Ollama/GGUF models)
3. Future: hybrid search (keyword + semantic + graph traversal)

### 6. Knowledge Representation: Beyond RAG

The architecture is designed for multi-modal knowledge representation:
- **Chunks** have a `chunkType` field (text, code, heading, table, list, entity, relation)
- **Entities** field on chunks tracks named entities for future graph construction
- **Notes** represent derived knowledge (insights, hypotheses, summaries)
- **Artifacts** represent structured deliverables (docs, specs, FAQs, reports)

This foundation supports future evolution toward knowledge graphs, entity-relation mapping, and inference capabilities without schema changes.

### 7. Tool-Based Agent API (8 Tools)

| Tool | Purpose |
|------|---------|
| `query_knowledge_labs` | Discover available labs |
| `search_knowledge` | Search indexed content |
| `read_knowledge_source` | Read lab structure and sources |
| `propose_knowledge_note` | Propose new knowledge (requires user approval) |
| `generate_knowledge_artifact` | Create deliverable artifacts |
| `query_knowledge_notes` | List proposed/accepted/rejected notes |
| `query_knowledge_artifacts` | List generated artifacts |
| `add_knowledge_source` | Add new sources to a lab |

### 8. Console UI Integration

Knowledge Labs is a first-class Console section:
- Accessible via `?nav=knowledge` (first position in navigation)
- Sidebar: list of labs with source/artifact counts
- Detail panel: tabbed interface (Sources, Notes, Artifacts, Search)
- Create dialog for new labs
- Process button for pending/stale sources

## Module Structure

```
src/server/lilka/knowledge-labs/
├── knowledge-labs.module.ts
├── domain/
│   ├── entities/
│   │   ├── knowledge-lab.entity.ts
│   │   ├── knowledge-source.entity.ts
│   │   ├── knowledge-chunk.entity.ts
│   │   ├── knowledge-note.entity.ts
│   │   └── knowledge-artifact.entity.ts
│   ├── repositories/
│   │   ├── knowledge-lab.repository.ts
│   │   ├── knowledge-source.repository.ts
│   │   ├── knowledge-chunk.repository.ts
│   │   ├── knowledge-note.repository.ts
│   │   └── knowledge-artifact.repository.ts
│   └── use-cases/
│       ├── query-knowledge-labs.use-case.ts
│       ├── query-knowledge-lab-by-id.use-case.ts
│       ├── create-knowledge-lab.use-case.ts
│       ├── update-knowledge-lab.use-case.ts
│       ├── delete-knowledge-lab.use-case.ts
│       ├── add-knowledge-source.use-case.ts
│       ├── remove-knowledge-source.use-case.ts
│       ├── process-knowledge-source.use-case.ts
│       ├── search-knowledge.use-case.ts
│       ├── create-knowledge-note.use-case.ts
│       ├── update-knowledge-note.use-case.ts
│       └── create-knowledge-artifact.use-case.ts
├── inbound/
│   ├── routers/
│   │   └── knowledge-labs.router.ts
│   └── dtos/
│       └── knowledge-labs.dto.ts
└── outbound/
    └── adapters/
        ├── knowledge-lab.repository.adapter.ts
        ├── knowledge-source.repository.adapter.ts
        ├── knowledge-chunk.repository.adapter.ts
        ├── knowledge-note.repository.adapter.ts
        └── knowledge-artifact.repository.adapter.ts
```

## tRPC API (17 Procedures)

### Queries
- `queryLabs` — list all labs (optional project filter)
- `queryLabById` — get lab with sources and artifacts
- `querySources` — list sources for a lab
- `searchKnowledge` — keyword search across indexed chunks
- `queryNotes` — list notes (optional status filter)
- `queryArtifacts` — list artifacts for a lab

### Mutations
- `createLab`, `updateLab`, `deleteLab`
- `addSource`, `removeSource`, `processSource`
- `createNote`, `updateNote`, `deleteNote`
- `createArtifact`, `deleteArtifact`

## Limitations & Next Steps

### V2 Runtime Contract

- Sources publish immutable `KnowledgeSourceVersion` rows. A failed replacement never invalidates the previously published version.
- Durable ingestion jobs have idempotency keys, leases, attempts, progress, retry scheduling, and restart recovery.
- Text, code, HTML, PDF, DOCX, PPTX, spreadsheets, OCR images, Git worktrees, public URLs, and configured connector read tools share one extraction pipeline.
- Files and repositories are constrained to the project folder; public URLs block private/local addresses and redirects.
- Retrieval combines SQLite FTS5/BM25 and optional local Ollama-compatible embeddings. Embedding outages degrade to lexical retrieval.
- Retrieved material is explicitly untrusted, token-bounded, and cited by source version and chunk.
- The same generated Knowledge context is supplied to internal chat, task steps, fallback models, and ACP execution.
- Notes and artifacts remain outside retrieval until explicitly incorporated as a versioned source.
- File events plus periodic reconciliation keep enabled sources fresh and recover abandoned jobs after restart.

### Operational Configuration

- `LILKA_KNOWLEDGE_V2=false` disables automatic context injection without deleting V2 data.
- `LILKA_EMBEDDING_BASE_URL` and `LILKA_EMBEDDING_MODEL` select the local embedding endpoint/model.
- `LILKA_KNOWLEDGE_RECONCILE_MS` controls reconciliation frequency.
- `LILKA_KNOWLEDGE_MAX_SOURCES_PER_LAB` controls the per-lab source quota.
