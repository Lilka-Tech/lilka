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

## Follow-up — 2026-10-04

Assistant responses expose a copy action on response hover or keyboard focus; touch surfaces keep it available. Copying preserves answer Markdown and excludes reasoning and tool payloads. User bubbles have a contrasting background and border. Markdown lists explicitly restore disc/decimal markers after the CSS reset and preserve ordered-list starting numbers.

The real Kiro `pwd` request stalled before shell execution because the ACP adapter ignored incoming JSON-RPC requests with string IDs. Kiro logged that its `session/request_permission` response never arrived. Incoming initialization, prompt and discovery requests now preserve number or string IDs in success/error replies, and interactive question IDs support reversible string encoding.

Firefox confirmed copy opacity 0 outside the response and 1 on hover/focus, plus visible disc markers for the existing tool list. In conversation `48564102-f604-4701-83ff-a07d309b2588`, run `e9405fa4-332f-497c-8f23-07d77cc0c67b` completed: tool call at 13:28:40.157 UTC and result at 13:28:40.539 UTC (382 ms), workspace output, exit code 0, no timeout, and final answer visible in chat. The earlier stalled attempt was cancelled; another pre-fix attempt was interrupted by the development runtime restart.

Kiro's transient `Running: @server/tool` title is normalized to the stable MCP name. Historical completed calls display a completion caption rather than retaining the provider's running text. Firefox confirmed `@lilka-workspace/shell_print_work_directory · Completed` for the successful call.

The final isolated staged snapshot passed 88 focused chat/ACP tests and TypeScript checking. One existing native terminal sandbox test remained skipped because that sandbox is unavailable; it is not counted as verified. Tests cover string-ID permissions (allow/deny), method/error replies, interactive question ID round-tripping, Markdown list markers/start numbers, clipboard behavior and completed tool captions.

## Terminal indicator follow-up

The user reported a completed persisted `pwd` answer followed by a duplicate partial tool bubble and an active-work indicator. Current server inspection confirmed the run was completed with no active generation. This is a client stream ownership defect: late callbacks and asynchronous subscription recovery can publish an obsolete stream in the same conversation after settlement. A detached surface can also leave subscription callbacks closed over a disposed attachment effect.

Stream callbacks now retain a specific owner across surface visibility changes and lose authority on settlement or replacement. Settled transports are unsubscribed; late events, asynchronous recovery and delayed transcript clears cannot revive or overwrite another run. The subscription attachment effect's disposal flag remains scoped to attachment discovery, rather than invalidating its still-owned live callbacks.

Two regression scenarios failed on the previous commit and passed after correction: old callbacks/recovery overwriting the next response, and an attached run completing while the chat surface is hidden. Real Firefox validation after a full reload completed run `078f2792` with no active indicator or Stop button; the saved assistant response remained visible with the workspace path, exit code 0 and completed tool caption. An initial hot-reload test was discarded because adding a hook changed the development renderer's hook order; validation was repeated after reloading the page.

The isolated final staged snapshot passed 13 focused stream, cancellation, queue and initial-message continuity tests, plus TypeScript checking.

## Completed response handoff follow-up

The final answer could go blank between streaming settlement and transcript hydration. The old send path cleared streaming after any fetch resolution (including stale/failing reads) or after 800 ms, without confirming that the query observer had received the assistant row. The new DOM regression reproduced an empty answer after 900 ms on the preceding commit.

Settlement now atomically retains a local terminal response before clearing streaming. The local response preserves the ordered stream events and survives slow/failed transcript reads and the next send. It is replaced by the durable assistant message for the same generation run and removed from local state after terminal history arrives. These are presentation-only rows; no conversation write is added. Activity ends separately from transcript hydration. Error/cancelled outcomes are retained accurately, and explicit detach/cancel callbacks do not manufacture completed answers.

Focused stream, cancellation, queue and initial-send continuity tests passed (16 tests), including delay beyond 800 ms, failed hydration, next-send preservation, authoritative row deduplication and terminal outcomes. TypeScript checking passed.

The isolated staged snapshot passed the same 16 focused tests and TypeScript checking. Firefox confirmed the final `pwd` response remains visible with completed tool state and no Stop button after history hydration. The delayed-hydration DOM regression is the direct proof of the blank interval and its correction; the browser confirms the real final presentation.
