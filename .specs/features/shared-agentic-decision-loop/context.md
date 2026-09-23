# Shared Agentic Decision Loop Context

**Gathered:** 2026-09-22
**Spec:** `.specs/features/shared-agentic-decision-loop/spec.md`
**Status:** Decisions incorporated in the approved design and local implementation; independent verification pending

## Feature Boundary

System 1 is a selectable Engine on the existing Agent. It accepts the ordinary chat message, chooses how to make progress using authorized Tools, observes each result, and repeats. The Agent's configuration, Tool grants, hooks, context, journal, stream, and lifecycle remain the source of authority.

## AD-024: Durable Decision

The Agent remains the same Agent. A System 1 Engine adapter receives ordinary user text and selects `next_action` by `choice` on every step. Each authorized Tool result becomes an observation for the next `choice`. A configured default response can end the run before any Tool executes. `score` is outside this feature. This record mirrors AD-024 in the local `.specs/STATE.md`, which also contains decisions for other concurrent features.

## Confirmed Product Decisions

1. The first user message goes straight to the same `choice` for the next action that later iterations use. There is no special initial classifier or structured user input.
2. Work that needs information or an effect proceeds through authorized Tools. A configured default response may end the run without a Tool call. System 1 does not need to generate prose to act.
3. The available choices come from the normal Agent's configured/authorized Tools, not a browser-only action list or a hard-coded task recipe.
4. Tool results return to the decision context. The Agent can call another Tool, select a prior Tool result as the final answer, or select a configured default response. The default response is selectable even when there is no prior Tool result.
5. System 1 is an Engine adapter appended to the existing Agent model. It is not a separate kind of Agent or a parallel closed executor.
6. The `jev-ultrafast` project is a reference for dynamic operation and target choices plus repeated observation/action. Lilka generalizes that pattern from browser controls to its Tool catalog.
7. `choice` is the System 1 decision primitive for this feature. The earlier mention of `score` was a mistake and creates no requirement.
8. The Agent editor keeps its existing `systemPrompt` field. A generative Engine receives the effective instructions through its system-message path; Jev receives their equivalent as trusted `state` on every `next_action` choice, including the first. The original user message and Tool outputs remain separately identified as untrusted data.

## Resolved Configuration Shape

- Default responses are explicit Agent-level outputs with stable UUIDs, labels and text. The existing Agent editor manages them; Jev offers them as terminal choices, including before a Tool call.

## Reference and Limits

[`jev-ultrafast`](https://github.com/browser-use/jev-ultrafast) presents the current page as indexed actions, asks TypeSafe for an operation and operation-specific target, executes only a currently supported target, then observes again. Its optional small LLM writes text for `TYPE_TEXT`; this is a reference for explicit delegation, not authorization for hidden generation in Lilka. Its `DONE` selection is not itself proof that the goal succeeded.

## Earlier Drafts

The preliminary `design.md` and `tasks.md` written before AD-024 were removed. They assumed a broad shared action driver and treated `score` as potentially in scope. The approved design uses the Engine adapter seam described in AD-024.
