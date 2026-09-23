# Configurable System 1 Loop Tasks

## Execution Protocol

Implement with `tlc-spec-driven`: one tested task and one atomic Conventional Commit at a time. An independent Verifier checks the complete feature and a behavior mutation after the last task. Only this feature's owned files may be staged; the shared checkout contains unrelated work.

**Design:** `.specs/features/configurable-system-one-loop/design.md`
**Status:** Implemented and independently verified, 2026-09-23. See `validation.md`.

## Test Coverage Matrix

> Generated from `CONTRIBUTING.md`, `package.json`, existing `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts`, `test/integration/server/lilka/messages/system-one-chat.integration.test.ts`, `test/integration/server/lilka/agents/agents.router.integration.test.ts`, and `test/e2e/lilka/chat/system-one-chat.e2e.test.ts`. The spec sets the outcome target; existing tests set the local style and location floor.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Graph contract, preset, transition logic, provider codec | unit | Each applicable CSOL outcome and error branch, including deletion and nonexclusive Noul | `test/unit/server/lilka/modules/messages/**` | `bun run test:bounded -- bun test <focused-file>` |
| Agent persistence and run integration | integration | Save/reload, current preset equivalence, custom graph execution, failure and authorization paths | `test/integration/server/lilka/{agents,messages}/**` | `bun run test:bounded -- bun test <focused-file>` |
| Diagram editor and Agent creation | unit plus browser e2e | Form fields, connection/priority edits, save/reload, keyboard interaction, run inspection | `test/unit/client/**`, `test/e2e/lilka/**` | `bun run test:bounded -- bun test <focused-file>`; `bun run test:e2e` |
| Entity/config only | build | Schema validation and typecheck | n/a | `bun run typecheck` |

## Gate Check Commands

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | Contract, provider, pure runner, UI unit task | `bun run test:bounded -- bun test <focused-file> && bun run typecheck` |
| Full | Persistence, runtime, and browser integration task | `bun run test:bounded -- bun test <focused-file> && bun run typecheck`; browser tasks add `bun run test:e2e` with a focused test filter |
| Build | End of a phase and final pre-verifier gate | `bun run check && LILKA_TEST_RUN_MUTATION=false LILKA_REGENERATE_MANIFEST=true bun run test` in an isolated feature worktree; retain the full sharded suite and run the feature discrimination sensor at final verification |

The repository-wide Stryker pass stalled at `166/338` mutants on 2026-09-23. Its configured mutation targets are outside this System 1 feature. This Build gate records that exception explicitly; the mutation suite remains a separate repository gate, and no feature tests are skipped.

## Execution Plan

Phases run sequentially; each task depends on its immediately preceding task. This keeps a testable vertical contract at every commit.

### Phase 1: Graph foundation

```
T1 → T2 → T3 → T4
```

### Phase 2: Runtime

```
T5 → T6 → T7 → T8
```

### Phase 3: Agent and interface

```
T9 → T10 → T11 → T12
```

### Phase 4: Acceptance

```
T13 → T14
```

## Task Breakdown

#### Phase 1: Graph foundation

### T1: Define the provider-neutral decision graph contract ✅

**What:** Add versioned graph/node/edge schemas and bounded validation errors.
**Where:** `src/server/shared/types/decision-graph.ts`
**Depends on:** None
**Reuses:** Existing Zod contracts in `src/server/shared/types/operational-result.ts`.
**Requirement:** CSOL-06, 07, 08, 09, 15, 17, 23
**Done when:** Valid typed graphs parse; duplicate IDs, dangling edges, overlapping Score ranges, and unbounded structures reject with field paths; at least 7 outcome tests pass.
**Tests:** unit, co-located `test/unit/server/lilka/modules/messages/decision-graph.contract.test.ts`
**Gate:** quick

### T2: Materialize the legacy loop as an editable preset ✅

**What:** Construct the current Tool/default/result/blocked/argument/repeat flow as graph data.
**Where:** `src/server/lilka/messages/domain/services/system-one-graph-preset.ts`
**Depends on:** T1
**Reuses:** `SystemOneSnapshotAdapter` and `TypeSafeChoiceCodec` catalog semantics.
**Requirement:** CSOL-01, 02, 03
**Done when:** The preset exposes every existing route as graph data; deleting its repeat edge removes the only success repeat route (runtime absence is verified again in T5); at least 4 outcome tests pass.
**Tests:** unit, co-located `test/unit/server/lilka/modules/messages/domain/services/system-one-graph-preset.test.ts`
**Gate:** quick

### T3: Normalize typed provider questions and answers ✅

**What:** Extend the provider-neutral question port and TypeSafe adapter for Choice, Noul, and Score.
**Where:** `src/server/lilka/messages/outbound/adapters/typesafe-question.codec.ts`
**Depends on:** T2
**Reuses:** Existing `TypeSafeChoiceCodec` and operational answer schemas.
**Requirement:** CSOL-06, 07, 08, 11, 16, 23
**Done when:** All three kinds round-trip; malformed probabilities, unknown options, unsupported kinds, and abstentions are explicit; at least 7 outcome tests pass.
**Tests:** unit, co-located `test/unit/server/lilka/modules/messages/outbound/adapters/typesafe-question.codec.test.ts`
**Gate:** quick

### T4: Resolve matching routes deterministically ✅

**What:** Implement graph transition selection, including multiple matching Noul and terminal priority.
**Where:** `src/server/lilka/messages/domain/services/decision-graph-router.ts`
**Depends on:** T3
**Reuses:** Graph contract from T1.
**Requirement:** CSOL-09, 10, 13, 14, 16
**Done when:** Routes process by priority and stable ID; terminal stops later routes; missing routes error visibly; at least 6 outcome tests pass.
**Tests:** unit, co-located `test/unit/server/lilka/modules/messages/domain/services/decision-graph-router.test.ts`
**Gate:** build

#### Phase 2: Runtime

### T5: Run configured questions over one state snapshot ✅

**What:** Replace hard-coded `next_action` selection with graph question evaluation and route traversal. Keep graph state and node handlers in a separate runner behind the adapter’s narrow provider/Tool port; this split is required by the repository quality gate.
**Where:** `src/server/lilka/messages/outbound/adapters/system-one-engine.adapter.ts`, `src/server/lilka/messages/outbound/adapters/system-one-graph-runner.ts`
**Depends on:** T4
**Reuses:** Existing Tool executor, observation state, checkpoints, and duplicate-effect guard.
**Requirement:** CSOL-02, 03, 05, 10, 12, 13, 14, 16, 17
**Done when:** Preset parity, deletion behavior, two matching Noul routes, Tool revalidation, termination, cancellation, and budget outcomes pass; at least 8 outcome tests pass.
**Tests:** unit, extend `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts`
**Gate:** quick

### T6: Connect Engine capabilities and typed provider transport ✅

**What:** Expose supported question kinds on models and dispatch normalized requests through the TypeSafe adapter. Companion model capability helper and seed metadata declare Jev's three question kinds.
**Where:** `src/server/lilka/messages/outbound/adapters/system-one-chat.adapter.ts`
**Depends on:** T5
**Reuses:** Existing authentication and `/v1/systemone` transport.
**Requirement:** CSOL-11, 16, 22, 23
**Done when:** Unsupported questions stop before provider request; typed questions reach the adapter; failed transport follows configured error behavior; at least 4 integration outcomes pass.
**Tests:** integration, extend `test/integration/server/lilka/messages/system-one-chat.integration.test.ts`
**Gate:** full

### T7: Persist Agent graph revisions ✅

**What:** Add graph persistence and API validation to Agent create/update/read paths. Companion DTO and create/update use cases enforce the graph contract before writes.
**Where:** `src/server/lilka/agents/domain/entities/agent.entity.ts`
**Depends on:** T6
**Reuses:** Existing Agent Zod columns and DTO/create/update paths.
**Requirement:** CSOL-03, 05, 18, 20
**Done when:** Create/update/read round-trip preserves graph and revision; invalid save keeps previous graph; at least 5 integration outcomes pass.
**Tests:** integration, extend `test/integration/server/lilka/agents/agents.router.integration.test.ts`
**Gate:** full

### T8: Seed existing Agents and freeze graph per run ✅

**What:** Materialize the preset for existing System 1 Agents and on server-side creation, then capture the graph revision before execution. Companion Agent migration seed, module registration, run input snapshot, and integration fixtures are part of this task.
**Where:** `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts`
**Depends on:** T7
**Reuses:** Existing run snapshot and execution journal.
**Requirement:** CSOL-04, 20, 22
**Done when:** Existing Agents retain behavior, a mid-run edit does not alter active execution, and missing references fail explicitly; at least 4 integration outcomes pass.
**Tests:** integration, extend `test/integration/server/lilka/messages/system-one-agent-chat.integration.test.ts`
**Gate:** build

#### Phase 3: Agent and interface

### T9: Add diagram graph state and connection controls ✅

**What:** Build a single diagram editor with typed ports, edges, priorities, and keyboard connection controls.
**Where:** `src/client/lilka/features/workshop/editors/agents/DecisionGraphEditor.tsx`
**Depends on:** T8
**Reuses:** Existing workshop editor primitives and design tokens.
**Requirement:** CSOL-06, 07, 08, 09, 18
**Done when:** Users can add, edit, connect, reorder, disable, and delete nodes and edges; at least 6 UI outcome tests pass.
**Tests:** unit, co-located `test/unit/client/lilka/DecisionGraphEditor.test.tsx`
**Gate:** quick

### T10: Save the diagram from Agent Runtime ✅

**What:** Embed the diagram editor in Agent Runtime with validation and persisted revision feedback.
**Where:** `src/client/lilka/features/workshop/editors/agents/AgentRuntimeSection.tsx`
**Depends on:** T9
**Reuses:** Agent save controller and runtime inspection query.
**Requirement:** CSOL-03, 15, 18
**Done when:** Save/reload preserves graph; field errors mark nodes/edges; last valid revision survives a failed save; at least 4 UI outcome tests pass.
**Tests:** unit, co-located `test/unit/client/lilka/AgentRuntimeDecisionGraph.test.tsx`
**Gate:** quick

### T11: Seed and preview preset during Agent creation ✅

**What:** Show the System 1 preset in creation and open the new Agent's diagram after create. The Workshop navigation callback carries the requested Runtime section; server creation remains the preset authority.
**Where:** `src/client/lilka/features/console/views/AgentsView/NewAgentDialog.tsx`, `src/client/lilka/features/workshop/{WorkshopExplorer,WorkshopEmptyEditor}.tsx`, `src/client/lilka/features/projects/harness/HarnessLayout.tsx`
**Depends on:** T10
**Reuses:** Existing model choice and creation mutation.
**Requirement:** CSOL-01, 21
**Done when:** Selecting System 1 previews the preset and creates a persisted editable graph; non-System 1 creation keeps its existing behavior; at least 3 UI outcomes pass.
**Tests:** unit, co-located `test/unit/client/lilka/NewAgentDecisionPreset.test.tsx`
**Gate:** quick

### T12: Inspect graph compatibility and executed path ✅

**What:** Render effective question capabilities and the actual question-to-effect path in runtime and run inspection.
**Where:** `src/client/lilka/features/projects/harness/sections/AgentRuntimeMatrix.tsx`, `src/client/lilka/features/console/views/AgentsView/tabs/RunsTab.tsx`, server Agent runtime inspection, graph runner metadata, Message repository, generation run service and DTO
**Depends on:** T11
**Reuses:** Existing runtime inspection and RunsTab trace shapes.
**Requirement:** CSOL-11, 19, 22
**Done when:** Inspection shows graph revision, question kind, answer, route, Engine, effect, and safe errors; at least 4 UI outcomes pass.
**Tests:** unit and persisted Message integration, `test/unit/client/lilka/DecisionGraphInspection*.test.tsx`, `test/integration/server/lilka/messages/decision-graph-run-inspection.integration.test.ts`
**Gate:** build

#### Phase 4: Acceptance

### T13: Prove full graph execution in integration ✅

**What:** Exercise custom Choice/Noul/Score flows, two true Noul branches, Tool actions, and termination through Agent APIs.
**Where:** `test/integration/server/lilka/messages/configurable-system-one-loop.integration.test.ts`
**Depends on:** T12
**Reuses:** System 1 chat integration harness.
**Requirement:** CSOL-01 through CSOL-24
**Done when:** At least 8 spec-derived scenarios pass and the current preset parity suite remains green. Nine new scenarios and 15 preset/adapter regressions pass; final `bun run check` passes in T14.
**Tests:** integration
**Gate:** full

### T14: Prove diagram editing and execution in browser ✅

**What:** Validate creation, custom graph editing, save/reload, keyboard connections, and path inspection in the browser.
**Where:** `test/e2e/lilka/chat/configurable-system-one-loop.e2e.test.ts`, `src/infrastructure/repo/playwright.config.ts`
**Depends on:** T13
**Reuses:** Existing System 1 browser test harness.
**Requirement:** CSOL-03, 06, 07, 08, 09, 18, 19, 21
**Done when:** Seven user journeys pass at desktop and narrow viewport, including preset creation, direct and keyboard connections, persistence, and a real run path. `bun run check` passes; independent feature verification remains separate.
**Tests:** e2e
**Gate:** build

## Phase Execution Map

```text
Phase 1 → Phase 2 → Phase 3 → Phase 4
Phase 1: T1 → T2 → T3 → T4
Phase 2: T5 → T6 → T7 → T8
Phase 3: T9 → T10 → T11 → T12
Phase 4: T13 → T14
Cross-phase dependencies: T4 → T5, T8 → T9, T12 → T13
```

## Task Granularity Check

| Tasks | Scope | Status |
| --- | --- | --- |
| T1-T4 | One contract, preset, codec, or router each | Pass |
| T5-T8 | One runtime integration boundary each | Pass; companion DTO/model changes stay with the boundary they enable |
| T9-T12 | One editor/creation/inspection surface each | Pass |
| T13-T14 | One integration or browser acceptance file each | Pass |

## Diagram-Definition Cross-Check

| Task | Depends On | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | None | Pass |
| T2-T14 | Immediately previous task | Same-phase arrow or prior phase boundary | Pass |

## Test Co-location Validation

| Tasks | Layer | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1-T5 | Domain/adapter | Unit | Unit | Pass |
| T6-T8 | Persistence/runtime | Integration | Integration | Pass |
| T9-T12 | UI | Unit, browser acceptance in T14 | Unit | Pass; T14 is final user journey validation |
| T13 | Full execution | Integration | Integration | Pass |
| T14 | Browser | E2E | E2E | Pass |
