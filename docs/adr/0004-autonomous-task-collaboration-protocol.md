# ADR-0004: Autonomous task collaboration and explicit terminal semantics

## Status

Proposed

## Date

2026-07-29

## Context

Agency steps currently communicate mainly through generated step input,
messages, and `send_task`. The same tool can be misunderstood as creating,
starting, routing, or completing work. In particular, a terminal step should
not need to call a routing tool merely to prove that it is finished.

Agents also need durable working notes that outlive a single prompt: findings,
decisions, evidence, risks, validation, and handoff context. These notes are
primarily for other agents and later steps. Humans may inspect or contribute,
but their participation must not become a prerequisite for autonomous progress.

The main UI should resemble a concise work card, while a separate diagnostic
surface retains the full injected context and execution path.

## Decision drivers

- Nonterminal routing and terminal completion need distinct semantics.
- Unhandled runtime failures must always produce an explicit terminal outcome.
- Agents need durable, structured collaboration notes.
- The next step should receive relevant handoff context without injecting every
  historical comment.
- Human observation and comments must not gate execution.
- Tool contracts must be portable across providers and strict JSON-schema
  implementations.

## Considered options

### Continue using `send_task` for every transition

This preserves one tool but keeps terminal and routing semantics ambiguous.
Rejected.

### Make human review an intermediate task status

This gives humans a formal gate but contradicts autonomous, long-lived
execution. Rejected.

### Use the conversation transcript as the only collaboration record

This requires replaying verbose model context and does not distinguish durable
findings from incidental reasoning. Rejected.

### Separate routing, comments, and terminal completion

This yields explicit contracts and a clean card/debug split. Selected.

## Decision

Lilka will expose three task collaboration capabilities with provider-neutral,
strictly valid JSON schemas.

### `send_task`

`send_task` is only for a nonterminal workflow transition. It selects or creates
the next task/step according to agency traversal rules and supplies a concise
handoff. It must not mark the current task completed.

When routing creates a descendant task, workspace behavior follows ADR-0003.

### `post_task_comment`

Agents, users, and the system can append a `TaskComment` with:

- task, step, attempt, author, and timestamp;
- type: `handoff`, `finding`, `decision`, `risk`, `question`, `validation`, or
  `summary`;
- concise body;
- optional structured evidence references to messages, tool/trace events,
  files, revisions, or other comments.

Comments are immutable except for separately recorded moderation/redaction.
Claims that an external action occurred should reference the tool or trace event
that demonstrates it.

`list_task_comments` supports bounded, filtered reads by type, step, attempt,
lineage, and cursor. The next agent automatically receives only relevant
handoffs and durable decisions from the current lineage. All other comments
remain discoverable through the tool and UI.

### `finish_task_with_status`

The terminal step explicitly calls `finish_task_with_status` with:

- status: `completed`, `failed`, or `cancelled`;
- concise terminal summary;
- optional validation, revision, evidence, and failure metadata.

Only a terminal step may complete the workflow. Nonterminal use is rejected
with a typed, provider-neutral tool result explaining that `send_task` is
required.

If execution exits because of an unhandled exception, provider disconnect,
invalid tool call after bounded normalization/retry, cancellation, lease loss,
or process recovery, the server invokes the same terminal application service
as a system actor with `failed` or `cancelled`. The model is not required to
recover merely to record the failure.

Tool schemas avoid provider-fragile constructs where a simpler JSON Schema is
equivalent. Schema normalization is shared across providers; domain validation
remains server-side and returns compact actionable errors.

### Task card UI

The primary task screen becomes a concise work card with two activity tabs:

- **Comments:** structured collaboration notes, filters, evidence links, and a
  compact comment composer for humans;
- **Agent actions:** step transitions, tool actions, retries, status changes,
  revisions, and validation summaries.

The card shows mission, current status, active step, latest handoff, workspace
revision, and terminal summary. It does not render the full assembled model
input.

A contextual “Open debug trace” action navigates to ADR-0001 for system prompt,
all messages, complete injected context, raw tool payloads, compactations, and
workspace details. Debug is the only UI intended to expose the complete
effective model request.

### Execution state

Task execution retains:

`pending | running | completed | failed | cancelled`

There is no `pending_review` execution state. Revision review and promotion are
independent state from ADR-0003.

## Consequences

### Positive

- Terminal intent is unambiguous for models and the server.
- Every failure receives a durable outcome even when the model disappears.
- Agents collaborate through concise, queryable knowledge instead of prompt
  repetition.
- Humans can understand work without becoming part of the critical path.
- The task screen becomes cleaner while full fidelity remains accessible.

### Negative

- Existing prompts and traversal logic must migrate to the new tool semantics.
- Comment relevance/injection rules add policy complexity.
- Automatic failure finalization must be idempotent with model completion.
- Existing histories require compatibility rendering.

### Risks and mitigations

- **Double finalization:** use one atomic terminal transition keyed by task
  attempt; subsequent calls return the recorded outcome.
- **Comment spam/context growth:** bounded list APIs, type filters, concise
  limits, and selective automatic injection.
- **False action claims:** encourage evidence references and visibly distinguish
  evidenced from unreferenced comments.
- **Provider schema incompatibility:** normalize centrally and maintain
  cross-provider contract tests.
- **Premature finish:** allow only the terminal traversal step and validate
  required outputs server-side.

## Implementation boundaries

- Add comments as their own domain records; do not overload chat messages.
- Reuse one terminal application service for model tools, cancellation,
  recovery, and automatic failures.
- Keep compatibility for historical `send_task`-terminated executions during
  migration, but stop teaching new prompts that behavior.
- Update prompts to explain the three responsibilities concisely.
- Keep full context out of task-card payloads and fetch debug data only on the
  project-scoped diagnostic route.
- Emit all comment and terminal operations into ADR-0001 traces.

## Acceptance criteria

- A terminal step completes without calling `send_task`.
- A nonterminal step cannot complete the pipeline with
  `finish_task_with_status`.
- Unhandled errors atomically finalize the attempt as failed once.
- LM Studio and at least one other provider accept all three tool schemas and
  receive equivalent domain results.
- The next step receives relevant handoff/decision comments but not the entire
  comment history.
- Comments and agent actions appear in separate task-card tabs.
- Complete injected context is available only through the authorized debug
  route.
- Human inactivity never blocks a descendant task.

## Related decisions

- Depends on [ADR-0001](0001-durable-execution-traces-and-debug-surface.md) for
  evidence and full-fidelity diagnostics.
- Uses [ADR-0002](0002-append-only-context-checkpoints.md) when long-running
  collaboration context is compacted.
- Uses [ADR-0003](0003-workspace-lineage-and-asynchronous-promotion.md) for
  descendant workspaces and revision review.

