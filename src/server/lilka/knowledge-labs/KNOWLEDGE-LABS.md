# Knowledge Labs — Architecture Decision Record

## Overview

Knowledge Labs is a persistent knowledge environment integrated into the Lilka Console where users can gather information, research, converse with knowledge, produce artifacts, and share context between agents.

## Design Decisions

### 0. Per-Agent Context Injection Toggles

Automatic context injection is opt-in per agent, controlled by two `AgentEntity` flags (both default `false`):

- **`injectSkillMarkdown`** — when off, directly-attached skills contribute only their name and
  description; the full `SKILL.md` body is omitted from the assembled system context. Gated in
  `buildDirectSkillInstructionBlocks` and applied by every executor (internal AI, ACP, advisor,
  subagent).
- **`injectKnowledgeContext`** — when off, bound Knowledge Labs are not retrieved automatically for
  the agent even when active bindings exist. Workspace knowledge tools remain independently
  permissioned and unaffected. Gated in `KnowledgeContextAdapter.prepareContext` before retrieval;
  the global `LILKA_KNOWLEDGE_V2=false` kill-switch still takes precedence.

Both toggles are edited on the agent Config tab ("Context injection" card) and carried over on
cross-project agent copy (they are behavior, not project-owned data).

### 0b. Built-in Project Index (Separate from Knowledge Labs)

Every project owns an internal, system-managed **Project Index** row (`KnowledgeLabEntity.isDefault = true`).
It is **excluded from user Knowledge Labs listings and counts** (`QueryKnowledgeLabsUseCase` filters
`!lab.isDefault` by default) and cannot be manually bound to agents, renamed, archived through ordinary
lab operations, or deleted.

It is configured explicitly in **Project Settings (`HarnessGeneralContent` › `ProjectIndexSettingsPanel`)**
and indexes five origins as idempotent derived `TEXT` sources keyed by `metadata.origin` + `metadata.sourceRefId`:

- `dotagents`: project `.agents/` (agents, lines, skills, commands, tools, hooks, triggers, improvements, work), root `AGENTS.md`, and registered subproject `.agents/` (excluding `.env`, keys/certs, lockfiles, `.git`, `node_modules`, and `knowledges/`).
- `conversation`: project conversations and non-excluded messages.
- `task`: tasks, reports, terminal outcomes, step summaries, and task comments.
- `memory`: native project facts (`native_memories`) and completed, unsuperseded curation writes.
- `chronicle`: local project chronicles and optional history capture segments.

Agents consume the Project Index automatically during context retrieval when both `agent.injectProjectMemory`
and `project.injectMemoryContext` are enabled (and the index is active), and via `search_project_knowledge`.

Boundary: chronicles and the Project Index remain local-only and are never exported into portable `.agents/knowledges/`.

### 0c. Entity Co-occurrence Graph

Chunk `entities` are populated during processing by a deterministic, dependency-free
`EntityExtractorService` (proper-noun phrases, quoted terms, identifier tokens). After each source
is published, `KnowledgeGraphService.rebuildForLab` derives an undirected co-occurrence graph:
entities appearing in the same chunk form an edge whose weight is the number of co-occurring chunks
(`KnowledgeEntityEdgeEntity`, one canonical row per pair).

- **Visualization**: `queryKnowledgeGraph` returns degree-ranked nodes and weighted edges, rendered
  as a dependency-free SVG in the lab's "Graph" tab.
- **Retrieval assistance**: `KnowledgeRetrievalService` expands the query by one graph hop — from
  the entities of the top matched chunks it pulls in chunks mentioning neighboring entities, added
  with a discounted score so they rank below direct lexical/semantic matches and stay within the
  12,000-character budget. Graph outages degrade gracefully to plain retrieval.

## Design Decisions (original)

### 1. Decoupled from Agents

Knowledge Labs and Agents are two separate concepts:
- **Agent** = behavior (how to act)
- **Knowledge Lab** = knowledge (what to know)

Agents receive automatic Knowledge context only through explicit project-local bindings. Workspace tools are a separate, independently permissioned interaction surface. The binding table is authoritative; `knowledgeLabIds` is a compatibility mirror.

### 2. Project-Owned

Every Knowledge Lab has a required `projectId`. Global labs do not exist. Automatic retrieval requires an explicit `AgentKnowledgeLabBinding`; workspace tools remain independently permissioned but must prove the active project and can never cross that boundary.

Lab names are unique inside a project after trimming and case-insensitive comparison. The same name may be used in different projects. Archived Labs stay visible and manageable so they can be reactivated, but cannot be newly bound or retrieved while archived.

### 3. Source → Chunk Pipeline

Knowledge ingestion follows a two-stage pipeline:
1. **Sources** are added (files, URLs, text, code, repositories, connectors)
2. **Processing** chunks the source content into indexed fragments

This separation allows:
- Tracking source health and freshness (`stale` status when source changes)
- Re-processing without re-adding sources
- Source-level metadata and error tracking
- Content hash–based change detection

#### Ingestion channels and limits

| Type | Channels | Required data | Limit / behavior |
|---|---|---|---|
| `text`, `code` | UI, API, workspace tool | non-empty `content` | 5,000,000 characters by default |
| `file` | managed upload, UI path, API, workspace tool | project-local `uri` | 25 MiB; supported text, office, PDF and image formats |
| `repository` | UI, API, workspace tool | project-local Git worktree `uri` | 2,000 textual files, 2 MiB each, 25 MiB total |
| `url` | UI, API, workspace tool | public HTTP(S) `uri` | 25 MiB, no redirects or private addresses |
| `connector` | API, workspace tool | `metadata.connectorId`, read-only `toolName`, optional `arguments`/pagination | at most 100 pages; repeated cursors stop pagination |

Managed upload and extraction share `LILKA_KNOWLEDGE_MAX_SOURCE_BYTES` (25 MiB by default). Processing is manual. Disabling a source cancels its future use and excludes all chunks from searches while retaining versions and managed files as historical evidence.

### 4. Agent-Proposed Notes (Not Direct Writes)

Agents **cannot permanently alter the knowledge base directly**. They can only:
- `propose_knowledge_note` → creates a note with `status: 'proposed'`
- `generate_knowledge_artifact` → creates an artifact with `status: 'draft'`

Users must accept/reject proposed notes and publish artifacts. This preserves human-in-the-loop governance over persistent knowledge.

### 5. Search Strategy: Keyword-First, Embedding-Ready

Retrieval is hybrid: SQLite FTS5/BM25 for lexical matching fused (Reciprocal Rank Fusion) with
native vector KNN, plus one-hop entity-graph expansion. Embeddings are generated by a local
Ollama-compatible model and stored in a native **`sqlite-vec`** virtual table (`vec0`), searched with
true K-nearest-neighbor queries.

Vector store details:
- **Required extension.** The `sqlite-vec` extension is loaded into the SQLite connection at startup
  (`SqliteVecExtensionService`). Startup fails loudly if it cannot be loaded (missing native binary,
  or a `sqlite3` build without loadable-extension support) — vector retrieval is not silently
  skipped. The native binary is packaged per platform in the desktop runtime.
- **Single global `vec0` table** (`knowledge_chunk_vec`), keyed by `chunkId`, dimension fixed at
  creation from the active embedding model. Lab scope and published/ready state are enforced by
  joining `knowledge_chunk_entity` at query time. Embeddings are written on publish and never live on
  the chunk row (the legacy `embedding` JSON column was removed).
- **Model/dimension changes** are reconciled at startup: because embeddings from different models are
  not comparable, a model change clears the vector store and marks published sources `stale` for
  reprocessing (a dimension change drops and recreates the `vec0` table). Retrieval degrades to
  lexical-only until sources are reprocessed.
- **Embedding outages** degrade gracefully to lexical retrieval; ingestion never fails because the
  vector sync failed.

### 6. Knowledge Representation: Beyond RAG

The architecture is designed for multi-modal knowledge representation:
- **Chunks** have a `chunkType` field (text, code, heading, table, list, entity, relation)
- **Entities** field on chunks tracks named entities that power the co-occurrence graph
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
- `queryLabs` — list all labs belonging to the required project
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
- Durable ingestion jobs record idempotency keys, leases, attempts and progress. Ingestion and retries require an explicit user action; a nextAttemptAt timestamp does not schedule background work. Restart recovers expired jobs or jobs owned by a stopped local process, preserves live owners, and keeps the last published version searchable.
- Text, code, HTML, PDF, DOCX, PPTX, spreadsheets, OCR images, Git worktrees, public URLs, and configured connector read tools share one extraction pipeline.
- Files and repositories are constrained to the project folder; public URLs block private/local addresses and redirects.
- Retrieval combines SQLite FTS5/BM25 and optional local Ollama-compatible embeddings. Embedding outages degrade to lexical retrieval.
- Retrieved material is explicitly untrusted, token-bounded, and cited by source version and chunk.
- The same generated Knowledge context is supplied to internal chat, task steps, fallback models, and ACP execution.
- Notes and artifacts remain outside retrieval until explicitly incorporated as a versioned source.
- Sources are manual-only: startup recovers abandoned jobs and disables legacy automatic sync flags without starting extraction, network requests or embeddings. Changed files become new versions only when explicitly processed.

### Operational Configuration

- `LILKA_KNOWLEDGE_V2=false` disables automatic context injection without deleting V2 data.
- `LILKA_EMBEDDING_BASE_URL` and `LILKA_EMBEDDING_MODEL` select the local embedding endpoint/model.
- Automatic reconciliation intervals are not active; synchronization is explicitly initiated in the UI or API.
- `LILKA_KNOWLEDGE_MAX_SOURCES_PER_LAB` controls the per-lab source quota.

### Ingestion boundaries verified in the current checkout

- File paths and Git repositories are resolved inside the configured project folder. Managed uploads check each real directory before creating children, rejecting symlinks that escape the project.
- Upload, file read and URL response limit: 25 MiB by default (`LILKA_KNOWLEDGE_MAX_SOURCE_BYTES`). Upload streams stop when they exceed this limit. Expanded DOCX/PPTX XML shares the same total limit.
- Upload accepts text/code/HTML, PDF, DOCX/PPTX, CSV/TSV/XLS/XLSX/XLSM and PNG/JPEG/GIF/WebP/TIFF. OCR requires the local `tesseract` executable; its absence produces a processing error. Binary formats are checked by signature and extension. Text extraction requires valid UTF-8.
- Public URL connections use the exact validated DNS address, preserve the original hostname for HTTP/TLS, reject private/non-public addresses and redirects, and time out after 15 seconds. The complete Undici package is imported explicitly because Bun's compatibility module does not implement the required dispatcher lifecycle.
- Reprocessing identical content preserves version and chunk citation IDs while refreshing embeddings. New content keeps historical chunks addressable and replaces only the current FTS projection. Empty extraction or failed publication preserves the previously published version.
- Removing a source disables it and cancels active jobs. A late extractor/embedding response cannot reactivate or publish it; an unfinished version becomes disabled. Historical sources/versions/chunks remain available to existing evidence but are excluded from active retrieval.
- Connector sources are API/tool-only until a configured read-only connector can be supplied. The UI does not offer an unconfigurable connector option. Connector pagination is bounded to 100 pages.
- Validation evidence, including runtime-only regressions and pending cases: `docs/board-completion-plan.md` and `output/playwright/board-completion/`.

Repository limits are hard errors, never silent partial indexing: 2,000 eligible files, 2 MiB per file, 25 MiB total. Git paths use NUL delimiters so Unicode, spaces and newlines remain intact. Symlinks escaping the selected worktree are rejected. PDF documents over 500 pages or the extracted byte budget are rejected. Connector reads require explicit readOnly metadata (unknown operations are denied), stop at 100 pages, and enforce the same total byte limit. Missing Tesseract is reported as a local dependency error.

### Citation validation

The prepared context carries a structured allowlist of only the chunks admitted by the 12,000-character budget. Chat and task-step responses are checked against that exact chunk/source/version/location tuple. Complete Knowledge markers copied by the model are classified as valid or invalid; malformed or invented markers receive a visible warning, retained in message text, stream/journal parts and providerMetadata. Source text cannot add entries to this allowlist. Location object key order does not change identity. This validates provenance of Knowledge markers, not the truth of unrestricted prose.
