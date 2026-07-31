# ADR-0001: Durable execution traces and a contextual debug surface

## Status

Proposed

## Date

2026-07-29

## Context

Lilka currently exposes parts of an agency task through task history, persisted
messages, and live events. Those sources answer different questions:

- `MessageEntity` is the canonical conversation transcript;
- task and step entities represent the current workflow state;
- `TaskLiveEventService` provides transient UI updates;
- tool calls and model stream parts appear in execution output;
- the exact request assembled for a model is not preserved as one inspectable
  artifact.

This makes incidents such as a missing `send_task`, provider-specific tool-call
failure, compaction boundary, or unexpected system-prompt behavior difficult to
reconstruct after the run. Putting all raw details on the main task screen would
make the normal product experience noisy and would repeat the complete injected
input on every step.

The system needs both:

1. a clean operational UI for humans supervising autonomous work; and
2. a complete, durable diagnostic view of what an agent received and did.

## Decision drivers

- A run must remain explainable after a process restart.
- The exact model request must be inspectable without treating it as the
  canonical conversation record.
- Live UI updates and durable audit history must not be conflated.
- Diagnostic data must be project-scoped and protect credentials and secrets.
- The main task and chat surfaces must stay concise.
- Events must support parent/child causality across tasks, steps, attempts,
  model calls, tool calls, compactions, and workspace operations.

## Considered options

### Keep only messages and transient live events

This has low implementation cost, but cannot reconstruct the complete injected
context or events lost on restart. Rejected.

### Convert the whole task domain to event sourcing

This offers complete historical reconstruction, but would force a risky rewrite
of task state, repositories, and UI projections. Rejected for the current
scope.

### Keep relational current state and add an append-only diagnostic trace

This preserves existing domain ownership while adding durable observability.
Selected.

## Decision

Lilka will keep its existing relational entities as the source of current
business state and add an append-only diagnostic trace model.

### Persistence model

An `ExecutionTrace` identifies one inspectable execution. It is scoped to a
project and may reference a conversation, agency, task, task step, attempt, and
workspace lineage.

A `TraceEvent` belongs to a trace and contains:

- immutable `id`, `traceId`, `sequence`, `occurredAt`, and `type`;
- optional `spanId` and `parentSpanId` for causality;
- actor and source metadata;
- versioned structured payload;
- references to domain records rather than copied canonical state where
  possible.

Sequences must be monotonic inside a trace. Event types cover at least task and
step transitions, model request/response lifecycle, tool calls/results,
compaction, comments/handoffs, failures, retries, and workspace operations.

A `ContextSnapshot` captures the effective request at a model-call boundary:

- system and developer instructions;
- ordered messages, including references to canonical message IDs;
- injected memory and task/step handoff context;
- exposed tool schemas and effective permissions;
- sanitized provider/model settings;
- workspace, attachments, checkpoints, and token-budget metadata.

Snapshots are immutable. Large or repeated sections may be content-addressed,
but a reader must be able to reconstruct the exact effective request.

### Redaction and access

Trace ingestion applies structured redaction before persistence. API keys,
authorization headers, environment secrets, raw credentials, and provider
tokens must never be persisted in diagnostic payloads. Unknown arbitrary
payloads require size limits and a conservative key/value redaction pass.

All reads must enforce project ownership on the server. A trace ID alone is not
authorization.

### UI

The project router will expose a deep-link route:

`/projects/:projectId/debug/runs/:traceId`

It will not be a permanent primary navigation tab. Entry points appear
contextually from a task, conversation execution, step attempt, or error.

The debug page provides:

- a chronological and hierarchical execution path;
- views for Context, Messages, Tools, Compactions, Workspace, and Raw events;
- a selected-event detail panel with identifiers and causal links;
- links back to the task or conversation.

Normal task history shows concise step inputs, outputs, status, comments, and a
single “Open debug trace” action. It must not repeat the complete injected
context inline.

### Live delivery

Durable trace persistence is authoritative. Existing task subscriptions may
publish a lightweight event after persistence so open screens update
immediately. Reconnects recover from durable state; in-memory delivery is an
optimization, not the record.

## Consequences

### Positive

- Failures and model behavior become reproducible and inspectable.
- The operational UI can remove duplicated raw input without losing detail.
- Provider/tool-call regressions can be compared at model-call granularity.
- Later telemetry exporters can consume the same trace contract.

### Negative

- Diagnostic storage grows independently from conversation messages.
- Redaction and retention become security-critical code.
- Event payloads require explicit schema versioning.
- Some information exists as references plus snapshots and needs a composed
  query to render.

### Risks and mitigations

- **Sensitive data leakage:** redact before write, test known secret shapes, and
  enforce project-scoped authorization.
- **Unbounded storage:** define retention and payload limits; allow metadata to
  outlive large raw bodies.
- **Partial traces:** persist lifecycle events around each boundary and record a
  synthetic failure/abandonment event during recovery.
- **Schema drift:** version payloads and keep readers tolerant of older events.

## Implementation boundaries

- Do not replace task or message repositories with event sourcing.
- Do not use transient subscription buffers as durable storage.
- Instrument shared seams so internal, ACP, LM Studio, and hosted providers
  produce the same normalized trace lifecycle.
- Add the project-scoped route without adding a new main workspace tab.
- Keep diagnostic persistence optional for legacy records that predate the ADR.

## Acceptance criteria

- A completed or failed task can be inspected after restarting Lilka.
- Each model call has a sanitized immutable context snapshot.
- Tool call inputs, results, retries, and failures have causal trace events.
- A user with access to another project cannot read a trace by guessing its ID.
- Secret-shaped fixture values do not appear in persisted trace payloads.
- Task/chat screens deep-link to the debug route and no longer need to show the
  full injected context.
- The debug page renders incomplete and legacy traces without crashing.

## Related decisions

- [ADR-0002](0002-append-only-context-checkpoints.md) defines how compacted
  context remains lossless and appears in a trace.
- [ADR-0003](0003-workspace-lineage-and-asynchronous-promotion.md) supplies
  immutable revision and workspace references.
- [ADR-0004](0004-autonomous-task-collaboration-protocol.md) defines comment,
  handoff, and terminal events.

