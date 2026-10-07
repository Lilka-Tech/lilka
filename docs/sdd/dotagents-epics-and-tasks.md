# Technical refinement: `.agents` portability epics and tasks

- Status: Proposed
- Memory decision updated 2026-10-04: ai-memory tasks below are historical and superseded by [native-memory-migration-plan.md](native-memory-migration-plan.md).
- Date: 2026-09-17
- Source SDD: [`dotagents-project-portability.md`](./dotagents-project-portability.md)
- Delivery shape: 3 epics, ordered by dependency
- Scope: migration from the current `.lilka` Harness projection to the portable-root model

## 1. Outcome and delivery strategy

Today (v0), Lilka keeps transactional state in per-project SQLite and projects the portable Harness into `<workspace>/.agents` (`HARNESS_DIRECTORY_NAME`) or the root of a dedicated Harness repository. The v0 tree uses `lilka.json` and Lilka-owned Markdown/NDJSON paths; legacy v4 layouts used `manifest.yaml`, resource snapshots, and event JSON under `.lilka`. Project instructions are discovered from root `AGENTS.md`; Guides have fixed kinds and ambiguous visibility/binding fields; project memory runtime data lives below `.lilka/memory`; conversations, tasks, comments, and traces are serialized through the Harness snapshot/event model.

The target has one portable-root abstraction:

- embedded mode: `<workspace>/.agents`;
- dedicated mode: the root of the dedicated Harness repository.

Both modes expose the same resource tree, use the database as the transactional runtime store, synchronize bidirectionally, preserve unknown protocol content, and keep secrets and machine-local state outside the portable root. The implementation must reach that target without making `.lilka` and the new tree simultaneous writable authorities.

The delivery order is intentional:

1. **Epic 1 — Portable-root foundation and migration:** establish paths, formats, security, manifest, tombstones, reconciliation, migration, and the synchronization control plane.
2. **Epic 2 — Portable configuration and knowledge:** move instructions, Skills, Guides, Lilka agents, agencies, and shared memory onto that foundation.
3. **Epic 3 — Durable collaboration history and cutover:** project unlimited conversation/task/trace history efficiently, complete compatibility surfaces, and retire project-local `.lilka` creation.

An epic can begin discovery before its predecessor is complete, but it cannot activate writes until its declared dependencies are satisfied.

## 2. Cross-cutting engineering rules

These constraints apply to every task:

- Resolve all paths through one portable-root service; feature code must not concatenate `.agents`, `.lilka`, or dedicated-repository paths independently.
- Use stable resource IDs and content digests. A path is presentation and location, not identity.
- Treat imported files as untrusted data. Validate schema, containment, canonical path, symlink policy, encoding, record size, and secret policy before persistence or activation.
- Preserve unknown files and unknown namespaced metadata. Lilka writes only owned paths and fields.
- Use atomic file replacement for mutable documents and append-only writes for NDJSON journals.
- Do not serialize credentials, resolved secret values, OAuth state, approval state, process state, locks, leases, caches, partial streams, hidden reasoning, or raw unsafe tool payloads.
- Executable imports remain subject to Harness trust review before activation.
- Keep existing public APIs compatible until the migration phase explicitly removes or versions them.
- Every migration is previewable, restartable, idempotent, and recoverable from a pre-migration backup.

## 3. Epic 1 — Portable-root foundation and migration

### Objective

Replace the assumption that “Harness root” means `.lilka` with a storage-neutral portable root and make it safe to migrate, reconcile, disable, re-enable, and recover before any domain resource adopts the new layout.

### Current state (v0 shipped)

- `HARNESS_DIRECTORY_NAME` is `.agents` (`harness-git.schema.ts`).
- `HarnessLocationResolver` / `PortableRootResolver` resolve embedded projects to `<workspace>/.agents` and dedicated projects to `harnessRepositoryPath`.
- Enabling “Synchronize `.agents`” calls `initialize` when the portable tree is not ready; there is no embedded `.lilka` → `.agents` migration UI.
- `previewPortableMigration` and `executePortableMigration` reject with `BadRequest` in v0.
- Installation data (SQLite default path, caches, plugins) remains under `~/.lilka/`, separate from the project’s `.agents/` tree.
- `HarnessFilesystemStore`, manifest parsing, snapshot build/apply, event journaling, Git status, cloud bundles, and UI sharing are coupled to the current Harness layout.
- `harnessSharingEnabled` communicates sharing rather than filesystem synchronization.
- Reconciliation compares snapshots/events, but there is no portable-root ownership map, generation-aware deletion ledger, or generic external-edit checkpoint.
- Legacy embedded `.lilka` and dedicated v4 layouts may still exist in older checkouts; v0 embedded runtime does not write them. Dedicated repository placement rules unchanged.

### Target state

- One `PortableRootResolver` returns mode, canonical root, owning repository boundary, format version, and legacy source.
- `lilka.json` is the machine-owned manifest for identity, paths/digests, aliases, migration provenance, reconciliation checkpoints, and tombstones.
- Embedded and dedicated modes use the same relative tree.
- Synchronization can be enabled or disabled without deleting either side.
- Filesystem reconciliation is bidirectional, conflict-aware, and safe against path/symlink escapes.
- Existing Harnesses migrate through preview and validation; only one source is writable at a time.

### E1-T1 — Introduce the portable-root domain model

**Change**

- Add `PortableRootMode = workspace | dedicated` and a resolved value containing canonical root, repository root, project root, ownership boundary, legacy root, and migration state.
- Embedded resolution becomes `<workspace>/.agents`; dedicated resolution remains `harnessRepositoryPath` itself.
- Replace direct `HARNESS_DIRECTORY_NAME` use in Harness application services with the resolver.
- Keep a legacy resolver used only by migration/import code.

**Likely touchpoints**

- `harness-location-resolver.service.ts`
- `harness-repository-policy.service.ts`
- `project-harness-workspace-transition.service.ts`
- `project.entity.ts` and project DTOs/migrations
- Git overview/status and cloud bundle services

**Acceptance**

- The same project cannot resolve both workspace and dedicated writable roots.
- Dedicated roots are never nested below the project workspace.
- Root, home, escaping, missing, and symlinked portable roots are rejected.
- Unit tests cover macOS/Linux path normalization and case/canonical-path aliases.

**Dependencies:** none.

### E1-T2 — Prototype and freeze portable document formats

**Change**

- Build representative fixtures for a configured Lilka agent, a branched/retrying agency, a Guide, a terminal agency task, a conversation, and a memory page.
- Compare simple frontmatter, typed Markdown sections, and fenced JSON for complex nested configuration.
- Freeze schemas only after lossless parse → serialize → parse equivalence and readable diff review.
- Define canonical UTF-8/LF output, key ordering, duplicate-field rejection, unknown namespaced-field preservation, and schema versioning.
- Record the accepted format back into the SDD and replace its candidate examples.

**Acceptance**

- Agent and agency fixtures preserve all current portable fields and references.
- No per-agent `mcp.json`, `models.json`, or `system-prompt.md` is introduced.
- Event streams remain NDJSON without frontmatter.
- Golden-file tests prove deterministic output and semantic round-trip.

**Dependencies:** E1-T1 for path vocabulary only; can otherwise run in parallel.

### E1-T3 — Define owned paths and secure filesystem operations

**Change**

- Create an owned-path registry for every Lilka-managed directory and file.
- Add confined read, atomic replace, append, rename, list, and stat operations rooted at the resolved portable boundary.
- Preserve unknown files and fields during scans and rewrites.
- Enforce internal-only symlinks, canonical deduplication, no root symlink, no traversal, bounded metadata/record sizes, UTF-8 validation, and safe file modes.
- Reuse the native Harness filesystem boundary where possible rather than duplicating security logic.

**Acceptance**

- External, dangling, cyclic, and type-changing symlinks fail before data access.
- Internal symlinks resolve once and deduplicate by canonical path plus stable ID.
- Unknown protocol paths survive a complete synchronize/export/import cycle unchanged.
- Fault-injection tests prove interrupted writes leave either the old or new complete document.

**Dependencies:** E1-T1 and the format boundaries from E1-T2.

### E1-T4 — Add `lilka.json`, generations, and tombstones

**Change**

- Define a strict, versioned `lilka.json` schema containing project identity, path/digest index, aliases, migration provenance, reconciliation checkpoint, and tombstones.
- Add a monotonically increasing resource generation.
- On deletion, atomically remove the active resource reference and add `{ kind, id, generation, lastDigest, deletedAt }`.
- Explicit restore advances generation and removes the tombstone in the same transaction/projection.
- Merge tombstones by generation and then deletion timestamp.
- Add an explicit conservative vacuum operation; never expire tombstones automatically.

**Acceptance**

- An older branch/file cannot resurrect a deleted resource.
- Explicit restore succeeds with a new generation.
- Duplicate IDs and stale generations are rejected with actionable diagnostics.
- Tombstone merge tests cover divergent branches, rename/delete, delete/restore, and repeated import.

**Dependencies:** E1-T2 and E1-T3.

### E1-T5 — Build generic bidirectional reconciliation

**Change**

- Store the last reconciled database revision and file digest per resource.
- Classify each resource as unchanged, local-only change, filesystem-only change, concurrent change, rename, delete, restore, duplicate, unavailable, or unknown.
- Apply one-sided changes automatically and create a visible conflict for concurrent changes.
- Preserve both conflict candidates and block execution when the conflicting resource is executable.
- Suppress watcher echoes from Lilka's own writes using projection checkpoints rather than time-based debounce alone.
- Make reconcile restartable and idempotent.

**Acceptance**

- A full truth table test covers all classifications.
- No newer workspace edit is silently overwritten.
- Replaying the same reconciliation produces no additional database or filesystem mutations.
- A process crash between database commit and projection converges on restart without data loss.

**Dependencies:** E1-T3 and E1-T4.

### E1-T6 — Implement migration preview and executors

**Change**

- Inventory current embedded `.lilka`, current dedicated Harness roots, existing target files, resource counts, unsafe values, collisions, and unsupported resources.
- Produce a read-only preview containing exact source/destination mapping, redactions, conflicts, ignored root/nested `AGENTS.md`, and estimated bytes/files.
- Embedded migration stages and validates `<workspace>/.agents` before rename/adoption.
- Dedicated migration runs in an isolated worktree or migration branch and writes the new tree directly at repository root.
- Create a recoverable backup and record provenance/ID mappings in `lilka.json`.
- Keep the legacy source read-only until round-trip validation succeeds; never write both formats.

**Acceptance**

- Preview performs no writes (v0: embedded preview/execute procedures reject; sync toggle performs initialization instead).
- Re-running an interrupted migration resumes or safely rolls back.
- Migrated snapshot equivalence covers every portable relationship.
- Failure leaves the legacy Harness usable and the target either absent or marked incomplete.

**Dependencies:** E1-T1 through E1-T5.

### E1-T7 — Replace “Share Harness” with synchronization controls

**Change**

- Rename the product concept to “Synchronize `.agents`” for workspace mode and “Synchronize Harness repository” for dedicated mode.
- Expose portable-root location, mode, last successful reconcile, pending local/filesystem changes, conflicts, migration requirement, and sync errors.
- Disabling synchronization stops watcher/import/projection activity without deleting files or database state.
- Re-enabling performs a preview when both sides changed while disabled.
- Keep Git commit/push actions separate from filesystem synchronization.

**Acceptance**

- UI text never implies internet/public visibility.
- Disable → mutate both sides → enable requires conflict-aware reconciliation.
- Dedicated mode clearly shows that resources live at repository root.

**Dependencies:** E1-T5 and E1-T6.

### E1-T8 — Foundation validation gate

**Validation suite**

- Schema and golden serialization tests.
- Filesystem containment, symlink, atomicity, and unknown-file preservation tests.
- Reconciliation truth table, crash recovery, and idempotency tests.
- Embedded and dedicated legacy migration integration tests.
- Git branch conflict and tombstone resurrection tests.
- Packaged Electron smoke covering preview, migration, disable/re-enable, and conflict UI.

**Exit criterion**

Epic 2 may activate portable writes only after this gate passes. Until then, new services can read/prototype but the current Harness remains authoritative.

## 4. Epic 2 — Portable configuration and knowledge

### Objective

Move the resources that determine agent behavior and durable project knowledge into human-reviewable portable files, while preserving runtime resolution, ownership, trust, and current behavior.

### Current state

- Root `AGENTS.md` is auto-created as a protected Guide and is also read by session-context behavior.
- Project Skills are database entities with multi-file content and snapshot projection.
- Guides use seven fixed kinds, `managed | workspace-file` sources, `isPublic`, and `available | required` agent bindings.
- Lilka agents/agencies serialize through the project snapshot; agent prompt, model, MCP, Skills, tools, and execution sequence are separate fields/entities.
- Project memory uses ai-memory 2.0.3 below `.lilka/memory`; text exports are copied to `.lilka/memory/shared` because ai-memory owns a nested wiki Git repository.

### Target state

- `<portable-root>/agents.md` is the only project instruction source Lilka consumes.
- Skills use the protocol-compatible `skills/<id>/skill.md` package layout.
- Guide types are user-defined directories; delivery policy is separate from audience.
- Each Lilka agent and agency has one reviewable Markdown resource with stable references and locally resolved dependencies.
- ai-memory's Markdown wiki lives at `memories/`; indexes and embeddings remain local/rebuildable.
- Durable operational and investigative knowledge shares the scoped ai-memory wiki without duplicate provider records.

### E2-T1 — Move project instructions to `agents.md`

**Change**

- Stop `GuideService.ensureAgentsGuide` from reading root `AGENTS.md`.
- Replace the existing session-context reader with `<portable-root>/agents.md`.
- Represent it internally as the reserved, protected `project-instructions` Guide with `always`, all-project audience, and no delete while the file exists.
- Ensure it is injected once across chat, task, advisor, subagent, and ACP paths.
- Report root/nested `AGENTS.md` as ignored compatibility files without reading their content into agent context.

**Acceptance**

- Changing root `AGENTS.md` does not change Lilka runtime context.
- Changing portable `agents.md` affects the next reconciled turn exactly once.
- Missing portable `agents.md` is a visible “not configured” state, not an implicit fallback.

**Dependencies:** Epic 1 gate.

### E2-T2 — Project Skills filesystem ownership and protocol layout

**Change**

- Project-owned Skills become `skills/<skill-id>/skill.md` plus supporting text files.
- Preserve case-insensitive project uniqueness, safe relative paths, text-only initial policy, atomic folder rename, clone provenance, and historical bindings.
- Continue treating global/plugin/marketplace Skills as read-only; cloning creates an independent project-owned package.
- Reconcile external file edits and preserve unknown compatible Skill fields/files.
- Update snapshot/marketplace boundaries so portable project files are not redundantly embedded under a second source of truth.

**Acceptance**

- Create/edit/rename/delete/clone round-trips through the portable root.
- Direct filesystem edits appear in the UI and next applicable runtime.
- Path collision, case collision, unsafe file, and secret detection tests pass.

**Dependencies:** E1-T2 through E1-T5.

### E2-T3 — Replace fixed Guide kinds with project-defined types

**Change**

- Add a Guide type entity/value with stable slug, display name, description, and reserved flag.
- Derive custom type identity from `guides/<type-slug>/`; optionally use `_type.md` for display metadata.
- Reserve `project-instructions`; prevent user-created aliases that collide case-insensitively.
- Migrate existing fixed kinds into generated custom types, preserving Guide IDs and history.
- Implement atomic type-directory rename with reference reconciliation and collision preview.
- Update filters, create/edit flows, snapshots, revisions, tools, and search results.

**Acceptance**

- Users can create, rename, and remove empty custom types.
- Removing a non-empty type requires moving/deleting its Guides explicitly.
- All legacy kinds migrate without losing content, matchers, revisions, or bindings.

**Dependencies:** E1-T2 through E1-T6.

### E2-T4 — Replace Guide visibility/binding semantics

**Change**

- Replace `isPublic` with `audience = all-project-agents | selected-agents`.
- Replace `available | required` binding mode with selected-agent membership plus `alwaysLoadForAgent` override.
- Keep `loading = always | on-match | on-demand` as Guide-level delivery policy; rename `required-on-match` to `on-match` through a compatibility migration.
- Update resolver, access tools, instruction blocks, agent binding UI, snapshot schema, revisions, and migration.
- Required source failures continue to block execution only when the effective delivery requires injection.

**Acceptance**

- A resolver matrix covers every audience, loading, matcher, and per-agent override combination.
- UI contains no “public”, “available”, or “required” binding terminology.
- No Guide becomes accessible outside its project through these fields.

**Dependencies:** E2-T3.

### E2-T5 — Project Lilka agents as cohesive resources

**Change**

- Implement the accepted E1-T2 agent format at `lilka-agents/<id>/agent.md`.
- Serialize identity, description, enabled state, system prompt, backend/model requirements, generation parameters, MCP/Skill/tool references, capability modes, tool execution policy, and execution sequence.
- Resolve references locally on import and show unresolved requirements without persisting machine-specific IDs into portable content.
- Keep credentials and ACP launch configuration local.
- Apply trust review before activating external executable changes.

**Acceptance**

- Current project agents round-trip semantically through Markdown.
- A fresh clone can map installed dependencies or report each unresolved reference.
- Editing prompt/config externally produces one reviewed agent update.

**Dependencies:** E1-T2, E1-T5, E2-T2.

### E2-T6 — Agencies as cohesive workflow resources

**Change**

- Implement the accepted E1-T2 agency format at `agencies/<id>/agency.md`.
- Cover entry step, steps, routing, parallel branches, sub-agencies, retries, quality gates, output contract, version metadata, and stable agent/tool references.
- Import in two passes: declare identities, then resolve graph edges/references.
- Detect cycles or invalid terminal topology according to current runtime rules.
- Apply trust review before activating external workflow changes.

**Acceptance**

- Linear, branched, parallel, retrying, and nested agency fixtures round-trip.
- Missing references remain visible and non-executable rather than silently dropped.
- Version history retains the portable digest that produced each activated version.

**Dependencies:** E2-T5.

### E2-T7 — Integrate ai-memory with the portable wiki through a capability gate

**Change**

- Record the pinned runtime's portable-wiki capabilities explicitly. The verified `2.0.3` runtime has neither a separate `wiki_root` nor a host-managed-Git option, so do not pass unsupported flags or label it direct mode.
- Use the stopped-store export/import bridge between `<data-dir>/wiki` and `<portable-root>/memories`, with a project-scoped local data directory under `~/.lilka`.
- Preserve native ai-memory wiki paths, metadata, links, and external-edit reconciliation.
- On a fresh clone, rebuild FTS, graph state, and local embeddings from Markdown without modifying source pages.
- Expose bridge mode, target root, backend, project, and copied file count in runtime diagnostics without logging memory content.
- Enable direct mode only when a future pinned runtime proves separate-root and host-managed-Git capabilities; then soak serve/write/watch/reindex/embed behavior before removing the bridge.

**Acceptance**

- With pinned `2.0.3`, export/import is serialized under a stopped-store lease, identifies itself as `stopped-store-bridge`, preserves paths, excludes the investigative subtree, and never copies nested Git metadata.
- A future direct mode is accepted only after automated config/CLI capability probes and serve, write, watch, reindex, and embed tests against the external wiki root without nested Git metadata.
- Deleting the local derived data and restarting reconstructs equivalent retrieval.
- No provider credential, model asset, SQLite file, raw capture, or log enters the portable root.

**Dependencies:** E1-T1, E1-T3, and upstream/local ai-memory capability.

### E2-T8 — Preserve investigative depth in ai-memory

**Change**

- Store durable evidence, chronology, exact handles, corrections, and rejected alternatives in scoped ai-memory pages.
- Keep the injected operational briefing concise through relevant retrieval instead of a second provider.
- Preserve provenance and deletion state through the existing ai-memory export/import bridge and `lilka.json` tombstones.
- Keep vector, SQLite, model, and other derived artifacts local and rebuildable.

**Acceptance**

- Add/update/delete investigative knowledge round-trips through a fresh clone.
- Operational briefing retrieval remains bounded and relevant even when detailed evidence exists in the same wiki.
- Local derived-state deletion and rebuild does not change portable documents.

**Dependencies:** E1-T4, E1-T5, E2-T7 boundary definition.

### E2-T9 — Configuration and knowledge validation gate

**Validation suite**

- Golden and round-trip tests for instructions, Skills, Guides, agents, and agencies.
- Resolver matrix for Guide audience/delivery.
- External-edit watcher tests for instructions, Skills, and Guides.
- Trust-review tests for executable agent/agency changes.
- Empty-local-store memory rebuild tests for ai-memory.
- Full prompt-context inspection across chat, agency tasks, advisors, subagents, and ACP.
- Packaged Electron smoke for creating/editing each resource and observing persistence after restart.

**Exit criterion**

All project behavior configuration and shared memory are portable without relying on the legacy snapshot as their writable source of truth.

## 5. Epic 3 — Durable collaboration history and cutover

### Objective

Move collaboration history to unlimited append-only portable journals, keep synchronization efficient through cursors rather than retention, finish cloud/snapshot compatibility, and make the new model the default without losing legacy import.

### Current state

- Conversations and terminal task data are built into project snapshots and Harness events.
- `HarnessEventJournal` stores mutable conversation JSON and append-only per-event JSON files.
- Project sync can mark conversation changes dirty, but there is no NDJSON tail cursor or prefix-integrity check.
- Execution traces contain large/raw payloads with separate retention and purge behavior.
- Current snapshot limits assume bounded structured collections rather than unlimited journals.
- Cloud bundles and dedicated repositories consume the legacy manifest/resources/events layout.

### Target state

- Each conversation has `conversation.md`, unlimited append-only `messages.ndjson`, and unlimited append-only sanitized `traces.ndjson`.
- Each agency task has a terminal task document and unlimited append-only comment/history journal.
- Imports stream only appended tails using byte offset, sequence, and prefix digest; replacements/merges trigger safe cursor rebuild.
- Logical corrections append superseding records. Deletion uses tombstones and never truncates journal history.
- Cloud/dedicated/embedded flows consume the same portable formats.
- Project-local `.lilka` creation ends; a versioned legacy importer remains.

### E3-T1 — Define journal envelopes and ordering contracts

**Change**

- Define versioned NDJSON schemas for messages, traces, task comments, task events, and supersession records.
- Include stable event ID, aggregate ID, monotonic aggregate sequence, occurred-at timestamp, author identity/reference, schema version, sanitized payload, and optional `supersedes` reference.
- Define deterministic ordering and duplicate/idempotency behavior without relying on wall-clock uniqueness.
- Set bounded per-record sizes while leaving file length unlimited.

**Acceptance**

- Schemas reject duplicate sequence with different content, missing predecessors where required, invalid supersession, unsafe payloads, and oversized records.
- Replaying identical records is a no-op.
- Golden fixtures remain readable across schema-version upgrades.

**Dependencies:** Epic 1 gate; can begin before Epic 2 completion.

### E3-T2 — Build the unlimited incremental NDJSON engine

**Change**

- Append records under an exclusive aggregate/file lock using fsync-aware writes.
- Persist local cursor `{ byteOffset, lastSequence, prefixDigest, fileIdentity }` outside the portable root.
- On normal sync, verify the prefix and stream only bytes after the cursor.
- On replacement, Git merge, shrink, prefix mismatch, or missing newline, stream-revalidate from the earliest safe point and rebuild the cursor.
- Never parse the whole file into memory; expose progress and cancellation for large rebuilds.
- Coordinate database commit and journal append through an outbox/checkpoint so crashes converge.

**Acceptance**

- Histories beyond 500 records and 1 MiB synchronize completely without segmentation.
- Multi-gigabyte synthetic journals stay within a fixed memory envelope.
- Crash/fault tests cover partial final line, append after DB commit, DB failure after append, file replacement, and merge conflict.

**Dependencies:** E1-T3 through E1-T5, E3-T1.

### E3-T3 — Project conversations and messages

**Change**

- Write conversation identity/title/summary/target metadata to `conversations/<id>/conversation.md`.
- Append sanitized visible messages and durable tool-result summaries to `messages.ndjson`.
- Preserve surface, target references, reply/branch relationships, attachments by safe digest/path, completion state, and authorship.
- Exclude hidden reasoning, provider envelopes, transient UI activity, unsafe raw tool payloads, and binary bodies.
- Import metadata first, then stream messages idempotently.

**Acceptance**

- Create, continue, branch/side-chat, rename, archive, and delete/restore scenarios round-trip.
- A fresh clone reconstructs visible conversation history and references.
- Secret/redaction fixtures prove excluded content never reaches disk.

**Dependencies:** E2-T5/E2-T6 reference formats and E3-T2.

### E3-T4 — Project agency tasks and comments

**Change**

- Write terminal tasks to `agency-tasks/<agency-id>/<task-id>.md` with request, agency/version refs, status, timestamps, result summary, and output references.
- Keep running state, queues, locks, leases, retries in progress, and partial streams local.
- Append comments and durable task lifecycle records to an unlimited NDJSON journal beside the task document.
- Preserve parent/subtask and conversation relationships through stable refs.
- A correction appends a superseding record; deletion creates a tombstone.

**Acceptance**

- Completed, failed, and cancelled task fixtures round-trip.
- An in-flight task never appears as a portable terminal checkpoint.
- Comments preserve order, authorship, supersession, and idempotency.

**Dependencies:** E2-T6 and E3-T2.

### E3-T5 — Project sanitized traces and artifacts

**Change**

- Map durable execution events into `conversations/<id>/traces.ndjson` or the related agency-task journal.
- Define an allowlist for tool name, status, timing, causal IDs, safe input/output summaries, model/token/cost metadata, and artifact digest/path.
- Exclude hidden reasoning, authorization material, environment values, raw provider envelopes, unsafe input/output, and binary blobs.
- Preserve existing immutable trace/event digests needed for audit and purge verification.
- Keep large artifacts in safe project-relative files or local-only storage according to portability policy.

**Acceptance**

- Trace causality can be reconstructed after import.
- Existing response-body purge semantics do not invalidate portable audit digests.
- Secret corpus and adversarial tool-output tests produce no leakage.

**Dependencies:** E3-T2 and current execution-journal retention contracts.

### E3-T6 — Reconcile append-only journals with tombstones and Git

**Change**

- Teach generic reconciliation that NDJSON is append-only: prefix-preserving append can auto-merge; changed prior lines are concurrent mutation/conflict.
- Detect Git conflict markers before parsing.
- Use tombstones for aggregate deletion without truncating journals.
- Explicit restore advances aggregate generation and either adopts preserved journals or starts a new generation according to user choice.
- Surface repository growth, tail lag, cursor rebuild progress, invalid records, and conflicts in sync diagnostics.

**Acceptance**

- Independent appends with distinct sequences merge deterministically or produce an explicit ordering conflict; neither is lost.
- Prior-line mutation never passes as a normal append.
- Delete on one branch plus append on another respects the higher generation/tombstone rules.

**Dependencies:** E1-T4, E1-T5, E3-T2 through E3-T5.

### E3-T7 — Adapt snapshots, bundles, cloud, and APIs

**Change**

- Stop embedding unlimited histories inside the bounded `ProjectSnapshotSchema` object.
- Keep configuration/resource snapshot APIs as compatibility views assembled from the database/portable root.
- Stream journal files separately in cloud bundles and imports with per-file integrity metadata.
- Version APIs and bundle MIME/schema where the wire contract changes.
- Update dedicated Harness clone/adoption, cloud runner context loading, project sync merge, and import-remote flows.
- Keep legacy snapshot/event readers for supported `.lilka` versions.

**Acceptance**

- Large histories do not hit the current 16 MiB snapshot ceiling.
- Embedded, dedicated, and cloud bundle round-trips produce equivalent resources and journal counts/digests.
- Older supported bundles still import through the legacy adapter.

**Dependencies:** Epic 2 gate and E3-T1 through E3-T6.

### E3-T8 — Cut over defaults and retire project-local `.lilka`

**Change**

- New embedded projects initialize `<workspace>/.agents`; new dedicated Harness repositories initialize the portable tree at repository root.
- Stop creating embedded project `.lilka` after migration adoption reaches the release gate.
- Remove runtime write paths to legacy manifest/resources/events while retaining a versioned read-only importer.
- Update UI copy, onboarding, empty states, documentation, example repositories, `.gitignore` templates, and diagnostics.
- Add telemetry/log counters for mode, migration outcome, conflicts, cursor rebuilds, and unresolved references without recording content.

**Acceptance**

- A clean install creates no project-local `.lilka`.
- A legacy project receives a preview rather than an implicit destructive migration.
- Disabling synchronization preserves both database and portable files.
- No active code path writes legacy Harness files after cutover.

**Dependencies:** E3-T7 and all prior validation gates.

### E3-T9 — End-to-end release gate

**Validation suite**

1. Export/import a project with multiple agents, branched agencies, Skills, custom Guide types, operational and investigative ai-memory pages, conversations, terminal tasks, comments, traces, and safe artifacts.
2. Repeat for embedded and dedicated modes.
3. Rebuild ai-memory FTS, graph, and embeddings from portable Markdown with an empty local runtime.
4. Externally edit instructions, a Skill, a Guide, agent config, agency graph, and memory page; reconcile and observe runtime behavior.
5. Create concurrent database/filesystem edits and verify visible conflicts without silent overwrite.
6. Rename a Guide type atomically and preserve references/history.
7. Disable synchronization, change both sides, re-enable, and reconcile explicitly.
8. Reject unsafe symlinks, traversal, duplicate IDs, stale generations, secrets, malformed frontmatter, invalid fenced config, and invalid NDJSON.
9. Append histories beyond 500 records and 1 MiB and verify tail-only import with bounded memory.
10. Delete on one Git branch, reintroduce the old file on another, merge, and verify the tombstone prevents resurrection.
11. Import supported embedded and dedicated `.lilka` fixtures and prove semantic equivalence.
12. Run unit, integration, schema, migration, reconciliation, security, Git, cloud-bundle, client typecheck/build, and packaged Electron smoke suites.

**Exit criterion**

The feature is complete only when all twelve scenarios pass and production code has one writable portable authority per project.

## 6. Dependency map and recommended sequencing

```text
E1-T1 Portable root ─┬─> E1-T3 Filesystem ─> E1-T4 Manifest/tombstones ─> E1-T5 Reconciliation ─> E1-T6 Migration ─> E1-T7 UI
                     └─> E1-T2 Format prototype ────────────────────────────┘

Epic 1 gate
   ├─> Instructions ─┐
   ├─> Skills ───────┼─> Guides ─> Guide audience/delivery
   ├─> Agents ───────┼─> Agencies
   └─> ai-memory ────┴─> operational and investigative recall

Epic 2 gate + NDJSON schema
   └─> Incremental engine ─┬─> Conversations
                           ├─> Agency tasks/comments
                           └─> Traces/artifacts
                                      ↓
                         Journal reconciliation
                                      ↓
                         Bundles/cloud/APIs
                                      ↓
                         Cutover and release gate
```

Recommended implementation increments:

1. E1-T1 and E1-T2 in parallel.
2. E1-T3 → E1-T4 → E1-T5.
3. E1-T6 → E1-T7 → E1-T8.
4. E2-T1 and E2-T2; then E2-T3 → E2-T4.
5. E2-T5 → E2-T6 while E2-T7 proceeds; then E2-T8 → E2-T9.
6. E3-T1 → E3-T2; then E3-T3, E3-T4, and E3-T5 in parallel.
7. E3-T6 → E3-T7 → E3-T8 → E3-T9.

## 7. Coverage matrix

| SDD requirement | Owning task(s) |
| --- | --- |
| D1 protocol-owned paths and ignored root `AGENTS.md` | E1-T3, E2-T1, E2-T2 |
| D2 embedded/dedicated portable roots and Lilka namespaces | E1-T1, E1-T6 |
| D3 cohesive Lilka agent document | E1-T2, E2-T5 |
| D4 agencies versus agency tasks | E2-T6, E3-T4 |
| D5 unlimited conversation/trace NDJSON | E3-T1, E3-T2, E3-T3, E3-T5 |
| D6 user-defined Guide types | E2-T3 |
| D7 Guide audience and delivery | E2-T4 |
| D8 bidirectional conflict-aware synchronization | E1-T5, E3-T6 |
| D9 symlink and containment policy | E1-T3 |
| D10 `.lilka` migration and dedicated-root migration | E1-T6, E3-T8 |
| D11 single ai-memory wiki | E2-T7, E2-T8 |
| D12 format by resource semantics | E1-T2, E3-T1 |
| D13 tombstones and generations | E1-T4, E3-T6 |
| Synchronization UI semantics | E1-T7, E3-T8 |
| Secrets, trust, redaction, unknown-file preservation | E1-T3, E2-T5, E2-T6, E3-T5 |
| Snapshot/cloud/bundle compatibility | E3-T7 |
| Embedded and dedicated migration validation | E1-T8, E3-T9 |
| Runtime prompt/context parity | E2-T9 |
| Unlimited history performance | E3-T2, E3-T9 |

Every SDD decision D1–D13 and every acceptance scenario has an owning task. Changes to the SDD must update this matrix before implementation proceeds.

## 8. Definition of ready for an implementation task

A task is ready only when:

- its input/output schemas and ownership boundary are named;
- legacy behavior and compatibility expectation are explicit;
- destructive migration behavior has a preview and rollback path;
- security/redaction rules are identified;
- dependencies are complete or safely feature-flagged;
- unit/integration/Electron validation responsibilities are assigned;
- any unresolved format question has a fixture/prototype decision rather than an implementation assumption.

## 9. Definition of done for the initiative

The initiative is done when new projects use the appropriate portable root, migrated projects have one writable authority, all portable configuration/knowledge/history survives a fresh-clone round-trip, ai-memory rebuilds local retrieval from the shared wiki, unlimited journals synchronize incrementally, tombstones prevent resurrection, dedicated Harness repositories use their root directly, synchronization can be disabled without deletion, and no project runtime path still writes embedded `.lilka`.
