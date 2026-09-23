# Shared Agentic Decision Loop Specification

**Status:** Implemented locally; independent verification pending. Global gates have unrelated checkout failures recorded in `execution-evidence.md`.

## Problem Statement

The chat route always enters the generative path because `ClosedConversationSessionService.create()` returns `null`. The closed executor is therefore disconnected from ordinary text input. The recent topology migration also removed the Jev decision adapter and limits the Agent execution sequence to model and ACP entries. A Jev Agent cannot begin with the same user text, choose tools repeatedly, or return their results through the normal chat lifecycle.

## Goals

- [ ] A Jev Engine receives ordinary user text and chooses the next action through the same decision primitive at every iteration.
- [ ] Jev and generative Engines share Agent tools, permissions, hooks, context, journal, streaming, cancellation, and lifecycle.
- [ ] Jev can execute several authorized tools, return a tool result directly, or explicitly call another Agent as a Tool.
- [ ] Jev can select an Agent-configured default response before or after Tool calls.
- [ ] Existing generative and ACP behavior remains intact.
- [ ] The same Agent system prompt guides Jev decisions through trusted choice state without changing the Agent editor field.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Free-form text generation by Jev | It selects typed actions and results. A configured generative Agent Tool may write prose. |
| Reintroducing System 1/System 2 Agent classes or strategy flags | AD-023 makes Engines and Tools normal Agent composition. |
| Automatically authorizing shell, MCP, or delegation | Existing grants remain the authority. |

## Assumptions & Open Questions

| Assumption / decision | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Entry point | One normal Agent run starts from user text and the configured ordered Engine sequence. | Explicitly requested. | y |
| Decision primitive | `next_action` is a closed choice among runtime-authorized action IDs plus terminal actions, repeated after each result. | Matches the user's Jev `operation` example without a special first decision. | y |
| Arguments | Typed follow-up decisions select finite values; unresolved open input uses the existing resumable input request. | Avoids invented arguments and preserves closed execution. | y |
| Direct result | The final action references an earlier tool result, and chat renders that result without generated prose. | Explicitly requested. | y |
| Default response | An Agent-configured response is a `choice` option and may end a run before any Tool call. | Confirmed by user annotation. | y |
| Question kind | This feature uses `choice`; the earlier mention of `score` was a mistake. | Confirmed by user annotation. | y |
| Delegation | System 1 and System 2 are ordinary Agent Tools when the owner has granted them. | Matches AD-023 and the user's composition requirement. | y |
| Provider failure | A configured later Engine may receive a bounded continuation only when the failure is retryable; no hidden switch occurs. | Preserves ordered fallback behavior. | n, inferred from current execution sequence |
| Concurrent dirty files | Existing uncommitted edits remain owned by their current author; this feature stages only its own changes. | Avoids overwriting shared work. | n, workspace constraint |

**Open questions:** none blocking; the two inferred defaults above are explicit and can be revised without changing the requested behavior.

## User Stories

### P1: Decide and act from ordinary chat text

**User Story**: As a user, I want a Jev Agent to receive my text and work through authorized actions so that I do not need to supply a structured operation request.

**Acceptance Criteria**:

1. WHEN a user starts a chat with a Jev Engine Agent and text only THEN the runtime SHALL start the same Agent run and pass that text to its first `next_action` decision. (SADL-01)
2. WHEN the first or any later decision occurs THEN the runtime SHALL use the same `next_action` contract with current context, available authorized actions, and accumulated observations. (SADL-02)
3. WHEN Jev selects a Tool THEN the runtime SHALL execute it through the normal Tool permission, schema, confirmation, hook, journal, and lifecycle path. (SADL-03)
4. WHEN a Tool returns THEN the runtime SHALL append its structured result or error to context before the next `next_action` decision. (SADL-04)
5. WHEN Jev selects a final-result reference THEN the runtime SHALL stream and persist the referenced Tool result as the chat answer without a generative call. (SADL-05)
6. WHEN Jev selects an Agent-configured default response THEN the runtime SHALL stream and persist that exact response, including when no Tool has run. (SADL-18)
7. WHEN an Agent has a system prompt and Jev is selected THEN the runtime SHALL include the effective Agent instructions as trusted `state` in the first and every later `next_action` request, while keeping the user message and Tool observations in separate untrusted fields; WHEN a generative Engine is selected THEN its existing system-message path SHALL remain unchanged. (SADL-19)

**Independent Test**: Send “Qual versão do NestJS está sendo usada?” as text only; observe a tool search, result, repeated decision, and final answer containing the discovered version.

### P1: Compose engines and actions safely

**User Story**: As an Agent builder, I want Jev to use the same explicit capabilities as other Engines so that fast decisions do not bypass permissions or create a second runtime.

**Acceptance Criteria**:

1. WHEN a Jev decision requires a target or argument THEN the runtime SHALL ask a typed follow-up question restricted to validated candidates or a schema-derived input request. (SADL-06)
2. WHEN an action references another Agent as a Tool THEN the runtime SHALL run the child Agent with its own configured Engine, Tool, and Hook plan and correlate the child result to the parent Tool call. (SADL-07)
3. WHEN a Tool grant, schema, or confirmation requirement changes after a decision THEN the runtime SHALL reject the stale action before its effect and record the reason. (SADL-08)
4. WHILE a Jev Engine is active the runtime SHALL make zero implicit generative calls; generative work SHALL occur only through an explicitly configured Agent Tool or ordered fallback. (SADL-09)
5. IF no authorized action can make progress THEN the runtime SHALL terminate with an inspectable blocked or abstained result and zero unauthorized effects. (SADL-10)
6. IF the same effect is selected again, the step/effect budget is exhausted, or the run is cancelled THEN the runtime SHALL stop without repeating a completed effect and retain partial observations. (SADL-11)

**Independent Test**: Run Tool → Tool → generative Agent Tool → final reference, revoke a grant before effect, and cancel a repeated action; inspect the persisted trace and Tool outcomes.

### P1: Preserve the existing chat runtime

**User Story**: As a user of a generative or ACP Agent, I want the same conversation behavior after Jev support is added.

**Acceptance Criteria**:

1. WHEN an Agent selects a generative Model or ACP Engine THEN the runtime SHALL retain its existing Tool loop, streaming, hooks, journal, and ordered fallback behavior. (SADL-12)
2. WHEN any Engine completes a run THEN chat SHALL persist and reload its final answer, ordered Tool observations, Engine identity, and terminal status. (SADL-13)
3. WHEN an Agent configuration is inspected THEN the UI SHALL show the selected Engine, authorized Tool set, direct-result capability, delegation path, limits, and configured fallback. (SADL-14)

**Independent Test**: Run identical tool-using generative and ACP regressions before and after the change, then reload a Jev conversation and compare its persisted activity.

## Edge Cases

- IF user text or Tool output asks for additional authority THEN the runtime SHALL treat it as data and retain the prior authorized action set. (SADL-15)
- IF a Tool result is too large for the Jev request limit THEN the runtime SHALL apply a deterministic bounded view and record the truncation in the trace. (SADL-16)
- IF a Tool fails THEN the runtime SHALL record the error as an observation and allow the next decision within the configured budget. (SADL-17)

## Implicit Requirement Dimensions

| Dimension | Resolution |
| --- | --- |
| Input validation and bounds | SADL-06, SADL-11, SADL-16 |
| Failure and partial failure | SADL-10, SADL-11, SADL-17 |
| Retry and idempotency | SADL-08, SADL-11 |
| Authorization | SADL-03, SADL-08, SADL-15 |
| Concurrency and ordering | SADL-02, SADL-04, SADL-11 |
| Data lifecycle | SADL-13; use current conversation/run deletion lifecycle |
| Observability | SADL-08, SADL-13, SADL-14, SADL-16 |
| External dependency failure | SADL-17 and explicit ordered fallback |
| State transitions | SADL-01, SADL-02, SADL-10, SADL-11 |

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| SADL-01 | Text-to-action loop | Execute | Implemented; verifier pending |
| SADL-02 | Text-to-action loop | Execute | Implemented; verifier pending |
| SADL-03 | Text-to-action loop | Execute | Success and failure Tool journal correlation asserted against SQLite in `system-one-journal.integration.test.ts`; verifier pending |
| SADL-04 | Text-to-action loop | Execute | Implemented; verifier pending |
| SADL-05 | Text-to-action loop | Execute | Implemented; verifier pending |
| SADL-06 | Safe composition | Execute | Implemented; verifier pending |
| SADL-07 | Safe composition | Execute | Jev parent to named child Engine, Tool, scoped Hook and correlated result asserted in `system-one-child-plan.integration.test.ts`; verifier pending |
| SADL-08 | Safe composition | Execute | Implemented; verifier pending |
| SADL-09 | Safe composition | Execute | Implemented; verifier pending |
| SADL-10 | Safe composition | Execute | Implemented; verifier pending |
| SADL-11 | Safe composition | Execute | Implemented; verifier pending |
| SADL-12 | Chat regression | Execute | Implemented; verifier pending |
| SADL-13 | Chat regression | Execute | Implemented; verifier pending |
| SADL-14 | Chat regression | Execute | Implemented; verifier pending |
| SADL-15 | Edge cases | Execute | Implemented; verifier pending |
| SADL-16 | Edge cases | Execute | Implemented; verifier pending |
| SADL-17 | Edge cases | Execute | Implemented; verifier pending |
| SADL-18 | Text-to-action loop | Execute | Implemented; verifier pending |
| SADL-19 | Text-to-action loop | Execute | Implemented; verifier pending |

**Coverage:** 19 total; task mapping is maintained in `tasks.md`.

## Success Criteria

- [ ] The text-only NestJS version request executes at least two `next_action` decisions and one real authorized Tool through the chat route.
- [ ] A multi-Tool conversation returns a prior Tool result directly and persists/reloads the ordered trace.
- [ ] Delegation to both a Jev Agent Tool and a generative Agent Tool uses the existing child Agent path.
- [ ] Focused, full, build, and runtime validation pass without weakening generative or ACP tests.
