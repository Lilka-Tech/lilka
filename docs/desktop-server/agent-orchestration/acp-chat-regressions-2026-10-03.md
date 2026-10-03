# ACP capability and chat regressions — 2026-10-03

## Scope and behavior

Action Surface controls System 1 agents only. Generative System 2 and ACP retain named tools, declared schemas, permissions and configured discovery modes. ACP receives authorized Lilka tools through `lilka-workspace`, alongside independent provider tools; an empty Lilka attachment list does not establish absence of provider capabilities. Capability questions must answer the categories requested, without appending an environment or memory inventory.

Tool cards keep the complete name on a separate wrapping line. Choice/generation classifications and their explanations apply only to System 1. Action Surface telemetry stays in collapsed execution activity without breaking streamed words or Markdown. Real tool calls retain their ordering.

The first send keeps the composer mounted. The new conversation remains selected while the sidebar catches up, and its pending prompt is displayed through initial history hydration. React StrictMode effect replay no longer resets the optimistic message or starts generation twice. Conversation changes still reset stream state.

## Validation

- Full TypeScript check passes in the working checkout and in the isolated commit snapshot.
- Runtime tests cover AI SDK named tool execution through the final answer, ACP transport, actual MCP stdio, permission revocation, schema validation, orchestration routes and capability context.
- Chat regressions use real `MessagesList` and `useConversationStream` under StrictMode, with only network calls mocked. Additional DOM tests cover composer identity, prompt hydration, Markdown continuity and readable tool names.
- System 1 integration coverage confirms discovery/materialization, skills, provider limits and checkpoint/resume behavior.
- Real Firefox validation with Kiro ACP lists the actual Lilka tools and provider capabilities without Action Surface or unsolicited project/environment details. A 20 ms DOM sampler recorded 3,342 samples with zero missing composers and zero missing user prompts after first appearance, through creation, streaming and completion. The result survived reloading the conversation.
- One existing native-terminal sandbox test is skipped when that sandbox is unavailable; it is not reported as verified.

## Development runtime recovery

The long-lived Bun watch backend failed spawning Kiro, Copilot and `/usr/bin/which` with `EBADF`, while holding 10,000 numeric descriptors. The supervised backend was restarted. Kiro session creation and the real chat then succeeded. This recovery does not establish that a watcher descriptor leak has been permanently fixed; no ACP process-manager workaround was introduced.

## Checkout provenance

The checkout contained earlier uncommitted feature changes. The commit was prepared from an alternate index using the task delta, then validated in an isolated snapshot. Earlier edits and generated local state are preserved in the working checkout. No PR, merge or deployment is part of this change.
