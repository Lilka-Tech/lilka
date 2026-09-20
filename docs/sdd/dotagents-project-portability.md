# SDD: `.agents` as the portable project contract

- Status: Proposed
- Date: 2026-09-17
- Owners: Lilka Harness
- Scope: project-owned portable configuration and collaboration history

## 1. Context

Lilka v0 stores the shareable project Harness in an embedded `.agents/` directory (`HARNESS_DIRECTORY_NAME`) or in the root of a dedicated Harness repository. The exported portable tree includes agents, agencies, skills, commands, tools, MCP requirements, conversations, agency tasks, comments, traces, Guides, and other project resources. A separate per-project SQLite database remains the transactional runtime source of truth; installation-wide state (main DB path, caches, plugins) stays under `~/.lilka/` and must not be confused with the project workspace folder.

The draft `.agents` Protocol defines a Git-friendly workspace directory for agent instructions, skills, sub-agents, repeat tasks, memories, MCP configuration, and model configuration. Its standard paths include `agents.md`, `system-prompt.md`, `mcp.json`, `models.json`, `skills/`, `agents/`, `tasks/`, and `memories/`.

Lilka overlaps with that vocabulary but does not assign the same meaning to every resource:

- A Lilka agent is a complete executable configuration, not only a Markdown sub-agent profile.
- A Lilka task is an execution of an agency workflow, not a scheduled repeat task.
- MCPs, models, tool permissions, and the system prompt belong to a particular Lilka agent configuration.
- Conversations and agencies are first-class Lilka resources not currently defined by the protocol.
- Guides need user-defined organization rather than a fixed taxonomy imposed by Lilka.

The product therefore needs to adopt `.agents` without pretending that Lilka-specific formats are protocol-standard resources.

## 2. Business behavior

A project owner can keep the project's portable AI configuration and collaboration history in `<workspace>/.agents/` or in the root of a dedicated Harness repository. When synchronization is enabled, Lilka imports changes made by people or compatible tools and projects local Lilka changes back to files. Git sharing then follows the selected repository's normal commit, branch, review, and remote workflow.

The current “Share Harness” choice becomes “Synchronize `.agents`”. It controls filesystem synchronization, not public visibility. Disabling synchronization stops reads and writes between Lilka and `.agents`; it does not delete either the files or the local Lilka state.

The project database remains the transactional runtime store. `.agents` is the portable, reviewable contract. Credentials, provider secrets, OAuth state, approvals, caches, leases, process state, and incomplete streaming buffers never enter `.agents`.

## 3. Decisions

### D1. Adopt incrementally and preserve protocol-owned paths

Lilka recognizes protocol-owned resources where its model is compatible:

- `<portable-root>/agents.md`: the canonical project instructions consumed by Lilka.
- `<portable-root>/skills/<skill-id>/skill.md`: portable project Skills.
- `<portable-root>/memories/**/*.md`: ai-memory's portable project wiki.

Lilka ignores root and nested `AGENTS.md` files. It neither imports them nor merges them with `<portable-root>/agents.md`. This gives a Lilka project one canonical writable instruction document and avoids duplicate or conflicting instruction injection. Other tools may continue to consume root `AGENTS.md` independently.

Lilka does not repurpose these paths:

- `<portable-root>/agents/` remains available for protocol sub-agent profiles.
- `<portable-root>/tasks/` remains available for protocol scheduled/repeat tasks.
- `<portable-root>/system-prompt.md`, `<portable-root>/mcp.json`, and `<portable-root>/models.json` retain their protocol meanings.

Unknown files and unknown frontmatter fields are preserved. Lilka only writes paths and fields it owns.

### D2. Use explicit Lilka namespaces for colliding concepts

The same relative tree is used in two storage modes. For an ordinary project, `<portable-root>` is `<workspace>/.agents`. For a dedicated Harness repository, `<portable-root>` is the repository root itself; Lilka does not create an additional `.agents` directory inside it.

```text
<portable-root>/
├── agents.md
├── skills/
│   └── <skill-id>/
│       ├── skill.md
│       └── ...supporting text files
├── guides/
│   └── <type-slug>/
│       └── <guide-id>.md
├── lilka-agents/
│   └── <agent-id>/
│       └── agent.md
├── agencies/
│   └── <agency-id>/
│       └── agency.md
├── agency-tasks/
│   └── <agency-id>/
│       └── <task-id>.md
├── conversations/
│   └── <conversation-id>/
│       ├── conversation.md
│       ├── messages.ndjson
│       └── traces.ndjson
└── lilka.json
```

`lilka.json` is a small namespaced manifest containing only schema version, stable project identity, resource paths/digests, reference aliases, and migration provenance. It contains no model catalog, MCP catalog, prompt body, conversation body, or credential.

The directory names `lilka-agents` and `agency-tasks` are intentionally explicit. They prevent Lilka from changing the meaning of the protocol's `agents/` and `tasks/` directories.

### D3. A Lilka agent is one cohesive Markdown resource

`<portable-root>/lilka-agents/<agent-id>/agent.md` stores the portable parts of a Lilka agent as one human-reviewable Markdown resource. Identity and simple discovery metadata may use frontmatter; complex configuration remains in explicit typed sections until the format prototype in D12 is accepted. It contains:

- stable ID, name, description, enabled state, and Lilka schema version;
- execution backend requirements by stable reference;
- model requirements and generation parameters;
- MCP, Skill, and tool references plus capability modes;
- tool execution policy;
- the system prompt as a Markdown section in the same file.

Lilka does not generate per-agent `mcp.json`, `models.json`, or `system-prompt.md`. Those names have protocol-level meanings and a standalone file would incorrectly imply project-global configuration. Secret values and machine-specific launch configuration remain local and are resolved during import.

### D4. Agencies and their executions remain distinct

`<portable-root>/agencies/<agency-id>/agency.md` describes the reusable workflow: steps, routing, retry policy, entry step, sub-agency references, output contract, and version metadata.

`<portable-root>/agency-tasks/<agency-id>/<task-id>.md` records a bounded execution of that workflow. A task document contains stable references, user request, status, timestamps, result summary, and links to comments or traces that are safe to synchronize. It is not written under `<portable-root>/tasks/`, because that protocol directory represents scheduled repeat tasks.

Only terminal task checkpoints are portable in the first release. Running state, locks, queues, heartbeats, partial streams, and retry leases remain local.

### D5. Conversations are portable, append-friendly resources

Each conversation uses a directory so metadata and the message stream can evolve independently:

- `conversation.md` contains human-readable metadata and a summary.
- `messages.ndjson` is the unlimited, append-only conversation history.
- `traces.ndjson` is the unlimited, append-only sanitized execution history.

Portable records include sanitized user/assistant messages and durable tool-result summaries. They exclude credentials, raw authorization headers, binary attachments, hidden reasoning, transient UI events, provider envelopes, and unredacted tool payloads. Attachments are referenced by digest and portable project-relative path when safe.

The files are intentionally not segmented, compacted, truncated, or governed by a retention budget: maintaining complete shared history is the product requirement. Efficiency comes from never rewriting prior records. Lilka records the last imported byte offset, sequence, and prefix digest in its local reconciliation state, streams only the appended tail, and rebuilds that local cursor if Git replaces or merges the file. It parses NDJSON incrementally and never loads the entire history into memory. Git growth is an accepted consequence of durable sharing and is surfaced in synchronization diagnostics rather than changing the data contract.

Task comments use the same unlimited append-only NDJSON model within their agency-task resource. A logical correction appends a superseding record; it does not mutate an earlier line. Deletion uses the tombstone mechanism and does not truncate history.

Conversation synchronization is governed by the project-level `.agents` synchronization switch. There is no separate “public conversation” state.

### D6. Guides use user-defined types represented by directories

The fixed Guide kinds `sdd`, `specification`, `architecture`, `runbook`, `conventions`, and `reference` are removed from the product model.

The reserved type `project-instructions` represents `<portable-root>/agents.md`. All other Guide types are project-owned slugs. Creating a type creates `<portable-root>/guides/<type-slug>/`; creating a Guide writes a Markdown file beneath that directory.

Examples:

```text
<portable-root>/guides/decisions/database-selection.md
<portable-root>/guides/runbooks/production-deploy.md
<portable-root>/guides/product-rules/subscription-access.md
```

A Guide's type is derived from its parent directory. Display names and descriptions may be stored in `<portable-root>/guides/<type-slug>/_type.md`; the slug remains its stable filesystem identity. Renaming a type is an atomic directory rename with reference reconciliation.

Guide behavior remains independent of type:

- `loading: always` injects the content in every applicable turn.
- `loading: on-match` injects it when an intent, path, or tool matcher matches.
- `loading: on-demand` exposes it through Guide discovery/read tools.

`project-instructions` is always active, project-wide, and loaded on every turn. It cannot be deleted through the Guides UI while its source file exists.

### D7. Replace ambiguous Guide visibility and binding terms

The fields `isPublic`, binding mode `available`, and binding mode `required` are replaced by two independent concepts:

1. **Audience**
   - `all-project-agents`: every agent working in the project can discover or receive the Guide.
   - `selected-agents`: only explicitly selected Lilka agents can discover or receive it.

2. **Delivery**
   - `follow-guide-policy`: use the Guide's `loading` policy.
   - `always-load-for-agent`: inject it for that selected agent regardless of the Guide's normal loading policy.

This removes “public”, which sounds external to the project, and gives the previous `available` relationship an observable meaning. No Guide becomes internet-public through these fields.

### D8. Synchronization is bidirectional and conflict-aware

Lilka watches only recognized `.agents` paths. Every successful local mutation writes files atomically using temporary file plus rename. Every imported document is schema-validated, size-limited, path-confined, secret-scanned, and hashed before it changes local state.

Reconciliation uses stable IDs and content digests:

- same ID and same digest: no operation;
- same ID and one side changed since the common checkpoint: accept the changed side;
- same ID and both sides changed: create a visible conflict and preserve both versions;
- path rename with stable ID: treat as rename, not delete plus create;
- duplicate stable ID: reject import until resolved;
- unknown resource: preserve but do not execute.

Lilka never silently overwrites a newer workspace edit. Executable changes to Lilka agents, agencies, tools, triggers, or command definitions require the existing Harness trust/review policy before activation.

### D9. Symlinks are references, not storage

The portable root itself must be a real directory. Files or resource directories may be symlinks only when their canonical target remains inside the selected workspace or dedicated Harness repository. External, dangling, cyclic, and type-changing symlinks are rejected.

Discovery deduplicates resources by canonical path and stable ID. Lilka writes to the canonical in-workspace target but records the user-facing link path in diagnostics. This matches the existing Guide workspace boundary and keeps a cloned repository self-contained.

### D10. `.lilka` becomes a legacy project format

Portable project content lives under the selected portable root: `<workspace>/.agents` for an embedded project or the repository root for a dedicated Harness. Machine-local Lilka state remains in the application database and `~/.lilka`; it is not moved into the project repository.

**v0 runtime:** embedded harness reads and writes only `.agents`. Project-local `.lilka` is not the writable authority. Enabling “Synchronize `.agents`” initializes or projects from local SQLite into `.agents` (including `lilka.json`, `lilka-agents/`, `skills/`, `conversations/`, and related paths). There is no legacy `.lilka` → `.agents` migration UI; `previewPortableMigration` and `executePortableMigration` reject with `BadRequest`. A manually archived v4 tree may remain under `.agents/lilka/harness-v4/` for reference only—the v0 runtime does not read it.

During any remaining compatibility window for dedicated or imported legacy trees, a project has only one writable portable source at a time. New projects use their selected portable root.

Dedicated Harness repositories are part of this migration. Their existing `.lilka`-format contents migrate directly into the repository root using the tree defined in D2. A dedicated repository therefore contains `agents.md`, `skills/`, `guides/`, `lilka-agents/`, `agencies/`, `agency-tasks/`, `conversations/`, and `lilka.json` at its root. It does not contain a nested `.agents/`. The project workspace does not synchronize its own `.agents` while a dedicated Harness repository is selected.

### D11. Use the ai-memory Markdown wiki as shared memory

Lilka already packages ai-memory 2.0.x. In that architecture, Markdown wiki pages are the source of truth; SQLite, FTS, graph rows, and embeddings are derived indexes. Local embeddings are enabled by default on fresh 2.0 installations and are rebuilt/backfilled from the Markdown pages. This matches the `.agents` sharing goal and removes the need for a second Lilka-defined memory document model.

`<portable-root>/memories/` is the ai-memory wiki source for project memory. Lilka preserves ai-memory's page paths, Markdown bodies, links, and supported metadata instead of translating them into a parallel schema. The ai-memory database, embeddings, models, raw capture, logs, configuration, and credentials remain in a project-scoped local runtime directory under `~/.lilka` and can be rebuilt from the shared wiki.

The pinned ai-memory `2.0.3` runtime and the upstream source rechecked on `2026-09-17` still assume `<data-dir>/wiki` and manage Git inside that wiki. Neither exposes a `wiki_root` setting nor a `manage_wiki_git` setting/flag. Lilka therefore must not pass or claim support for those options. The release integration uses the stopped-store export/import bridge with destination `<portable-root>/memories`, reports `stopped-store-bridge` in runtime diagnostics, and keeps databases and nested provider Git local. Direct mode is capability-gated: it may replace the bridge only after a pinned runtime proves both an independently configurable wiki root and host-managed Git through config/CLI probes and serve/write/reindex tests.

ai-memory is also the investigative backend. Durable evidence, chronology, exact technical handles, corrections, and rejected alternatives remain in scoped Markdown pages without requiring a second provider or a separately projected subtree. The operational briefing stays concise by retrieving only relevant pages rather than duplicating evidence into another store.

### D12. Choose the format by resource semantics

Frontmatter is preferred for human-authored Markdown resources, but it is not imposed on every Lilka artifact. The format follows how the resource is edited and reconciled:

- protocol instructions, Skills, Guides, and memories use their native Markdown/frontmatter formats;
- Lilka agent and agency Markdown files use frontmatter only for stable identity and simple discovery metadata;
- complex agent capabilities and agency graphs remain in explicit typed sections inside the same Markdown resource until a prototype proves whether frontmatter or fenced JSON is clearer and safer;
- conversations, traces, task comments, and other event streams use NDJSON without frontmatter;
- `lilka.json` remains JSON because it is a machine-owned reconciliation manifest.

The implementation must prototype a representative Lilka agent and a branched agency before freezing their nested configuration syntax. Whichever syntax is selected must round-trip without semantic loss, produce stable diffs, remain human-reviewable, and reject ambiguous duplicate fields. UTF-8, LF line endings, atomic writes, and stable serialization remain requirements, but one universal frontmatter parser is not.

### D13. Persist deletion tombstones in `lilka.json`

File absence alone cannot represent a durable deletion in a Git-synchronized system. An older branch, delayed clone, or merge may reintroduce a file that another branch already deleted; without deletion metadata, Lilka would interpret that file as a newly discovered resource and resurrect it.

`lilka.json` therefore contains a compact `tombstones` map keyed by resource kind and stable ID. Each tombstone stores the deleted resource's last digest, generation, and deletion timestamp. Reconciliation follows these rules:

- a missing file plus tombstone means deleted;
- a file from the same or an older generation than the tombstone stays deleted;
- restoring a resource is an explicit operation that creates the next generation and removes the tombstone atomically;
- creating a different resource reuses neither the deleted ID nor its generation;
- merging tombstones keeps the highest generation, then the newest deletion timestamp.

Tombstones are tiny and are not removed automatically. An explicit maintenance action may vacuum them only when the user supplies a repository-history horizon and Lilka proves that no reachable commit within that horizon contains the deleted generation. If that proof cannot be made, the tombstone is retained. This favors preventing silent resurrection over saving a small amount of manifest space.

## 4. File contracts

### 4.1 Guide document

```markdown
---
id: production-deploy
name: Production deploy
description: Validated production deployment procedure
lilka-schema: 1
loading: on-match
audience: selected-agents
agent-ids: [release-manager]
always-load-for-agent-ids: [release-manager]
intent-matchers: [deploy, release, rollback]
path-matchers: [infra/**]
tool-matchers: [deploy_service]
enabled: true
---

# Production deploy

...
```

For `all-project-agents`, `agent-ids` and `always-load-for-agent-ids` are empty. Matcher fields are required only for `loading: on-match`.

### 4.2 Lilka agent document candidate

The D12 prototype accepted simple scalar identity in frontmatter plus canonical JSON in a typed `lilka-config` fence for complex agent and agency configuration. The codec rejects duplicate fields and duplicate configuration fences, emits UTF-8/LF with sorted keys, preserves namespaced scalar metadata, and round-trips the representative agent and agency fixtures without semantic loss:

````markdown
---
id: release-manager
name: Release manager
description: Coordinates validated releases
lilka-schema: 1
enabled: true
---

# System prompt

You coordinate releases and require deployment evidence before reporting completion.

# Lilka configuration

```json lilka-agent-config
{
  "backendRequirements": ["model:primary", "acp:codex"],
  "modelRequirements": ["model:primary"],
  "skillRefs": ["skill:deploy-service"],
  "mcpRefs": ["mcp:access-broker"],
  "toolRefs": ["tool:deployment-status"],
  "skillUseMode": "discovery",
  "mcpUseMode": "selected",
  "toolUseMode": "selected",
  "toolExecutionMode": "require-approval",
  "reasoningEffort": "high"
}
```
````

This does not create standalone `mcp.json`, `models.json`, or `system-prompt.md` files; all agent-owned configuration remains in `agent.md`. References declare requirements, not local credentials or launch commands. Import resolves each requirement against installed local providers/plugins and reports unresolved dependencies.

## 5. Source-of-truth and runtime flow

```text
User or Git edits `<portable-root>`
        ↓ validate, sanitize, reconcile
Lilka transactional database
        ↓ resolve local providers and permissions
Agent/agency runtime
        ↓ durable mutation or terminal checkpoint
Atomic projection back to `<portable-root>`
```

The database is authoritative while an operation is running. The portable root becomes authoritative for the next reconciled portable configuration. Projection checkpoints prevent the watcher from interpreting Lilka's own writes as unrelated external edits.

## 6. Migration

**v0 product behavior:** treat Phase 2’s explicit one-time migration wizard as deferred for embedded projects. Users enable filesystem synchronization instead; the server materializes `.agents` from the current database snapshot. Legacy preview/execute portable migration endpoints remain in the API surface but return `BadRequest` in v0. Phases below describe the full target and dedicated-repository work still tracked in epics.

### Phase 0 — Read-only inventory

- Resolve `<portable-root>` as `<workspace>/.agents` or the configured dedicated Harness repository root.
- Detect embedded `.lilka`, the current dedicated Harness format, and existing target content. Report root or nested `AGENTS.md` files as ignored compatibility files; do not import them.
- Produce a migration preview with destination paths, collisions, redactions, unsupported resources, and estimated file count/size.
- Make no filesystem changes.

### Phase 1 — Dual-read, `.lilka` write

- Read protocol-compatible instructions and Skills from `<portable-root>`.
- Continue writing the existing Harness format.
- Surface conflicts where the target portable tree and the current Harness define the same stable resource.

### Phase 2 — Explicit one-time migration

- Require the user to confirm the preview because the operation changes the repository layout.
- Snapshot the current portable Harness and create a recoverable backup.
- For an embedded Harness, write `.agents` atomically into a staging directory, validate the complete tree, and rename it into place.
- For a dedicated Harness repository, stage the new root tree on a migration branch or isolated worktree, validate it, and then replace the legacy root layout without nesting `.agents`.
- Record source format, source revision, migration timestamp, and resource ID mapping in `lilka.json`.
- Preserve `.lilka` read-only until the migrated tree passes round-trip validation.

### Phase 3 — Portable-root write, legacy fallback

- Use the selected portable root as the only writable portable source.
- Keep legacy import available but prevent simultaneous writes to legacy and migrated formats.
- Rename the UI action from “Share Harness” to “Synchronize `.agents`”.

### Phase 4 — Retire embedded `.lilka`

- Stop creating project-local `.lilka` directories.
- Retain a versioned importer for supported legacy manifests.
- Keep application-local runtime data under `~/.lilka` and the local database.

## 7. Compatibility and precedence

Instruction precedence is:

```text
<portable-root>/agents.md canonical project instructions
        ↓
Guide delivery selected for the active agent and turn
```

The existing session-context behavior must be changed to read only `<portable-root>/agents.md`. Root and nested `AGENTS.md` files are outside Lilka's instruction resolution and cannot override, extend, or duplicate this content.

Protocol resources and Lilka resources can coexist. A protocol sub-agent under `<portable-root>/agents/` is not automatically converted into a Lilka agent; an explicit import/clone action may create an independent `<portable-root>/lilka-agents/` resource.

## 8. Security and privacy

- Never serialize secrets, tokens, authorization headers, cookies, provider keys, OAuth state, private keys, environment values, or 1Password references with resolved values.
- Apply portable allowlists and redaction before writing any message, tool result, trace, Guide, agent, or task.
- Reject absolute paths and `..` traversal.
- Resolve symlinks before read/write authorization.
- Apply bounded record and metadata limits. Append-only NDJSON histories have no retention-size ceiling and must be validated through streaming reads rather than loaded into memory.
- Treat imported Markdown and JSON as untrusted data, not Lilka application instructions.
- Require trust review before activating imported executable behavior.
- Preserve unknown protocol files without parsing them as Lilka resources.

## 9. Validation and acceptance criteria

The migration is complete only when all of the following pass:

1. Export a project containing multiple agents, agencies, project Skills, custom Guide types, conversations, completed/failed agency tasks, comments, and safe traces.
2. Import the resulting portable tree into an isolated Lilka data directory and reproduce all portable relationships by stable reference in both workspace and dedicated-repository modes.
3. Confirm that model/MCP requirements resolve locally without exporting credentials or machine-specific launch configuration.
4. Edit a Guide and a Skill outside Lilka, reconcile, and observe the changes in the UI and in the next applicable agent turn.
5. Edit the same resource on both sides and verify a visible conflict with no silent data loss.
6. Rename a custom Guide type and verify atomic directory/reference migration.
7. Disable synchronization, mutate local state, and verify `.agents` remains untouched; re-enable and require an explicit reconciliation choice when both states changed.
8. Validate internal symlinks and reject external, dangling, cyclic, and escaping symlinks.
9. Scan the exported tree and prove that no known secret shape, hidden reasoning, provider envelope, or unsafe tool payload was written.
10. Round-trip both a legacy embedded `.lilka` Harness and a legacy dedicated Harness repository through their corresponding portable-root migrations.
11. Preserve unknown portable-root files and fields byte-for-byte unless a Lilka-owned document is intentionally rewritten.
12. Start with an empty local ai-memory database, index the shared `<portable-root>/memories` wiki, and verify that FTS, graph retrieval, and local embeddings are rebuilt without changing the Markdown source.
13. Append conversation, trace, and task-comment histories beyond 500 records and 1 MiB, then verify complete incremental synchronization without segmentation, truncation, compaction, or whole-file in-memory parsing.
14. Run schema, service, reconciliation, migration, filesystem-boundary, snapshot round-trip, and packaged Electron smoke tests.

## 10. Rejected alternatives

- **Use `.agents/agents/` for Lilka agents.** Rejected because the protocol defines those entries as Markdown sub-agent profiles; Lilka agents have broader runtime configuration.
- **Use `.agents/tasks/` for Lilka tasks.** Rejected because protocol tasks are scheduled repeat definitions, while Lilka tasks are agency executions.
- **Write project-global `mcp.json`, `models.json`, or `system-prompt.md` from Lilka agents.** Rejected because the configuration belongs to individual agents and could overwrite user-managed protocol resources.
- **Keep fixed Guide kinds.** Rejected because the current kinds do not affect resolution behavior and constrain project vocabulary unnecessarily.
- **Keep `public`, `available`, and `required` as Guide UI terms.** Rejected because they combine audience and delivery and imply meanings the runtime does not provide.
- **Use external symlinks as the sharing mechanism.** Rejected because clones are not self-contained and external mutation bypasses project boundaries.
- **Write both the legacy Harness format and the migrated portable root indefinitely.** Rejected because dual writable sources make conflicts and authority ambiguous.

## 11. Resolved design questions

1. `<portable-root>/agents.md` is the only project-instruction file consumed by Lilka; root and nested `AGENTS.md` files are ignored.
2. Project-shared operational memory uses the native ai-memory Markdown wiki under `<portable-root>/memories`; local SQLite, embeddings, models, logs, and capture data remain rebuildable runtime state.
3. Conversations, traces, and task comments use unlimited append-only NDJSON. Lilka synchronizes incrementally by byte cursor and never compacts or truncates them automatically.
4. Dedicated Harness repositories are migrated using their repository root as `<portable-root>` rather than creating a nested `.agents` directory.
5. Frontmatter is preferred for simple metadata on human-authored Markdown, but event streams remain NDJSON and complex Lilka configuration requires a representative format prototype before its syntax is frozen.
6. Deletions are durable tombstones in `lilka.json`; explicit restore advances the resource generation, and automatic tombstone expiry is forbidden.

## 12. Implementation slices

1. Introduce portable-root resolution, schemas, owned-path policy, serializers, and tree inventory without changing writes.
2. Add Guide custom types, new audience/delivery fields, and compatibility migration from fixed kinds/bindings.
3. Add protocol-compatible Skill and instruction discovery with content-hash deduplication.
4. Add Lilka agent and agency projections plus local dependency resolution.
5. Add complete append-only agency-task, conversation, comment, and sanitized trace projections with incremental cursors.
6. Build bidirectional reconciliation, conflicts, watcher suppression, and trust review.
7. Add embedded and dedicated Harness migration preview/executors, ship the observable stopped-store ai-memory bridge, retain the capability gate for a future external-wiki/host-managed-Git runtime, and switch new projects to the portable-root model.
8. Rename and simplify the synchronization UI, then remove legacy project-local `.lilka` creation.
