# ADR-0003: Workspace lineage and asynchronous revision promotion

## Status

Accepted (amended 2026-08-21)

## Date

2026-07-29

## Context

Agency tasks can run in isolated Git worktrees. Current child-task creation can
inherit repository configuration, but a new task normally creates a fresh
worktree from a configured base branch. Finalization also assumes the task
worktree can be cleaned up.

That behavior breaks autonomous continuity: a task created from another task
may restart from the base branch instead of continuing from its parent's
unmerged work. At the same time, automatically merging every completed task is
unsafe, and requiring human acceptance before agents continue turns review into
a pipeline gate.

Execution completion and code promotion are different facts. Agents must be
able to continue indefinitely while humans review immutable revisions
asynchronously.

## Decision drivers

- A sequential child must continue from the exact parent result.
- Parallel children intentionally share the same agent workspace; agents own file-level coordination.
- Task completion must not wait for human review.
- Review and feedback must target an immutable revision, not a moving branch.
- Dirty or conflicting promotion must leave work intact for later resolution.
- Worktree cleanup must not destroy unpromoted lineage state.

## Considered options

### Merge each task immediately

This keeps the base branch current but can promote unreviewed or broken work and
creates conflict pressure during autonomous runs. Rejected.

### Require human approval before creating or starting the next task

This protects the destination branch but prevents autonomous longevity.
Rejected.

### Keep one shared worktree for every descendant

This preserves exact continuity and lets collaborating agents observe each
other's in-progress files. Selected, with Git mutation boundaries serialized
per workspace session.

### Track workspace lineage and promote immutable revisions asynchronously

This separates autonomous execution from durable, recoverable integration and
defines safe sequential and parallel behavior. Selected.

## Decision

Lilka will introduce a `WorkspaceLineage` for related work and immutable
`TaskRevision` records for task results.

### Workspace lineage

A lineage records:

- project and repository identity;
- root task;
- destination/base branch and original base SHA;
- current continuation head SHA;
- active workspace/worktree metadata;
- lifecycle state and retention metadata.

A task linked to a lineage declares a workspace strategy:

- `new`: create a new lineage from an explicit base;
- `inherit`: continue sequentially from a parent revision;
- `fork`: legacy compatibility value, normalized to `inherit` for new work.

`send_task`, fan-out, and concurrent children use `inherit`. They share the same
physical worktree and branch. Agent execution remains concurrent, while
`status/add/commit/revision` operations are serialized per session to avoid
Git index-lock races.

### Immutable workspace sessions

Each physical worktree lifetime is represented by a numbered
`WorkspaceSession`. It records the lineage, immutable initial SHA, final SHA,
integration commit SHA, branch, path, status, and close time. A promoted or
abandoned session is never reopened. A later message in the same conversation
creates another session on the same logical lineage from the integrated
destination head.

### Immutable task revisions

When code-producing execution reaches a terminal state, Lilka records a
`TaskRevision` containing:

- task, attempt, lineage, and workspace-session IDs;
- parent revision and the SHA observed when execution started;
- immutable base and head SHAs;
- branch/worktree metadata;
- changed-file and validation summary;
- completion/failure status;
- trace and comment references.

The lineage continuation pointer may advance to the revision head, but the
revision itself never changes. A later task can continue beyond a revision
while that earlier revision is under review.

### Review, quiescence, and promotion

Review is separate from task execution status. A revision has a review state:

`unreviewed | approved | rejected | promoted`

Human approval or rejection adds review metadata and comments but does not
pause the agency. Approval is advisory rather than a prerequisite for
promotion. Rejection and pending review feedback are explicit blockers.

Each lineage persists `lastMeaningfulActivityAt` and `promotionEligibleAt`.
After ten minutes without meaningful activity, and only when there are no
pending/running descendants or pending feedback, a restart-safe reconciler
promotes the latest completed immutable revision. Any new activity or “Adiar”
restarts the deadline; “Integrar agora” executes the same preflights
immediately. Timers in memory are never the source of truth.

Promotions are serialized by canonical repository path and destination branch.
They create a merge commit and update the destination ref with compare-and-swap.
Retries and restart reconciliation first check ancestry, so an already applied
revision is recorded without creating a duplicate merge commit.

If the destination tree is dirty, the base moved incompatibly, or Git reports a
conflict, promotion stops safely. The lineage branch/worktree and revision stay
intact, the failure is traced, and no cleanup is forced.

Approving revision A does not implicitly approve later revision B even when B
descends from A; neither approval is required for automatic promotion.

### Worktree lifetime

A worktree remains available while:

- an execution is active;
- a continuation depends on unpromoted state;
- an unpromoted revision is inside its retention window;
- a promotion/conflict needs inspection.

Cleanup is allowed only after promotion is durably reconciled, explicit
abandonment, or expiry of a configurable retention policy with no active
dependants. A promoted worktree is removed only when clean. Cleanup failure must
not rewrite task completion.

### Autonomy invariant

No review state is a prerequisite for creating, starting, or finishing a
descendant task. Pending feedback and rejection block promotion; absence of an
approval does not.

## Consequences

### Positive

- Sequential agents build on earlier unmerged work.
- Parallel agents observe and modify one shared workspace.
- Human review can occur at any pace without stopping execution, while pending
  feedback pauses automatic integration.
- Promotion and conflict failures are recoverable and inspectable.
- Exact SHAs make review stable even as a lineage advances.

### Negative

- Worktrees and branches live longer and consume disk.
- Revision ancestry and promotion require additional Git bookkeeping.
- Individual attribution is commit-boundary attribution: a task can commit
  uncommitted bytes written by another concurrently running agent.
- UI must distinguish task status, revision review, scheduled promotion, and
  integration failures.

### Risks and mitigations

- **Disk growth:** retention policy, size visibility, and explicit abandon
  action.
- **Lost continuation head:** persist lineage changes transactionally around
  revision creation and recover from Git SHAs.
- **Shared-worktree races:** agents coordinate file content; Lilka serializes
  only Git mutation and revision persistence per session.
- **Reviewing stale work:** always show descendant count and exact head SHA.
- **Dirty-tree damage:** perform read-only preflight and never force reset,
  checkout, merge, or cleanup.

## Implementation boundaries

- Preserve existing task execution status values.
- Add lineage/revision state instead of overloading `TaskEntity.status`.
- Extend child task creation and worktree preparation to use parent revision
  SHAs.
- Stop unconditional worktree removal at task finalization.
- Keep legacy tasks without lineage executable through the current `new`
  behavior.
- Record workspace operations in ADR-0001 traces.
- Persist promotion deadlines and reconcile them at startup and periodically.
- Expose defer, integrate-now, and pending-feedback commands through the same
  application service used by the scheduler.

## Acceptance criteria

- A sequential child starts with its parent's unpromoted changes.
- Parallel children share the lineage-session worktree and create an ordered
  revision chain at serialized Git boundaries.
- A completed task can be followed by another task while its revision remains
  unreviewed.
- Review and promotion target an immutable SHA.
- Ten minutes of quiescence automatically promotes the latest completed
  revision without requiring approval.
- Pending feedback, rejection, or active descendants block automatic
  promotion; deferral restarts the persisted deadline.
- Restart reconciliation and repeated commands do not create duplicate merge
  commits.
- Dirty destination or merge conflict leaves both source and destination work
  recoverable and reports a non-destructive promotion failure.
- Cleanup never removes a worktree required by an active descendant.
- Legacy standalone worktree tasks continue to execute.

## Related decisions

- [ADR-0001](0001-durable-execution-traces-and-debug-surface.md) records revision,
  workspace, and promotion events.
- [ADR-0004](0004-autonomous-task-collaboration-protocol.md) defines how agents
  hand work to descendants and finish a revision-producing task.
