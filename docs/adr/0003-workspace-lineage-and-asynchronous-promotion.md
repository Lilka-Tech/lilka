# ADR-0003: Workspace lineage and asynchronous revision promotion

## Status

Proposed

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
- Parallel children must not mutate the same filesystem concurrently.
- Task completion must not wait for human review.
- Humans must approve an immutable revision, not a moving branch.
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

This preserves continuity for sequential work, but parallel agents can race on
the same files and Git index. Rejected as a universal rule.

### Track workspace lineage and promote immutable revisions asynchronously

This separates autonomous execution from human-controlled integration and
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
- `fork`: create a child lineage/worktree from a parent revision for parallel
  execution.

`send_task` defaults to `inherit` for a single next step. Fan-out or concurrent
children default to `fork`. Callers may request an explicit strategy when the
workflow semantics require it.

### Immutable task revisions

When code-producing execution reaches a terminal state, Lilka records a
`TaskRevision` containing:

- task, attempt, and lineage IDs;
- immutable base and head SHAs;
- branch/worktree metadata;
- changed-file and validation summary;
- completion/failure status;
- trace and comment references.

The lineage continuation pointer may advance to the revision head, but the
revision itself never changes. A later task can continue beyond a revision
while that earlier revision is under review.

### Review and promotion

Review is separate from task execution status. A revision has a review state:

`unreviewed | approved | rejected | promoted`

Human approval or rejection adds review metadata and comments but does not
pause the agency. Promotion applies the selected immutable revision to the
destination branch using the configured strategy.

If the destination tree is dirty, the base moved incompatibly, or Git reports a
conflict, promotion stops safely. The lineage branch/worktree and revision stay
intact, the failure is traced, and no cleanup is forced.

Approving revision A does not implicitly approve later revision B even when B
descends from A.

### Worktree lifetime

A worktree remains available while:

- an execution is active;
- a continuation depends on unpromoted state;
- an unpromoted revision is inside its retention window;
- a promotion/conflict needs inspection.

Cleanup is allowed only after the lineage is promoted, explicitly abandoned, or
past a configurable retention policy with no active dependants. Cleanup failure
must not rewrite task completion.

### Autonomy invariant

No review state is a prerequisite for creating, starting, or finishing a
descendant task. Review controls only promotion to the destination branch.

## Consequences

### Positive

- Sequential agents build on earlier unmerged work.
- Parallel agents receive filesystem isolation.
- Human review can occur at any pace without stopping execution.
- Promotion and conflict failures are recoverable and inspectable.
- Exact SHAs make review stable even as a lineage advances.

### Negative

- Worktrees and branches live longer and consume disk.
- Revision ancestry and promotion require additional Git bookkeeping.
- Forked lineages may need later reconciliation.
- UI must distinguish task status, revision review, and promotion.

### Risks and mitigations

- **Disk growth:** retention policy, size visibility, and explicit abandon
  action.
- **Lost continuation head:** persist lineage changes transactionally around
  revision creation and recover from Git SHAs.
- **Shared-worktree races:** serialize `inherit` execution per lineage; use
  `fork` for concurrency.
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

## Acceptance criteria

- A sequential child starts with its parent's unpromoted changes.
- Two parallel children never share a mutable worktree.
- A completed task can be followed by another task while its revision remains
  unreviewed.
- Review and promotion target an immutable SHA.
- Dirty destination or merge conflict leaves both source and destination work
  recoverable and reports a non-destructive promotion failure.
- Cleanup never removes a worktree required by an active descendant.
- Legacy standalone worktree tasks continue to execute.

## Related decisions

- [ADR-0001](0001-durable-execution-traces-and-debug-surface.md) records revision,
  workspace, and promotion events.
- [ADR-0004](0004-autonomous-task-collaboration-protocol.md) defines how agents
  hand work to descendants and finish a revision-producing task.

