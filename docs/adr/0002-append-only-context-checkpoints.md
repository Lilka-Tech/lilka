# ADR-0002: Append-only context checkpoints and lossless compaction

## Status

Proposed

## Date

2026-07-29

## Context

Long-running conversations and agency steps must compact context to stay within
model limits. Today conversation compaction keeps the original messages but
updates a single active `ConversationCompactionEntity`. Mid-generation
compaction replaces older tool history in the active request with a generated
summary, but that boundary is primarily transient.

The model therefore can continue, but an investigator cannot always answer:

- exactly which source items were compacted;
- which summary version was injected into a later call;
- what remained verbatim;
- how token estimates changed;
- whether an older summary was replaced by a later one.

Compaction must reduce the active model request without deleting or overwriting
the history required for debugging and future replay.

## Decision drivers

- Original messages and execution events must remain addressable.
- Every summary used by a model must be immutable and reproducible.
- Conversation and task execution need one conceptual compaction contract.
- Reads for normal chat must remain efficient.
- A checkpoint must describe an exact source range and resulting active context.
- The design must work across provider-specific tokenizers and estimates.

## Considered options

### Delete compacted messages

This minimizes storage but destroys auditability and future replay. Rejected.

### Keep one mutable active summary

This matches current conversation behavior but loses the chain of summaries and
does not cover transient task-step compaction. Rejected.

### Store append-only checkpoints and reference the active one

This preserves history while allowing efficient current-context assembly.
Selected.

## Decision

Lilka will represent each compaction as an immutable `ContextCheckpoint`.
Creating a later checkpoint never overwrites an earlier one.

### Checkpoint contract

A checkpoint contains:

- owner scope: conversation or execution trace/task attempt;
- monotonically increasing checkpoint version within that owner;
- trigger reason and creation time;
- ordered source references or an exact inclusive source sequence range;
- prior checkpoint reference when summaries are recursively compacted;
- generated summary content;
- retained verbatim source references;
- estimated tokens before, summarized, retained, and after;
- sanitized model/provider metadata and compaction-policy version;
- optional context snapshot/event references from ADR-0001.

The owner keeps an efficient pointer to its current active checkpoint. That
pointer is mutable convenience state; checkpoint rows and their source records
are append-only.

### Source preservation

Canonical conversation messages, task messages, tool results, trace events, and
previous checkpoints are not deleted by compaction. A source record may be
marked excluded from the default active-context query, but remains available
for history, debugging, and later reprocessing.

The compaction summary is a derived context item. It does not impersonate an
original user or assistant message in the canonical transcript.

### Context assembly

At each model call, the context builder records:

1. the active checkpoint used, if any;
2. its summary;
3. retained verbatim items after the checkpoint boundary;
4. new instructions, memory, task handoffs, and tool schemas;
5. the resulting `ContextSnapshot` from ADR-0001.

Conversation and mid-generation execution use the same checkpoint abstraction,
while retaining separate policy parameters when their source shapes differ.

### Debug presentation

The debug screen shows each compaction as a boundary with:

- source range and prior checkpoint;
- “before”, “summary”, “retained”, and “effective after” views;
- token estimates and trigger reason;
- the next model requests that referenced it.

Normal chat and task screens show only a compact indicator.

## Consequences

### Positive

- Context can be aggressively reduced without losing prior messages or tools.
- Every model request can be tied to the exact summary version it used.
- Compaction quality and token policies become diagnosable over time.
- The same model supports conversations and long-running task executions.

### Negative

- Recursive checkpoints increase storage and query complexity.
- Token counts are estimates and may differ among providers.
- Existing active compaction records require compatibility or migration logic.
- Retention must distinguish source history from large diagnostic payloads.

### Risks and mitigations

- **Checkpoint chains become too deep:** periodically summarize prior
  checkpoints while preserving their references.
- **Concurrent compactions race:** allocate owner versions transactionally and
  compare-and-set the active pointer.
- **Summary failure blocks work:** retain the current fallback behavior and
  record a failed compaction event without discarding the source context.
- **Incorrect source ranges:** use stable IDs/sequences, not timestamps alone,
  and verify no gaps in unit tests.

## Implementation boundaries

- Build the shared checkpoint persistence and service before removing legacy
  mutable-compaction behavior.
- Preserve read compatibility for existing `ConversationCompactionEntity`
  records during rollout.
- Do not couple checkpoint creation to a single provider.
- Do not store provider credentials in model metadata.
- Instrument both between-turn and mid-generation compaction.

## Acceptance criteria

- Two successive compactions create two immutable checkpoints.
- A later request references the exact checkpoint it used.
- Original messages and tool events remain queryable after compaction.
- Mid-generation summaries survive process restart and appear in debug history.
- Concurrent compaction cannot create duplicate owner versions or move the
  active pointer backward.
- Existing conversations without checkpoints continue to load.
- Failed compaction preserves the previous active context and records the
  failure.

## Related decisions

- Depends on [ADR-0001](0001-durable-execution-traces-and-debug-surface.md) for
  context snapshot and debug presentation.
- Supplies compacted context to the protocol in
  [ADR-0004](0004-autonomous-task-collaboration-protocol.md).

