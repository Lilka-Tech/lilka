---
name: lilka-memory-expert
description: Use when curating, auditing, or querying native Lilka memory (USER/PROJECT isolation, SQLite with portable
  Markdown copies, trigger-provenance write boundaries, or conflict resolution).
id: lilka-memory-expert
---

# How to curate and query Lilka memory

- **Choose the right scope:** put cross-project user preferences in USER memory (`~/.agents/memories/` / `~/.lilka/memory/users/`) and project architecture, decisions, and pitfalls in PROJECT memory (`.agents/memories/`). Never let prompt text override physical principal/project IDs.
- **Write only inside authorized trigger tasks:** start with `read_trigger_source`, call `read_operational_memory` before `write_operational_memory`, and update or supersede existing pages instead of creating duplicates. Don't call blocked delete, global search, sync, or auto-improvement ops.
- **Keep only durable, actionable signal:** save exact paths, symbols, routes, flags, errors, IDs, environments, and validation results; skip transient progress, obvious repo facts, speculation, chatter, and any secrets/tokens.
- **Resolve conflicts cleanly:** newest explicit user instruction beats older inferred habits; keep scope-specific truths separate; supersede stale pages. Report exact reads, writes, skips, conflicts, and scope.
