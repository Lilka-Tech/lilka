# Dual memory implementation ledger

Status legend: `decided`, `complete`, `rejected`.

## Decisions

- decided: Replace the Lilka-native `MemoryEntry` / `MemoryProfile` subsystem. Existing v0 memory data is discarded, not migrated.
- decided: ai-memory is the operational primary memory; upstream MemPalace is verbatim investigative memory.
- decided: no lifecycle hooks or automatic terminal/tool/conversation capture. Only user-created Lilka triggers may start the seeded curation agency.
- decided: seed two system agents and one agency, but no trigger.
- decided: USER and PROJECT stores are physically isolated. Project stores are shared across the project's worktrees.
- decided: project stores live under `<project>/.lilka/memory`; ai-memory keeps an explicit nested Git repository.
- decided: Lilka manages pinned local-first runtimes and exposes only permissioned MCP tools through a server-fixed scope.

## Delivery ledger

- complete: Phase 1 — canonical USER/PROJECT paths; pinned ai-memory 2.0.3 and MemPalace 3.9.0 installers; atomic installs and managed stdio lifecycle. MemPalace prefers `uv` and falls back to an isolated `python -m venv` with Python 3.9+.
- complete: Phase 2 — one scoped MCP gateway; upstream scope selectors stripped; explicit read/write allowlists; timeouts; per-agent wrapper permissions.
- complete: Phase 3 — immutable trigger envelope on tasks; selected source references; idempotent audited writes keyed by task, backend, scope, operation, and payload.
- complete: Phase 4 — Operational Memory Curator, Investigative Memory Archivist, and Memory Extraction agency seeded; legacy daily memory trigger removed; no replacement trigger created.
- complete: Phase 5 — ai-memory briefing and relevant query injected into internal and ACP typed memory contexts; MemPalace remains on-demand only; deterministic conversation compaction no longer depends on Memory Manager.
- complete: Phase 6 — runtime install/status/overview surfaces in Console and Harness; user/project stores shown separately; project memory explicitly excluded from harness snapshots and sync.
- complete: Phase 7 — native memory router, prompt injection, extraction coordinator wiring, cloud sync, project snapshot import/export, and native UI removed from active runtime. Legacy SQLite columns/source types remain inert for safe database compatibility; v0 rows are not read or migrated.

## Validation ledger

- complete: the original 802-file bounded repository suite passed after the dual-memory implementation. In the final dirty-worktree audit, the expanded 845-file suite reported 3,538 passes, 79 skips, and 91 unrelated failures (primarily Git timeouts plus website, Electron, PostgreSQL, and ACP test contamination); the isolated affected surface passed 80/80.
- complete: TypeScript no-emit typecheck and production builds pass.
- complete: regenerated contracts expose 344 local procedures and 46 remote API procedures; obsolete `getMyMemory` / `updateMyMemory` endpoints are absent.
- complete: real ai-memory v2.0.3 archive checksum, init, stdio discovery, write, briefing, and query smoke pass.
- complete: real MemPalace v3.9.0 isolated runtime, stdio discovery, knowledge-graph write, and query smoke pass.
- complete: real bootstrap creates both curators and the agency, creates zero memory triggers, and applies exact tool permissions.
- complete: project ai-memory root is an independent nested Git repository under `.lilka/memory/ai-memory` and is excluded from harness snapshots.
- complete: writes without trigger provenance fail closed; identical retries return the recorded result without a second MCP mutation.
- complete: fresh isolated Lilka startup and health smoke pass; shutdown leaves no ai-memory or MemPalace child process.
