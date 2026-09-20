# Agent composition Tasks

## Execution Protocol
Use tlc-spec-driven; tests derive from spec and completion requires independent verifier. Explicit user authorization supersedes intermediate approval prompts. Parallel workers own disjoint components; commits coordinated by root.

**Design**: `.specs/features/agent-composition/design.md`
**Status**: Implemented; validation PASS (2026-09-20); atomic task commits in progress

## Verified state and remaining closure
The implementation and bounded controls are present in the working tree. Independent validation records **21 PASS, 0 PARTIAL**; see `validation.md` for exact assertions and the five killed mutations. Real Jev opt-in (`LILKA_COMPOSITION_REAL_JEV=1` + `TYPESAFE_API_KEY`, aliased from root `JEV_API_KEY` in shell for closure run) passed **4/4**. Atomic task commits reconcile composition-scoped paths only; unrelated dirty work stays unstaged.

| Task | Observed implementation state | Open boundary |
| --- | --- | --- |
| T1 | Composition, migration and common contract controls pass | — |
| T2 | Bounded delegation, transfer, nested trace and ACP permission denial pass; actual Cursor and Kiro pass with `LILKA_COGNITIVE_REAL_ENGINES=1` | — |
| T3 | Editable process, independent routes, retained evidence and retry controls pass | — |
| T4 | Real isolated memory/instruction proposals apply with version guards; revised-source Apply blocks | Explicit review/rejection (by design) |
| T5 | Editors, persisted Firefox install/edit/reload and readiness pass | Human UAT not performed |
| T6 | Four seeds use one mechanism; edited compositions and reinstall preservation pass | — |
| T7 | Gates + real Jev 4/4 + sensor 5/5 | — |

## Test Coverage Matrix
Based on existing cognitive runtime unit/integration/e2e tests, Bun DOM tests, package scripts and user validation requirements.
| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Contract/domain | unit | Every related AC and failure path | test/unit/server | bun test selected-files |
| Persistence/runtime | integration | Real DB state, scope, retry and conflicts | test/integration/server | bun run test:bounded -- bun test selected-files |
| Editor | unit/e2e | User interaction and saved state | test/unit/client | bun test selected-files |
| Engine integration | integration/e2e | Actual providers separately from fixtures | test/e2e/lilka/cognitive-runtime | documented opt-in real commands |

## Gate Check Commands
| Gate Level | Command |
| --- | --- |
| quick | `bun run test:bounded -- bun test test/unit/server/lilka/modules/cognitive-runtime test/unit/server/lilka/modules/messages/domain/services/advisor-boundary.test.ts test/unit/server/lilka/modules/agencies/domain/conversation-processing.test.ts` |
| full | `bun run test:bounded -- bun test test/integration/server/lilka/composition test/integration/server/lilka/agencies/conversation-processing.integration.test.ts test/integration/server/lilka/agencies/conversation-processing-portable.integration.test.ts test/unit/server/lilka/modules/projects` (actual-provider opt-ins separately; every skip must be labelled) |
| build | `bun run typecheck`; `bunx vite build --config src/client/lilka/vite.config.ts`; quick + full + regression commands recorded in `t2-advisor-evidence.md`, `t7-validation-evidence.md` and worker evidence files; focused Biome. Run every component and report individually. |

## Execution Plan
```text
T1 -> T2
T1 -> T3
T3 -> T4
T1 -> T5
T2 -> T5
T3 -> T5
T4 -> T5
T1 -> T6
T2 -> T6
T5 -> T7
T6 -> T7
```

## Task Breakdown

### T1: Composition authority and operational contract
**What**: Deliver composition authority and operational contract in the existing product mechanism.
**Where**: `src/server/lilka/cognitive-runtime/`
**Depends on**: None
**Requirement**: COMP-01, COMP-02, COMP-03, COMP-04, COMP-18
**Done when**:
- [x] Related spec outcomes and failure cases verified with recorded assertions.
- [x] Exact task gate passed; evidence and limitations recorded before task commit.
**Tests**: unit/integration
**Gate**: full

### T2: Bounded auxiliary bindings
**What**: Deliver bounded auxiliary bindings in the existing product mechanism.
**Where**: `src/server/lilka/messages/outbound/adapters/advisor-executor.adapter.ts`
**Depends on**: T1
**Requirement**: COMP-05, COMP-06, COMP-07, COMP-12, COMP-16
**Done when**:
- [x] Related spec outcomes and failure cases verified with recorded assertions.
- [x] Exact task gate passed; evidence and limitations recorded before task commit.
**Tests**: unit/integration
**Gate**: full

### T3: Conversation process and editable agency seed
**What**: Deliver conversation process and editable agency seed in the existing product mechanism.
**Where**: `src/server/lilka/agencies/`
**Depends on**: T1
**Requirement**: COMP-08, COMP-09, COMP-10, COMP-11, COMP-12, COMP-15, COMP-16
**Done when**:
- [x] Related spec outcomes and failure cases verified with recorded assertions.
- [x] Exact task gate passed; evidence and limitations recorded before task commit.
**Tests**: unit/integration
**Gate**: full

### T4: Version checked consequence proposals
**What**: Deliver version checked consequence proposals in the existing product mechanism.
**Where**: `src/server/lilka/improvements/`
**Depends on**: T3
**Requirement**: COMP-13, COMP-14, COMP-15, COMP-16
**Done when**:
- [x] Related spec outcomes and failure cases verified with recorded assertions.
- [x] Exact task gate passed; evidence and limitations recorded before task commit.
**Tests**: unit/integration
**Gate**: full

### T5: Composition and process editors
**What**: Deliver composition and process editors in the existing product mechanism.
**Where**: `src/client/lilka/features/console/views/`
**Depends on**: T1, T2, T3, T4
**Requirement**: COMP-07, COMP-17, COMP-18
**Done when**:
- [x] Related spec outcomes and failure cases verified with recorded assertions.
- [x] Exact task gate passed; evidence and limitations recorded before task commit.
**Tests**: unit/e2e
**Gate**: full

### T6: Four user editable agent seeds
**What**: Deliver four user editable agent seeds in the existing product mechanism.
**Where**: `src/server/lilka/agents/outbound/seed/`
**Depends on**: T1, T2
**Requirement**: COMP-08
**Done when**:
- [x] Related spec outcomes and failure cases verified with recorded assertions.
- [x] Exact task gate passed; evidence and limitations recorded before task commit.
**Tests**: unit/integration
**Gate**: full

### T7: Real execution and integrated regression evidence
**What**: Deliver real execution and integrated regression evidence in the existing product mechanism.
**Where**: `test/integration/server/lilka/cognitive-runtime/`
**Depends on**: T5, T6
**Requirement**: COMP-19, COMP-20, COMP-21
**Done when**:
- [x] Related spec outcomes and failure cases verified with recorded assertions.
- [x] Exact task gate passed; evidence and limitations recorded before task commit.
**Tests**: unit/integration/e2e
**Gate**: build

## Diagram-Definition Cross-Check
All dependency arrows correspond to the Depends on fields above. No forward dependency cycle.

## Test Co-location Validation
Each task includes its contract/domain tests and integration tests in the same change. UI includes interaction tests. Real provider evidence is additional proof, never substituted by mocks.
