# Lilka Execution Workflows

Use this guide for project workspaces, change provenance, execution timelines, Memory Manager, ACP execution, and project-owned resources. Re-check the current source and `~/.lilka/lilka.db` before changing factual behavior; persisted seeds and runtime state can differ.

## Workspace and change provenance

- A worktree is a physical isolation mechanism, not the semantic owner of a change. Resolve the authoritative conversation workspace before starting or reusing an internal or ACP session.
- Cowork shows the project's aggregate current state. A conversation or task Changes view shows only the `ChangeScope` attributed to that execution. Do not derive both views from a single unscoped Git diff.
- A project folder may contain multiple Git repositories plus ordinary files. Do not turn the user's folder into a parent repository or submodules. `WorkspaceBundle` owns the composite session, with repository lineages/revisions and per-member promotion state.
- Track changed files anywhere inside the configured project boundary, including files outside nested repositories. Preserve repository identity in scopes and revisions; same relative paths in different repositories are not interchangeable.
- Promotion is aggregate but not all-or-nothing: members may be pending, promoted, conflicted, failed, blocked, or partial. Detect source changes against the immutable baseline before copying results back, and retain retry/review state until integration is safe.
- Reconcile repositories added under an active composite project. Path collisions must degrade/block the bundle rather than overwrite content. ACP cwd and shell/write tools must fail closed outside the composite project root.

## Execution journal and task history

- Distinguish a workflow step from its attempts, visits, retries, or self-loops. A second visual entry is not proof of a duplicated step or compaction bug. Correlate SQLite rows, attempts, trace events, and terminal state before assigning cause.
- Chat and task execution should project the same causal, append-only activity model: model requests/responses, thinking, tool calls/results, compaction checkpoints, retries, and terminal events. Persist the effective model-request context before invoking internal or ACP models.
- A context snapshot should identify the effective prompt, history/input, skills, native tool schemas/MCPs, memory profile/version, attachments, model configuration, workspace, and execution envelope. Redact secret-bearing bodies and paginate/recover gaps instead of silently truncating the audit trail.
- Compacting model context must not erase audit history. Treat compaction as a checkpoint that changes what is resent to the model, not as a replacement for durable events.
- Legacy traces may lack `attemptId`, `stepVisitId`, or `modelCallId`. Correlate them by stored payload identifiers, attempt time windows, and causal order; do not claim an exact reconstruction when the original snapshot was never persisted.
- Tools belong in the model API's native tools field, never duplicated into the system prompt. Skills remain instructions. Agency identity belongs once in a structured system block; the user message should carry the mission and input without repeating team and step instructions.

## Memory and project ownership

- Memory Manager is a system-owned, versioned project service selected explicitly by identity, never by whichever system agent appears first. Its policy is canonical; runtime prompts provide only the scoped identity, history, and output contract.
- Inject project memory into both chat and task execution, for internal and ACP backends, with enough profile/version metadata for audit. Reject memory reads or writes that escape the active project boundary.
- Post-conversation/task extraction is asynchronous and idempotent by source revision. Persist lifecycle state (`idle`, `running`, `completed`, `skipped`, or `failed`), timestamps, error, policy/profile version, and result summary. Scheduled processing is reconciliation/backfill, not the only extraction path.
- Resource ownership and project link lists must not compete. Creation inside a project links the resource to that project; duplication is for importing a resource from another project. Copy/remove/snapshot operations must preserve dependencies, be idempotent, and use a real SQLite transaction.
- Project-scoped triggers must remain scoped through UI, API, runtime, events, seeds, and snapshots. Default-only triggers such as memory extraction and self-improvement must not leak into newly created projects.

## Validation and diagnostics

- For runtime prompt, ownership, seed, trace, or migration issues, inspect `~/.lilka/lilka.db` as well as TypeScript source. A source seed does not prove the persisted prompt or relationship is current.
- Keep execution timeouts. A timeout can expose malformed parsing or an accidental loop rather than legitimate long work; diagnose input and CPU/RSS behavior before raising limits. Use an observable background process only for genuinely long-running work.
- Run new or potentially long tests through the bounded watchdog described in `AGENTS.md`, then audit for orphaned Bun, Electron, Vite, and Lilka processes.
- Focused tests, typecheck, and build do not prove Electron UX or a complete execution journal. When the behavior is user-visible, exercise the real flow with representative persisted data and state exactly which runtime boundary remains unproved.
