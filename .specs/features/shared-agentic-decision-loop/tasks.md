# Shared Agentic Decision Loop — Tasks

## Execution Protocol

Execute with the `tlc-spec-driven` skill, including its per-task verification, atomic Conventional Commits, independent Verifier and discrimination sensor. Preserve concurrent changes; stage only owned hunks.

**Design:** `.specs/features/shared-agentic-decision-loop/design.md`
**Status:** T1–T18 implemented locally; independent re-verification pending.

## Test Coverage Matrix

> Generated from `CONTRIBUTING.md`, `docs/DEVELOPMENT.md`, `.github/workflows/ci.yml`, `package.json`, and existing tests in `test/unit/server/lilka`, `test/integration/server/lilka`, and `test/e2e/lilka`. Existing tests sampled: model entity/seed, agent DTO/router, Tool builder, AI adapter, Hook lifecycle, message router, and agent/chat E2E. Expectations also cover every SADL acceptance criterion and listed edge case.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| ---------- | ------------------ | -------------------- | ---------------- | ----------- |
| Domain model, codec, choice loop | unit | Each relevant SADL criterion and branch; invalid choice, bounds, cancellation, failure, and authorization cases | `test/unit/server/lilka/**/*.test.ts` | `bun run test:bounded -- bun test <focused-file>` |
| Tool bridge, persistence, run orchestration | integration | Authorized and denied calls, stale grants, hooks, journal, retry, resume, fallback, persistence | `test/integration/server/lilka/**/*.test.ts` | `bun run test:bounded -- bun test <focused-file>` |
| UI and API configuration | unit + integration | Valid/invalid configuration, round trip, defaults, existing model/ACP behavior | `test/unit/client/lilka/**/*.test.tsx`, `test/integration/server/lilka/**/*.test.ts` | `bun run test:bounded -- bun test <focused-file>` |
| User chat journey | e2e | Text-only request, multiple Tools, direct result, default before Tool, blocked/denied, cancellation, reload | `test/e2e/lilka/**/*.e2e.test.ts` | `bun run test:e2e` |

## Gate Check Commands

> Derived from package scripts and contributor/CI guidance. Focused paths are substituted per task. Full/build gates may expose unrelated concurrent changes; record those separately.

| Gate Level | When to Use | Command |
| ---------- | ----------- | ------- |
| Quick | Unit-only task | `bun run test:bounded -- bun test <focused-file>` |
| Full | Integration or UI task | `bun run test:bounded -- bun test <focused-file>` plus relevant adjacent regression files |
| Build | End of phase and final acceptance | `bun run check && bun run test && bun run build`; final phase also `bun run test:e2e` and `bun run generate:check` |

## Execution Plan

Phases and tasks run sequentially. The arrows below show immediate within-phase dependencies; every first task also depends on the preceding phase's final task.

- Phase 1 — catalog and configuration: T1 → T2 → T3 → T4
- Phase 2 — action runtime: T5 → T6 → T7 → T8 → T9 → T10
- Phase 3 — chat integration: T11 → T12 → T13
- Phase 4 — user acceptance: T14 → T15
- Phase 5 — verifier fixes: T16 → T17 → T18

## Task Breakdown

### Phase 1: Catalog and configuration

### T1: Add explicit model interaction kind
**Status:** Complete
**What:** Persist `generative | choice` with a generative default and expose it through the existing model DTO.
**Where:** `src/server/lilka/models`
**Depends on:** None
**Reuses:** ModelEntity and model router/DTO patterns
**Requirement:** SADL-01, SADL-09, SADL-12
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Existing models read as generative; choice round trips through the model API; invalid values fail; relevant model tests pass at the Full gate.
**Tests:** integration
**Gate:** full
**Commit:** `feat(models): expose model interaction kind`

### T2: Register Jev as a choice model
**Status:** Complete
**What:** Make the TypeSafe seed publish Jev with the choice capability and correct non-generative metadata.
**Where:** `src/server/lilka/models/inbound/seed`
**Depends on:** T1
**Reuses:** TypeSafe connectivity probe and seed patterns
**Requirement:** SADL-01, SADL-09
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Seed is idempotent, existing model metadata survives, Jev is selectable, and seed integration tests pass at the Full gate.
**Tests:** integration
**Gate:** full
**Commit:** `feat(models): register Jev choice engine`

### T3: Persist Agent default responses
**Status:** Complete
**What:** Add bounded, stable-ID default responses to Agent configuration and portable round trips.
**Where:** `src/server/lilka/agents`
**Depends on:** T2
**Reuses:** AgentEntity, configuration DTO, copy/export paths
**Requirement:** SADL-18
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Create/update/copy/export/import preserve entries; duplicate IDs and over-limit text fail; empty default works; integration tests pass at the Full gate.
**Tests:** integration
**Gate:** full
**Commit:** `feat(agents): configure default responses`

### T4: Implement TypeSafe choice codec
**Status:** Complete
**What:** Encode the `next_action` candidate set and decode only offered IDs, with typed follow-up choices.
**Where:** `src/server/lilka/messages/outbound/adapters/typesafe-choice.codec.ts`
**Depends on:** T3
**Reuses:** Existing TypeSafe decision transport
**Requirement:** SADL-02, SADL-06, SADL-09
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** First and later decisions use one contract; invalid IDs/arguments fail closed; no score or generative request is sent; colocated unit tests and Quick gate pass.
**Tests:** unit
**Gate:** quick
**Commit:** `feat(messages): encode Jev next-action choices`

### Phase 2: Action runtime

### T5: Map Agent instructions to Jev choice state
**Status:** Complete
**What:** Compose trusted `state` from the effective Agent system prompt and applicable instruction blocks for every Jev choice, with user text and Tool observations kept separate.
**Where:** `src/server/lilka/messages/outbound/adapters/system-one-state.adapter.ts`
**Depends on:** T4
**Reuses:** AiAdapter prompt-context composition and TypeSafe choice codec
**Requirement:** SADL-19, SADL-02, SADL-15
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** First and later `next_action` requests carry the effective instructions; empty prompt, refreshed observations, user prompt injection and Tool prompt injection are tested; the generative system-message path stays unchanged; unit tests and Quick gate pass.
**Tests:** unit
**Gate:** quick
**Commit:** `feat(messages): map Agent instructions to choice state`

### T6: Build authorized decision snapshot
**Status:** Complete
**What:** Derive current action candidates, defaults and bounded observations from the Agent Tool catalog.
**Where:** `src/server/lilka/messages/outbound/adapters/system-one-snapshot.adapter.ts`
**Depends on:** T5
**Reuses:** ToolSetBuilderAdapter and prepared context
**Requirement:** SADL-02, SADL-15, SADL-16, SADL-18
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Only authorized actions appear; untrusted text cannot add authority; truncation is deterministic and traced; unit tests and Quick gate pass.
**Tests:** unit
**Gate:** quick
**Commit:** `feat(messages): build bounded choice snapshots`

### T7: Share ordinary Tool invocation
**Status:** Complete
**What:** Extract one invocation path for direct/progressive Tools with live grant, schema, confirmation, Hook, and journal checks.
**Where:** `src/server/lilka/messages/outbound/adapters/tool-invocation.adapter.ts`
**Depends on:** T6
**Reuses:** ToolHookLifecycleService and ToolSetBuilderAdapter
**Requirement:** SADL-03, SADL-08, SADL-15, SADL-17
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Changed grant/schema or missing confirmation rejects before effects; success and error retain normal Hook/journal behavior; integration tests and Full gate pass.
**Tests:** integration
**Gate:** full
**Commit:** `refactor(messages): share guarded Tool invocation`

### T8: Share Agent-as-Tool invocation
**Status:** Complete
**What:** Route advisor and subagent Tool calls through a common bridge used by generative and choice adapters.
**Where:** `src/server/lilka/messages/outbound/adapters/agent-tool-invocation.adapter.ts`
**Depends on:** T7
**Reuses:** AiAdapter advisor/subagent interception and child Agent executors
**Requirement:** SADL-07, SADL-12
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Parent/child correlation, child Engine/Tool/Hook plan, denial and generative regression are covered by integration tests; Full gate passes.
**Tests:** integration
**Gate:** full
**Commit:** `refactor(messages): share Agent Tool invocation`

### T9: Implement System 1 action loop
**Status:** Complete
**What:** Repeat choice, effect, observation and choice until a selected terminal answer or bounded stop.
**Where:** `src/server/lilka/messages/outbound/adapters/system-one-engine.adapter.ts`
**Depends on:** T8
**Reuses:** Choice codec, snapshot and Tool bridges
**Requirement:** SADL-01, SADL-02, SADL-04, SADL-05, SADL-10, SADL-11, SADL-17, SADL-18
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Multiple Tools work; direct/default responses contain no generated prose; errors reenter choice; duplicate effects, budget, cancellation and blocked state stop safely; unit tests and Quick gate pass.
**Tests:** unit
**Gate:** quick
**Commit:** `feat(messages): execute bounded System 1 loop`

### T10: Support resumable input
**Status:** Complete
**What:** Connect `ASK_USER` to the normal run checkpoint and validate resumed choice inputs.
**Where:** `src/server/lilka/messages/domain/services/system-one-checkpoint.service.ts`
**Depends on:** T9
**Reuses:** ClosedExecutionCheckpointService contracts
**Requirement:** SADL-06, SADL-11, SADL-13
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Wait/resume are atomic; stale or wrong-owner input is rejected; completed effects are not replayed; integration tests and Full gate pass.
**Tests:** integration
**Gate:** full
**Commit:** `feat(messages): resume System 1 input safely`

### Phase 3: Chat integration

### T11: Dispatch the choice adapter in the normal run
**Status:** Complete
**What:** Select the System 1 adapter for a choice ModelEntity within the existing model attempt.
**Where:** `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts`
**Depends on:** T10
**Reuses:** Existing Engine sequence, stream collector, fallback and cancellation
**Requirement:** SADL-01, SADL-09, SADL-12
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Text-only chat reaches Jev, generative/ACP paths stay intact, fallback is ordered and explicit, and integration regressions pass at the Full gate. Preserve concurrent edits in this file.
**Tests:** integration
**Gate:** full
**Commit:** `feat(messages): dispatch choice models in normal chat`

### T12: Persist and render terminal outcomes
**Status:** Complete
**What:** Map direct Tool results, defaults and blocked outcomes into normal stream, journal and saved messages.
**Where:** `src/server/lilka/messages`
**Depends on:** T11
**Reuses:** MessageStreamChunk, AssistantGenerationResult and conversation reload
**Requirement:** SADL-05, SADL-10, SADL-13, SADL-18
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Reload preserves answer, ordered observations, Engine identity and terminal status; malformed result references fail; integration tests and Full gate pass.
**Tests:** integration
**Gate:** full
**Commit:** `feat(messages): retain choice outcomes in chat`

### T13: Show choice capability and Agent configuration
**Status:** Complete
**What:** Expose Jev, authorized actions, direct results, limits, fallback and default responses in Agent editor/inspector.
**Where:** `src/client/lilka`
**Depends on:** T12
**Reuses:** Existing Agent editor and AgentRuntimeInspector presentation
**Requirement:** SADL-14, SADL-18
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** UI edits defaults and visibly explains the selected Engine and permissions; the existing system prompt editor and stored field stay the same for Jev and generative models; client unit tests and API integration regression pass at the Full gate.
**Tests:** integration
**Gate:** full
**Commit:** `feat(agents): inspect and edit choice behavior`

### Phase 4: User acceptance

### T14: Prove the user journeys
**Status:** Complete
**What:** Add deterministic end-to-end scenarios for ordinary text and the complete choice loop.
**Where:** `test/e2e/lilka/chat/system-one-chat.e2e.test.ts`
**Depends on:** T13
**Reuses:** Existing chat and Agent E2E fixtures
**Requirement:** SADL-01 through SADL-19
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** NestJS version lookup using a Tool, multi-step work, default before Tool, direct result, Agent Tool, denial, cancellation and reload scenarios pass; E2E gate passes.
**Tests:** e2e
**Gate:** build
**Commit:** `test(messages): cover System 1 chat journeys`

### T15: Reconcile traceability and final gates
**Status:** Complete; independent feature verification pending
**What:** Record actual evidence for every acceptance criterion and resolve discovered regressions before completion.
**Where:** `.specs/features/shared-agentic-decision-loop`
**Depends on:** T14
**Reuses:** Spec traceability and skill validation scripts
**Requirement:** SADL-01 through SADL-19
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Spec/design/tasks/decision log agree; build gate, E2E, generation check and optional real Jev probe are recorded distinctly, including blockers and exact evidence.
**Tests:** none
**Gate:** build
**Commit:** `docs(spec): verify System 1 decision loop`

### Phase 5: Verifier fixes

### T16: Prove ordinary Jev Tool journal correlation
**Status:** Complete
**What:** Exercise a real choice Tool invocation through normal chat and inspect persisted Tool call, result and failure records.
**Where:** `test/integration/server/lilka/messages`, `src/server/lilka/messages` only if the assertion exposes a runtime defect
**Depends on:** T15
**Reuses:** Normal conversation run, TypeSafe choice fixture and ExecutionJournalService
**Requirement:** SADL-03, SADL-17
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** An authorized Tool success and failure each retain the ordinary lifecycle and a persisted call/result or call/error pair with matching Tool and model call IDs; the parent conversation result remains readable; focused integration and adjacent regressions pass.
**Tests:** integration
**Gate:** full
**Commit:** `test(messages): prove Jev Tool journal correlation`

### T17: Prove child Agent plan through Jev Agent Tool
**Status:** Complete
**What:** Exercise a Jev-selected Agent Tool whose child runs its own Engine, Tool and Hook configuration.
**Where:** `test/integration/server/lilka/messages`, `src/server/lilka/hooks/application/runtime`, `src/server/lilka/messages/outbound/adapters`
**Depends on:** T16
**Reuses:** AgentToolInvocationAdapter, child executor and Hook lifecycle
**Requirement:** SADL-07, SADL-12
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** The child uses its own Engine and Tool, executes its own Hook, and returns a result correlated to the parent's selected Tool call; parent configuration does not replace the child plan; focused integration and adjacent regressions pass.
**Tests:** integration
**Gate:** build
**Commit:** `test(messages): prove Jev child Agent plan`

### T18: Prove generative/ACP chat and the visible Agent inspector
**Status:** Complete
**What:** Exercise ordinary generative and ACP chat through streaming and persisted reload, and show the complete choice runtime plan in the actual Workshop Agent Runtime tab.
**Where:** `test/e2e/lilka/chat`, `test/e2e/lilka/fixtures/acp-stub-agent.mjs`, `src/client/lilka/features/workshop/editors/agents`, `src/client/lilka/features/projects/harness/sections`
**Depends on:** T17
**Reuses:** Normal chat E2E server, real ACP stream adapter, Agent runtime query and operation matrix
**Requirement:** SADL-12, SADL-14
**Tools:** local repository tools; skill `tlc-spec-driven`
**Done when:** Generative Tool cycle, streaming and reload, and ACP JSON-RPC streaming and reload pass through normal chat; Workshop Runtime shows the selected choice Engine, authorized Tool IDs, direct Tool result, delegation path, defaults, limits and fallback together from the live inspector query; focused browser, DOM and TypeScript checks pass.
**Tests:** e2e + unit
**Gate:** build
**Commit:** `test(agents): prove runtime inspector and engine regressions`

## Feature Closure

After T15 is committed, a fresh Verifier independently checks every SADL criterion against asserted outcomes, runs the discrimination sensor, and writes `validation.md`. Feature closure requires `validate_state.py` to pass on that report. This step is outside T15 so the task records evidence before the Verifier reviews it.

## Phase Execution Map

```text
Phase 1: T1 → T2 → T3 → T4
Phase 2: T5 → T6 → T7 → T8 → T9 → T10
Phase 3: T11 → T12 → T13
Phase 4: T14 → T15
Phase 5: T16 → T17 → T18
```

## Task Granularity Check

| Tasks | Scope | Status |
| --- | --- | --- |
| T1–T4, T5 | One model/configuration or decision contract each | ✅ |
| T7–T10 | One invocation or loop/checkpoint adapter each | ✅ |
| T11–T13 | One chat integration or Agent presentation outcome each | ✅ |
| T14–T15 | One acceptance suite or evidence reconciliation each | ✅ |
| T16–T18 | One verifier gap per task | ✅ |

## Diagram-Definition Cross-Check

| Task | Depends On | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | None | ✅ |
| T2–T15 | Immediately preceding task in execution order | Corresponding arrow, including cross-phase edges | ✅ |
| T16–T18 | Immediately preceding task in execution order | Corresponding arrow, including cross-phase edges | ✅ |

## Test Co-location Validation

| Task | Code Layer | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1–T3 | Model/config API and seed | integration | integration | ✅ |
| T4, T5, T6 | Codec, instruction state and snapshot | unit | unit | ✅ |
| T7–T8 | Tool bridges | integration | integration | ✅ |
| T9 | Choice loop | unit | unit | ✅ |
| T10–T12 | Checkpoint/chat integration | integration | integration | ✅ |
| T13 | UI and API configuration | unit + integration | integration, with both test sets in Done when | ✅ |
| T14 | Chat journey | e2e | e2e | ✅ |
| T15 | Specification evidence only | none | none | ✅ |
| T16–T17 | Tool journal and child Agent runtime | integration | integration | ✅ |
