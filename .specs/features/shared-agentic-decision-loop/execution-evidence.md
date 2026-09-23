# System 1 decision loop: execution evidence

**State:** Local implementation complete. Independent Verifier and discrimination sensor pending. This is execution evidence, not the Verifier's `validation.md` or a PASS verdict.

## Requirement evidence

Each entry cites an assertion on the required outcome. The Verifier must check asserted values against `spec.md` independently.

| Requirement | Outcome evidence |
| --- | --- |
| SADL-01 | Plain text enters normal choice chat: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:40`; normal sequence selects `choice`: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:262`. |
| SADL-02 | First and later questions are all `next_action`: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:38`; later state contains ordered observations: `:42-43`. |
| SADL-03 | Live Tool invocation emits before/after and rejects stale grant, schema, input, or confirmation before effects: `test/integration/server/lilka/messages/system-one-tool-invocation.integration.test.ts:22-23,36-52,72-76`. Normal chat persists Tool stream parts: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:265-267`. E2E synthetic Tool definitions prove orchestration, not live permission storage. Journal parity has no separate located assertion here; Verifier must assess it. |
| SADL-04 | Tool output enters a later choice state: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:42-43`; Tool errors enter the next choice state: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:128-129`. |
| SADL-05 | The selected Tool result is rendered and reloaded: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:44-46`; terminal reference is persisted: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:263-269`. |
| SADL-06 | Typed argument choice is restricted to offered values: `test/unit/server/lilka/modules/messages/outbound/adapters/typesafe-choice.codec.test.ts:36-55`; open input waits before effect, validates resumed values, and reconstructs after restart: `test/integration/server/lilka/messages/system-one-checkpoint.integration.test.ts:62-65,84-97`; `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:83-93`. |
| SADL-07 | Granted advisor Tool invokes the child executor with run correlation and feeds its result back into choice: `test/integration/server/lilka/messages/system-one-agent-chat.integration.test.ts:67-78`. Shared bridge asserts the child context: `test/integration/server/lilka/messages/system-one-agent-tool-invocation.integration.test.ts:34-47`. A focused named child Engine-plan test passes; the anonymous child Tool-plan test fails in the dirty checkout (see gate results). Child Tool/Hook plan parity is not verified end-to-end. |
| SADL-08 | Revoked grant, changed schema and unconfirmed execution have zero effects: `test/integration/server/lilka/messages/system-one-tool-invocation.integration.test.ts:36-52,72-73`; revoked Agent Tool delegation has zero effects: `test/integration/server/lilka/messages/system-one-checkpoint.integration.test.ts:167-169`. |
| SADL-09 | The ordinary choice model path bypasses the generative adapter, whose fixture throws if called: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:178-181,262`; the choice transport endpoint is asserted at `:361`. Explicit ordered fallback stays in the Agent sequence test: `test/unit/server/lilka/modules/messages/domain/services/agent-execution-sequence.test.ts:25`. |
| SADL-10 | Blocked outcome is visible with zero Tool effects: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:87-90`. |
| SADL-11 | Duplicate effect and step budget stop: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:155-167`; cancellation leaves zero effects: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:101-103`; restart resume executes once: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:89-93`. |
| SADL-12 | Focused generative adapter and ACP transport regressions passed 83 tests together with execution-sequence tests. Generative Tool cycle is asserted at `test/unit/server/lilka/modules/messages/outbound/adapters/ai.adapter.test.ts:535`; ACP generic completion at `test/unit/server/lilka/modules/messages/outbound/adapters/acp-stream.adapter.test.ts:280`. |
| SADL-13 | Persisted Engine identity, ordered observations, terminal source and answer: `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:263-269`; browser reload retains the direct Tool answer and default: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:44-46,57-62`. |
| SADL-14 | Inspector asserts choice actions, defaults, direct results, limits and fallback without credentials: `test/unit/server/lilka/modules/messages/domain/services/generic-runtime-inspection.test.ts:57-73`; existing Agent editor preserves the system prompt and saves defaults: `test/unit/client/lilka/features/workshop/agent-choice-prompt.dom.test.tsx:36-37,53-54`. |
| SADL-15 | User/Tool injections remain separate from trusted instructions: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-state.adapter.test.ts:29-32`; observation text does not become an action: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-snapshot.adapter.test.ts:23-25`. |
| SADL-16 | Large observation produces the same bounded view and trace on repeat: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-snapshot.adapter.test.ts:32-34`. |
| SADL-17 | Tool error is an observation on the next choice: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:128-132`. |
| SADL-18 | Exact configured default is selected before any Tool and persists across reload: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:57-62`; terminal source is asserted at `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:98-104`. |
| SADL-19 | Agent instructions remain in trusted `state.instructions.agent` while the text is in `state.userMessages`: `test/e2e/lilka/chat/system-one-chat.e2e.test.ts:39-41`; first/later instruction equality and injection separation: `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-state.adapter.test.ts:16-19,29-32`. |

## Gate results

| Check | Result |
| --- | --- |
| `validate_spec.py` and `validate_tasks.py` | Passed with 0 errors and 0 warnings. |
| Focused System 1 and UI tests | 38 passed, 0 failed, 163 assertions across 11 files. |
| Generative/ACP/sequence regressions | 83 passed, 1 pre-existing environment skip, 0 failed, 321 assertions. |
| Browser acceptance | 5 System 1 scenarios passed; 3 adjacent generative chat scenarios passed after the E2E fixture set an explicit model execution sequence. |
| `bun run typecheck` and `bun run build` | Passed in the shared checkout. The staged T14 index also passed typecheck in an isolated worktree. |
| `bun run generate:check` | Passed on clean commit `10f53b0ab` in an isolated worktree. The shared checkout intentionally retains a pre-existing dirty generated tRPC blob `1fae40b4e897f22c1c8566a8fe034f28819a1bee`; running this command there produces a diff and rewrites that file, so do not use the shared worktree result as a clean gate. |
| `bun run check` | Blocked at global Biome: 141 errors in the shared checkout, outside T14 owned files. Focused Biome on T14 files passed. |
| `bun run test` | Initial run stopped on stale shared test manifest. With `LILKA_REGENERATE_MANIFEST=true`, 1189/1194 batches passed; five existing test files failed amid concurrent changes (`i18n`, generation use case, cognitive child, subagent executor, Tool builder). The manifest remains a pre-existing dirty file and was not staged. |
| `bun run test:e2e` | First shared run exposed the default Agent's legacy E2E fixture without an execution sequence; T14 fixed it and eight focused browser tests passed. A subsequent full rerun could not start because the concurrently dirty Hook+Action `ScopedConversationContextPlanExecutor` has an unresolved Nest dependency at index 0. The full E2E gate is unverified. |
| Child Agent plan adequacy | Focused `named child uses its own Engine plan` and child lifecycle correlation tests passed. `bun run test:bounded -- bun test test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-child-execution.test.ts -t 'anonymous child executes a frozen Engine plan'` fails with `ENGINE_OPERATION_UNSUPPORTED: loop: child_runtime_unavailable` at `src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts:420` in the concurrently dirty checkout. Verifier must rerun on clean HEAD/scratch; if it also fails there, this is a feature fix task. |
| Real TypeSafe Jev request | Not run. Deterministic local choice transport passed; provider credentials and external provider behavior are separate proof. |

## Ownership and remaining verification

The T14 browser ToolSet is intentionally synthetic and only checks the end-to-end choice loop, stream and persistence. Live grant, schema, confirmation and Hook behavior are covered by focused integration tests above. The independent Verifier should check this split and run the discrimination sensor. No push, deploy, remote operation or real provider request occurred.
