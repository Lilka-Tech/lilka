# Operational System 1 Agents Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: **activate it by name and follow its Execute flow and Critical Rules.** Do not search for skill files by filesystem path. The skill is the source of truth for the full flow (per-task cycle, sub-agent delegation, adequacy review, Verifier, discrimination sensor).

**If the skill cannot be activated, STOP and tell the user — do not proceed without it.**

---

**Design**: `.specs/features/system-one-operational-agents/design.md`
**Status**: In Progress — execution approved 2026-09-21

---

## Test Coverage Matrix

> Generated from codebase, project guidelines, and spec — confirm before Execute. Guidelines found: `AGENTS.md`, `CONTRIBUTING.md`, `package.json`, `src/infrastructure/repo/biome.json`, `src/infrastructure/repo/playwright.strategies.config.ts`. Existing Bun unit/integration tests and Playwright cognitive-runtime tests were sampled; strong defaults apply where no numeric threshold is documented.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Cognitive domain contracts/services | unit | All branches; 1:1 mapping to relevant S1OA criteria; every typed-response, stale, authority, loop and argument edge in scope | `test/unit/server/lilka/modules/cognitive-runtime/**/*.test.ts` | `bun run test:bounded -- bun test test/unit/server/lilka/modules/cognitive-runtime` |
| Provider adapters | unit + real-provider opt-in | Every wire kind, malformed/out-of-space response, timeout/abort, capability mismatch and low-authority behavior | `test/unit/server/lilka/modules/cognitive-runtime/**/*adapter*.test.ts`, `test/e2e/lilka/cognitive-runtime/real-laya*.test.ts` | `bun run test:bounded -- bun test test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts` |
| Policy/Agent API services | unit + integration | Explicit Agent/project precedence matrix, cumulative restrictions, compatibility errors, preview/runtime parity and persistence reload | `test/unit/server/{shared,lilka}/**/*.test.ts`, `test/integration/server/lilka/cognitive-runtime/**/*.test.ts` | `bun run test:bounded -- bun test test/unit/server/shared/cognitive test/unit/server/lilka/agents test/integration/server/lilka/cognitive-runtime` |
| Conversation run/repository | unit + integration | Every lifecycle transition including waiting/resume/restart/cancel/delete; optimistic version and duplicate-effect behavior | `test/unit/server/lilka/modules/messages/**/*.test.ts`, `test/integration/server/lilka/cognitive-runtime/**/*.test.ts` | `bun run test:bounded -- bun test test/unit/server/lilka/modules/messages test/integration/server/lilka/cognitive-runtime` |
| Client runtime configuration/results | DOM unit | Every visible contract field, invalid state, typed outcome, form state, collection fallback, accessibility and narrow layout touched by the task | `test/unit/client/lilka/**/*.test.tsx` | `bun run test:bounded -- bun test test/unit/client/lilka` |
| Persisted cross-layer runtime | integration/e2e | Happy path plus every listed edge/error; real Nest/SQLite/catalog/tool execution and reloaded persisted stream | `test/integration/server/lilka/cognitive-runtime/**/*.test.ts`, `test/e2e/lilka/cognitive-runtime/**/*.test.ts` | `bun run test:bounded -- bun test test/integration/server/lilka/cognitive-runtime test/e2e/lilka/cognitive-runtime` |
| Browser Agent editor/chat | Playwright e2e | Save/reload/preview/runtime parity; native outcome/form/collection/error flows at desktop and narrow viewport | `test/e2e/lilka/chat/**/*.e2e.test.ts` | `bun run test:e2e:strategies` |
| Entity/schema/module wiring | build | Schema/migration round-trip is covered through integration tasks; wiring itself must pass runtime-policy, typecheck, lint and build | source entity/module/config paths | `bun run check && bun run build` |

## Gate Check Commands

> Generated from the repository's actual scripts — confirm before Execute. All long-running commands use the bounded runner already configured by the project.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | After a domain, adapter, service or DOM task | Focused `bun run test:bounded -- bun test <task test paths>` followed by `bun run test:bounded -- bunx tsc --noEmit --pretty false` |
| Full | After persistence, cross-layer, browser or end-to-end tasks | `bun run test:bounded -- bun test test/unit/server/lilka/modules/cognitive-runtime test/unit/server/lilka/modules/messages test/integration/server/lilka/cognitive-runtime && bun run test:e2e:strategies` |
| Build | After each phase and final reconciliation | `bun run check && bun run build && bun run test` |
| Real provider | Opt-in local acceptance gate; never replaces deterministic tests | `LILKA_COGNITIVE_LAYA=1 bun run test:bounded -- bun test test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts` |

---

## Execution Plan

Phases and tasks run sequentially. A phase completes its Build gate before the next phase starts.

### Phase 1: Typed Contract and Effective Policy

```text
T1 → T2 → T3 → T4 → T5
```

### Phase 2: Dynamic Proposals and Safe Materialization

```text
T5 → T6 → T7 → T8 → T9 → T10
```

### Phase 3: Closed Execution and Persistence

```text
T10 → T11 → T12 → T13 → T14 → T15
```

### Phase 4: Inspection and Native UI

```text
T15 → T16 → T17 → T18 → T19 → T20
```

### Phase 5: Migration and Transport-neutral Gates

```text
T20 → T21 → T22 → T23 → T24 → T25
```

### Phase 6: Independent Verification Core Repairs

```text
T25 → T26 → T27 → T28 → T29
```

### Phase 7: Independent Verification Acceptance Repairs

```text
T29 → T30 → T31 → T32
```

---

## Task Breakdown

### T1: Define typed decision questions and answers

**What**: Replace the choice-only domain contract with exhaustive provider-neutral `choice`, `score` and `noul` question/answer unions while preserving existing choice callers.
**Where**: `src/server/lilka/cognitive-runtime/domain/types/decision.types.ts`
**Depends on**: None
**Reuses**: Existing `DecisionRequest`, `DecisionResult`, candidate IDs and runtime snapshots.
**Requirement**: S1OA-02, S1OA-03, S1OA-04

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Status**: Complete

**Done when**:
- [x] Every question/answer kind has a discriminant and semantic fields from the design.
- [x] Probability, confidence and ordered score are distinct types.
- [x] Exhaustiveness and backward-compatible choice tests map to S1OA-02–04.
- [x] Focused tests and Quick gate pass without deleting assertions.

**Tests**: unit
**Gate**: quick
**Commit**: `feat(cognitive-runtime): define typed decision contracts`

### T2: Advertise decision-provider capabilities

**What**: Extend `DecisionModelContract` with protocol, question-kind, batch/context and confidence capability negotiation.
**Where**: `src/server/lilka/cognitive-runtime/domain/contracts/decision-model.contract.ts`
**Depends on**: T1
**Reuses**: Existing `capabilities()` and `supportsSpeculativeFanOut()` contract.
**Requirement**: S1OA-01, S1OA-05

**Status**: Complete

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] All adapters must explicitly or conservatively declare capabilities.
- [x] Unsupported question kinds fail compatibility before inference.
- [x] Fake/model adapters retain deterministic capability behavior in unit tests.
- [x] Focused tests and Quick gate pass.

**Tests**: unit
**Gate**: quick
**Commit**: `feat(cognitive-runtime): negotiate decision provider capabilities`

### T3: Implement typed Laya wire codecs

**What**: Serialize and normalize real Laya `choice`, `score` and `noul` batches with strict identity, bounds and malformed-response validation.
**Where**: `src/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter.ts`
**Depends on**: T2
**Reuses**: Existing loopback/auth, timeout, abort and Laya provenance handling.
**Requirement**: S1OA-01, S1OA-02, S1OA-03, S1OA-04, S1OA-06

**Status**: Complete

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Wire requests preserve each kind rather than lowering to choice.
- [x] Normalization rejects wrong IDs/kinds, invalid distributions, legends and bounds.
- [x] Low-confidence and malformed cases cannot materialize effects.
- [x] Unit contract tests cover all kinds plus timeout/abort/auth regressions.
- [x] Focused tests and Quick gate pass.

**Tests**: unit + real-provider opt-in
**Gate**: quick
**Commit**: `feat(cognitive-runtime): support typed laya decisions`

### T4: Resolve effective policy with explicit precedence

**What**: Introduce the pure effective-policy merge that preserves explicit Agent routes, fills gaps from project defaults and accumulates project restrictions with provenance.
**Where**: `src/server/shared/cognitive/effective-cognitive-policy.ts`
**Depends on**: T3
**Reuses**: `merge-runtime-behavior-snapshots.ts`, `project-runtime-context-policy.ts` and Cognitive Policy schemas.
**Requirement**: S1OA-16, S1OA-17

**Status**: Complete

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Precedence matrix covers explicit/missing/disabled/empty project routes.
- [x] Denylists, capability filters, confirmations and limits are monotonic.
- [x] Each effective field reports its source and hashes canonically.
- [x] Unit tests reproduce and fix `operation_disabled` caused by empty project policy.
- [x] Focused tests and Quick gate pass.

**Tests**: unit
**Gate**: quick
**Commit**: `fix(cognitive-runtime): preserve explicit agent policy routes`

### T5: Use one effective-policy resolver at runtime

**What**: Make project runtime policy resolution call the pure resolver and return hashes, provenance and compatibility diagnostics.
**Where**: `src/server/lilka/system-behaviors/application/services/project-runtime-context-policy.service.ts`
**Depends on**: T4
**Reuses**: Existing decision model lookup, behavior listing and Agent summary query.
**Requirement**: S1OA-16, S1OA-17, S1OA-18, S1OA-20

**Status**: Complete; phase gate has unrelated checkout blockers recorded below

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Runtime and summary use the same resolved object.
- [x] Exact diagnostics are returned for compatibility facts available in Phase 1; argument coverage is extended by T8/T16.
- [x] Persisted Agent/project integration tests prove reload parity.
- [ ] Phase 1 global Build gate: build and scoped lint pass; repository lint is blocked by 21 unrelated errors/483 warnings, and the full suite refuses the pre-existing dirty stale manifest before running.

**Tests**: unit + integration
**Gate**: build
**Commit**: `refactor(cognitive-runtime): centralize effective policy resolution`

### T6: Build finite dynamic capability proposals

**What**: Add a proposal builder that converts the authorized runtime catalog into bounded, stable and transport-neutral capability proposals.
**Where**: `src/server/lilka/cognitive-runtime/domain/services/capability-proposal-builder.service.ts`
**Depends on**: T5
**Reuses**: `CapabilityCatalogService`, `DecisionCandidateBuilderService` and stable runtime state versions.
**Requirement**: S1OA-07, S1OA-21

**Status**: Complete

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Tools, MCP, filesystem, memory, knowledge, Agent and workflow refs use one proposal type.
- [x] Stable ordering, schema hashes, catalog paging/prefilter and reductions are recorded.
- [x] Untrusted prompt/tool text cannot add proposals.
- [x] Unit tests cover add/remove/incompatible catalog changes.
- [x] Focused tests and Quick gate pass.

**Tests**: unit
**Gate**: quick
**Commit**: `feat(cognitive-runtime): build dynamic capability proposals`

### T7: Resolve closed arguments from trusted sources

**What**: Implement the generic resolver registry for constants, defaults, identity, project/workspace, message slots, finite choices, prior results and user input.
**Where**: `src/server/lilka/cognitive-runtime/domain/services/closed-argument-resolver.service.ts`
**Depends on**: T6
**Reuses**: `ArgumentClassificationService`, JSON Schema validation and runtime observations.
**Requirement**: S1OA-08, S1OA-09, S1OA-10, S1OA-11

**Status**: Complete

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Every resolved value records source, evidence and schema version.
- [x] Required unresolved fields become typed input requests.
- [x] Generative sources are rejected for System 1 Only, including indirect helpers.
- [x] Tests cover typed parsing, surplus fields, prior result paths and invented values.
- [x] Focused tests and Quick gate pass.

**Tests**: unit
**Gate**: quick
**Commit**: `feat(cognitive-runtime): resolve trusted closed arguments`

### T8: Plan and normalize typed runtime questions

**What**: Map operation needs to typed questions and normalize provider answers before domain validation.
**Where**: `src/server/lilka/cognitive-runtime/domain/services/typed-decision-question.service.ts`
**Depends on**: T7
**Reuses**: Typed contracts, provider capabilities and decision thresholds.
**Requirement**: S1OA-02, S1OA-03, S1OA-04, S1OA-05, S1OA-06

**Status**: Complete

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Selection, ranking and proposition evaluation choose the correct kind.
- [x] Batch answers remain correlated by question ID and kind.
- [x] Threshold, abstention, fallback and ask-user paths are explicit.
- [x] All typed and malformed branches have unit tests.
- [x] Focused tests and Quick gate pass.

**Tests**: unit
**Gate**: quick
**Commit**: `feat(cognitive-runtime): plan typed decision questions`

### T9: Revalidate effects at the live authority boundary

**What**: Add the last-mile guard for capability identity, current schema, permissions, arguments, confirmation and completed-effect fingerprints.
**Where**: `src/server/lilka/cognitive-runtime/application/services/capability-effect-guard.service.ts`
**Depends on**: T8
**Reuses**: Existing decision validation/materialization, permission and tool execution services.
**Requirement**: S1OA-12, S1OA-15

**Status**: Complete

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Stale/revoked/schema-changed proposals fail before execution.
- [x] Confirmation policy is rechecked and effect fingerprints prevent duplicates.
- [x] Read/write/delegation/transition boundaries are covered by unit tests.
- [x] Focused tests and Quick gate pass.

**Tests**: unit
**Gate**: quick
**Commit**: `feat(cognitive-runtime): guard materialized capability effects`

### T10: Version structured operational outcomes

**What**: Add Operational Result v2 schemas for typed decisions, observations, input requests, collections, conclusions and run hashes while retaining v1 parsing.
**Where**: `src/server/shared/types/operational-result.ts`
**Depends on**: T9
**Reuses**: Existing operational evidence, measures and outcome union.
**Requirement**: S1OA-13, S1OA-14, S1OA-22, S1OA-23, S1OA-24, S1OA-25

**Status**: Complete; phase gate has unrelated checkout blockers recorded below

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] V2 represents every required outcome without JSON-in-text assumptions.
- [x] Collection hints are bounded and unknown shapes retain safe raw fallback.
- [x] V1 results remain valid/readable.
- [x] Schema tests cover valid and rejected payloads.
- [ ] Phase 2 global Build gate: focused tests, typecheck, scoped lint and build pass; repository lint is blocked by 30 unrelated errors/483 warnings before the full suite runs.

**Tests**: unit
**Gate**: build
**Commit**: `feat(cognitive-runtime): version operational result contract`

### T11: Persist closed-run lifecycle metadata ✅

**What**: Extend conversation generation runs with `waiting_input`, executor kind, hashes, counts and checkpoint linkage.
**Where**: `src/server/lilka/messages/domain/entities/conversation-generation-run.entity.ts`
**Depends on**: T10
**Reuses**: Existing run repository, SQLite schema synchronization/migration and conversation deletion cascade.
**Requirement**: S1OA-10, S1OA-15, S1OA-25, S1OA-31

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [ ] Existing rows deserialize as legacy runs.
- [ ] New state/metadata round-trip through repository and DTO integration.
- [ ] Cancellation/deletion/history remain correct for waiting runs.
- [ ] Integration tests and Full gate pass.

**Tests**: unit + integration
**Gate**: full
**Commit**: `feat(messages): persist closed execution run state`

### T12: Suspend and resume typed input checkpoints ✅

**What**: Implement checkpoint persistence and optimistic typed resume for unresolved arguments.
**Where**: `src/server/lilka/messages/domain/services/closed-execution-checkpoint.service.ts`
**Depends on**: T11
**Reuses**: Conversation run repository, persisted stream parts and existing user-prompt response patterns.
**Requirement**: S1OA-10, S1OA-15

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [ ] Restart reconstructs a minimal resumable state from persisted data.
- [ ] Expected-version, schema, surplus-field and ownership checks run before resume.
- [ ] Completed effect fingerprints survive suspension/restart.
- [ ] Unit/integration tests and Full gate pass.

**Tests**: unit + integration
**Gate**: full
**Commit**: `feat(messages): resume closed execution checkpoints`

### T13: Coordinate the bounded closed-agent loop ✅

**What**: Implement `ClosedAgentExecutor` over snapshot, proposals, argument resolution, typed decisions, effects, observations and terminal actions.
**Where**: `src/server/lilka/cognitive-runtime/application/services/closed-agent-executor.service.ts`
**Depends on**: T12
**Reuses**: Runtime state builder, decision router, materializer, effect guard and cognitive telemetry.
**Requirement**: S1OA-07, S1OA-08, S1OA-11, S1OA-13, S1OA-14, S1OA-15

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [ ] Multi-step helper → effect → observation → DONE works without generation.
- [ ] Timeout, cancellation, step/effect/no-progress budgets and partial results are deterministic.
- [ ] Direct and indirect generative invocation attempts are counted/rejected.
- [ ] Unit tests map every closed-loop edge to the requirements.
- [ ] Focused tests and Quick gate pass.

**Tests**: unit
**Gate**: quick
**Commit**: `feat(cognitive-runtime): execute bounded closed agents`

### T14: Dispatch closed controllers through the shared conversation run ✅

**What**: Route effective closed controllers to `ClosedAgentExecutor` through the existing cognitive execution bridge and preserve generative/external paths.
**Where**: `src/server/lilka/messages/outbound/adapters/cognitive-execution-model.ts`
**Depends on**: T13
**Reuses**: Current conversation stream, SDK tool execution and cognitive event channel.
**Requirement**: S1OA-11, S1OA-13, S1OA-14, S1OA-24

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [ ] One start/subscribe/cancel path serves all controller kinds.
- [ ] Closed outcomes stream and reload in original execution order.
- [ ] Existing legacy/generative/ACP behavior remains covered.
- [ ] Integration tests and Full gate pass.

**Tests**: unit + integration
**Gate**: full
**Commit**: `feat(messages): dispatch first class closed execution`

### T15: Project observations into subsequent runtime snapshots ✅

**What**: Extend runtime snapshot artifacts with bounded structured observations and provenance usable by later argument resolution.
**Where**: `src/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service.ts`
**Depends on**: T14
**Reuses**: Existing state version/hash and artifact projection.
**Requirement**: S1OA-08, S1OA-13, S1OA-15

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [ ] Successful and failed tool/MCP results retain source, arguments and evidence.
- [ ] Size limits and deterministic reduction are recorded.
- [ ] State version changes on relevant observations but remains stable for equivalent state.
- [ ] Phase 3 Build gate passes.

**Tests**: unit + integration
**Gate**: build
**Commit**: `feat(cognitive-runtime): project structured observations`

**Phase 3 repair evidence (2026-09-21)**: The shared conversation-run entry point now dispatches the closed executor, persists typed waiting checkpoints and ordered decision/effect traces, validates input before changing state, resumes the same live executor session, and keeps waiting state recoverable across restart. Focused integration-style unit coverage proves suspend → persisted wait → invalid-input rejection → validated resume → observation → completion with zero generative calls, plus waiting cancellation and restart behavior. The focused gate passed `33/33`; bounded cognitive/messages/integration reproduced the unchanged shared-process baseline (`1080` pass, `45` fail, `18` skip); TypeScript and production build passed.

### T16: Expose effective runtime inspection API ✅

**What**: Extend the Agent runtime query with per-operation route, question kind, fallback, source, capability scope, argument coverage, limits, hashes and diagnostics.
**Where**: `src/server/lilka/agents/inbound/routers/agent.router.ts`
**Depends on**: T15
**Reuses**: Existing effective runtime summary endpoint and shared policy resolver.
**Requirement**: S1OA-18, S1OA-20, S1OA-21

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Query output is schema-validated and redacts secrets.
- [x] Preview exposes the authoritative effective-policy hash; capability-set hash is explicitly deferred until a real runtime snapshot exists rather than fabricated.
- [x] API tests cover valid, unavailable and incompatible Agents.
- [x] Focused tests pass; repository typecheck passes directly (`bunx tsc`), while the bounded wrapper exceeds its pre-existing 2 GiB RSS ceiling.

**Tests**: unit + integration
**Gate**: quick
**Commit**: `feat(agents): expose effective runtime contract`

### T17: Render the operation-oriented runtime matrix ✅

**What**: Show effective controller configuration per operation in the existing Agent Runtime editor without reintroducing four separate product types.
**Where**: `src/client/lilka/features/projects/components/AgentRuntimeEditor.tsx`
**Depends on**: T16
**Reuses**: Existing runtime editor panels, provider/model selectors and UI tokens.
**Requirement**: S1OA-18, S1OA-20, S1OA-21

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Rows show engine, kind, fallback, source, scope, coverage, limits and status.
- [x] Laya remains a normal decision provider/model reference inside operation rows; no separate Agent product type was added.
- [x] Long names occupy a wrapping content region separate from wrapping badges at desktop and narrow widths.
- [x] DOM tests cover incompatibility, semantic table roles and diagnostic alerts.
- [x] Focused DOM tests and direct repository typecheck pass.

**Tests**: DOM unit
**Gate**: quick
**Commit**: `feat(ui): show effective agent runtime matrix`

### T18: Preview typed provider and materialization contracts ✅

**What**: Add the redacted operation detail showing provider-neutral request, provider wire request, normalized response and effect mapping.
**Where**: `src/client/lilka/features/projects/components/AgentRuntimeOperationPreview.tsx`
**Depends on**: T17
**Reuses**: Effective runtime inspection API, current dialog/sheet primitives and JSON inspector.
**Requirement**: S1OA-19, S1OA-20

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Choice/score/noul previews communicate distinct provider-neutral, wire and normalized contracts.
- [x] Preview serialization redacts credential-shaped keys and truncates at 8,000 characters.
- [x] Source/materialization incompatibilities identify the operation and effective source.
- [x] DOM tests and direct repository typecheck pass.

**Tests**: DOM unit
**Gate**: quick
**Commit**: `feat(ui): preview typed runtime operations`

### T19: Render Operational Result v2 natively in chat ✅

**What**: Render typed decisions, observations, tool calls, collections, conclusions and safe raw fallback from v2 while retaining v1.
**Where**: `src/client/lilka/components/molecules/AgentMsg/OperationalResultView.tsx`
**Depends on**: T18
**Reuses**: Existing Operational Result view, activity styling and safe value renderers.
**Requirement**: S1OA-22, S1OA-23, S1OA-24

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Every v2 outcome has a native accessible block.
- [x] Collections use only declared bounded fields and preserve raw fallback.
- [x] Abstention/failure names the latest proposed operation, partial result and recovery action.
- [x] V1 and malformed-content regressions remain covered.
- [x] DOM tests and direct repository typecheck pass.

**Tests**: DOM unit
**Gate**: quick
**Commit**: `feat(chat): render native system one outcomes`

### T20: Render resumable input and ordered activity trace ✅

**What**: Add typed inline form submission for waiting runs and show hashes, decisions, provenance, fallbacks and effects in execution order.
**Where**: `src/client/lilka/features/console/views/AgentsView/tabs/RunsTab.tsx`
**Depends on**: T19
**Reuses**: Existing generation run history, activity messages and conversation stream recovery.
**Requirement**: S1OA-10, S1OA-24, S1OA-25

**Status**: Complete; the isolated browser fixture now explicitly runs the same post-listen catalog seeds used by production bootstrap

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Waiting runs expose schema-derived controls and optimistic resume state.
- [x] Activity shows typed measures with their semantics and argument provenance in persisted sequence order.
- [x] Resume, cancel, stale-form and backend validation/restart paths are tested without duplicating the resumed effect.
- [x] DOM tests cover the narrow form/trace layout and Playwright covers the desktop Harness plus narrow workspace layout.
- [x] Phase 4 Build gate passes: 41 focused tests/161 assertions, direct typecheck, production build and 4/4 isolated Firefox Playwright tests are green.

**Tests**: DOM unit + Playwright e2e
**Gate**: build
**Commit**: `feat(ui): resume and inspect closed agent runs`

### T21: Migrate and seed operational Laya compositions ✅

**What**: Idempotently migrate the four local Laya Agent compositions to valid explicit routes without overwriting edited policies.
**Where**: `src/server/lilka/cognitive-runtime/application/services/cognitive-runtime-migration.seed.ts`
**Depends on**: T20
**Reuses**: Existing composition seed IDs, AD-019 migration rules and provider/model references.
**Requirement**: S1OA-16, S1OA-17, S1OA-20, S1OA-26

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] System 1 Only has no generative route or dependency.
- [x] First/Only compositions resolve as shown by the editor.
- [x] Reruns preserve user edits and provider references.
- [x] SQLite integration test passes (`3/3`) and direct typecheck passes; the Full gate reproduces the unchanged shared-process baseline (`1081` pass, `45` fail, `18` skip).

**Tests**: integration
**Gate**: full
**Commit**: `fix(cognitive-runtime): seed operational laya policies`

**T21 evidence (2026-09-21)**: Composition receipts are migrated only while `cognitivePolicy IS NULL`; reruns preserve explicit policy JSON and provider/model references. The System 1 Only seed has closed decision routes and no generation route. Focused integration passed `3/3`; direct TypeScript passed. The prescribed aggregate gate remained red with the pre-existing `45` process/DB-isolation failures and therefore was not promoted to a global PASS.

### T22: Build a deterministic transport-neutral operational harness ✅

**What**: Extend the persisted cognitive-runtime fixture with one unchanged Agent/Harness and real in-process read-only MCP, filesystem, Git and knowledge capabilities.
**Where**: `test/fixtures/cognitive-runtime/system-one-operational-harness.ts`
**Depends on**: T21
**Reuses**: `persisted-runtime-harness`, HTTP decision stub, temporary repositories and production tool set builder.
**Requirement**: S1OA-26, S1OA-31

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] Fixture exposes no case-specific wrapper or configuration mutation.
- [x] It records policy/capability hashes and all attempted generative requests.
- [x] Temporary MCP/filesystem/Git/knowledge data are isolated and cleaned up.
- [x] Harness self-test passes (`1/1`, eight assertions) and direct typecheck passes; aggregate Full gate remains subject to the documented shared-process baseline.

**Tests**: integration/e2e fixture self-test
**Gate**: full
**Commit**: `test(cognitive-runtime): add transport neutral system one harness`

**T22 evidence (2026-09-21)**: One frozen Agent/configuration exposes an in-process read-only MCP registry plus isolated filesystem, Git and knowledge transports. The fixture records both hashes and generative attempts, proves Git remains byte-identical at the status boundary, and removes its temporary root. Self-test passed `1/1` with eight behavior assertions; direct TypeScript passed.

### T23: Pass the deterministic four-scenario gate ✅

**What**: Run Jira-shaped MCP tickets, folder lookup, Git status and Laya project knowledge through the same unchanged deterministic Harness.
**Where**: `test/e2e/lilka/cognitive-runtime/system-one-operational.e2e.test.ts`
**Depends on**: T22
**Reuses**: Operational Harness and native result schemas.
**Requirement**: S1OA-26, S1OA-27, S1OA-28, S1OA-29, S1OA-30, S1OA-31

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] All cases have identical effective-policy/capability-set hashes.
- [x] Each trace proves dynamic capability path, typed decisions, arguments, effects and result.
- [x] Generative request count is zero and Git before/after state is identical.
- [x] Negative low-confidence, stale, missing-input and partial-failure cases pass.
- [x] Focused deterministic gate passes (`2/2`, 21 assertions); combined fixture gate passes (`3/3`, 29 assertions) and direct typecheck passes. Aggregate Full gate retains the documented `45` unrelated failures.

**Tests**: integration/e2e
**Gate**: full
**Commit**: `test(cognitive-runtime): validate operational system one cases`

**T23 evidence (2026-09-21)**: The same frozen configuration completes Jira-shaped MCP tickets, recursive folder lookup, read-only Git status and filtered Laya project knowledge. Every successful trace is `decision → effect → decision`, hashes remain identical, arguments expose provenance, Git is unchanged and generative attempts remain zero. Dedicated low-confidence, stale-authority, missing-input and partial-failure assertions all stop safely.

### T24: Pass the real Laya and authorized MCP gate ✅

**What**: Add the opt-in real local acceptance test using the actual Laya endpoint and an actually authorized read-only MCP connection for the same four cases.
**Where**: `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts`
**Depends on**: T23
**Reuses**: Deterministic gate assertions, local Laya health/provenance and Access Broker-discovered MCP capabilities.
**Requirement**: S1OA-01, S1OA-26, S1OA-27, S1OA-28, S1OA-29, S1OA-30, S1OA-31

**Tools**:
- MCP: `access-broker` for an authorized read-only MCP capability
- Skill: `mcp-first-operations`, `tlc-spec-driven`

**Done when**:
- [x] Choice, score and noul execute through real Laya before the scenario gate.
- [x] The four scenarios use one unchanged real configuration and pass the same assertions as deterministic tests.
- [x] Actual MCP evidence is distinguished from fixture evidence and contains no secrets.
- [x] Direct/indirect LM Studio request count is zero; every recorded provider request targets Laya on port `1235`.
- [x] Real-provider gate passes (`1/1`, 16 assertions), while the same command without authorized evidence fails explicitly with `REAL_MCP_AUTH_BLOCKED`.

**Tests**: real-provider opt-in e2e
**Gate**: real provider
**Commit**: `test(cognitive-runtime): validate real laya operational gate`

**T24 evidence (2026-09-21)**: `http://127.0.0.1:1235` reported the local Laya checkpoint and `choice`, `score`, `noul` capabilities. A real typed qualification returned all three answer kinds. Access Broker discovered `atlassian-dgo-jira/jira_get`; an authorized read-only `assignee=currentUser()` query returned five sanitized issues. Supplying that evidence to the unchanged Harness produced four completed scenarios, identical hashes, four Laya requests on `1235`, zero generative requests and unchanged Git. Removing the MCP evidence makes the opt-in gate fail with `REAL_MCP_AUTH_BLOCKED`.

### T25: Reconcile global gates and traceability ✅

**What**: Regenerate the test manifest, run global gates, reconcile specs/tasks/validation evidence and prepare independent verification without changing behavior to satisfy reports.
**Where**: `.specs/features/system-one-operational-agents/validation.md`
**Depends on**: T24
**Reuses**: TLC verifier, discrimination sensor, test manifest and existing quality ratchets.
**Requirement**: S1OA-01–S1OA-31

**Tools**:
- MCP: NONE
- Skill: `tlc-spec-driven`

**Done when**:
- [x] `bun run check`, `bun run build`, full Bun tests and browser gate have exact recorded counts in `execution-evidence.md`.
- [x] Every requirement maps to behavior-level assertion evidence prepared for independent review.
- [ ] Independent verifier authors the verdict and behavioral mutants cover type, authority, precedence and generative isolation.
- [x] External limitations and opt-in prerequisites are explicit rather than promoted to PASS.
- [x] Phase 5 build/browser/focused gates and pre-verifier TLC structural validators pass; the repository-wide lint/full-suite residuals and pending `validate_state` are recorded without weakening tests.

**T25 author evidence (2026-09-21)**: The production build, direct typecheck, focused deterministic gate (`3/3`, 29 assertions), real Laya/authorized MCP gate (`1/1`, 16 assertions) and isolated Firefox browser gate (`4/4`) pass. The regenerated manifest contains `1,345` files in `1,244` batches. The full runner completed `1,234/1,244` batches and reported ten existing shared-state/fixture failures; repository lint reports `47` errors, `488` warnings and `62` infos in unrelated dirty-tree files. `execution-evidence.md` preserves the exact commands, scope and verifier handoff. The independent verdict, discrimination sensor and `validation.md` remain deliberately unclaimed for the fresh verifier.

**Tests**: all in-scope
**Gate**: build
**Commit**: `test(cognitive-runtime): close operational system one validation`

---

### T26: Construct closed sessions from the public conversation entry ✅

**What**: Wire persisted policy, authorized production catalog, proposal builder, trusted argument resolver, typed adapter and live guard into normal conversation start.
**Where**: `src/server/lilka/messages/domain/services/closed-conversation-session.service.ts`, conversation run/module wiring and public entry tests.
**Depends on**: T25
**Requirement**: S1OA-07, S1OA-08, S1OA-09, S1OA-11, S1OA-12, S1OA-13, S1OA-14
**Done when**:
- [x] Public start builds and persists a closed run without caller-injected execution callbacks.
- [x] Real catalog, resolver, typed provider and live authority execute selected permitted tools and publish structured observations.
- [x] Missing input and missing capability produce typed states; generative/external routes remain unchanged.
- [x] Focused public start tests assert payloads and zero generative calls; integration/typecheck/build results are recorded.

**T26 gate evidence**: Public router suite 5/5 (24 assertions); tool-set suite 29/29. Direct typecheck and production build pass; Firefox strategies 4/4. Aggregate cognitive/messages/integration: 1087 pass, 18 skip, 45 fail, retaining the previously measured shared-process baseline. Native HTTP tests restore Bun's real transport per fixture so unrelated fetch mocks cannot fabricate their provider results. The full feature verdict remains FAIL pending remaining repair tasks and independent re-verification.
**Tests**: unit + integration
**Gate**: full
**Commit**: `fix(messages): construct production closed agent sessions`

### T27: Preserve explicit deny-all capability restrictions ✅

**What**: Preserve disjoint allowlist intersection through policy, filtering, catalog and execution authority.
**Where**: effective cognitive policy, cognitive tool filter helper and production closed session tests.
**Depends on**: T26
**Requirement**: S1OA-12, S1OA-16
**Done when**:
- [x] Disjoint nonempty allowlists yield an explicit empty permitted set, never unrestricted access.
- [x] Production catalog and effect boundary deny every tool after disjoint intersection.
- [x] Legacy omitted/empty unrestricted filters preserve their documented semantics.

**T27 evidence**: 11/11 focused tests, 49 assertions; direct typecheck passes. Aggregate cognitive/messages/integration retains 45 existing failures; public start and mid-inference live restriction both yield zero effects. The prior browser gate remains 4/4 with no UI changes in this repair.
**Tests**: unit + integration
**Gate**: full
**Commit**: `fix(cognitive-runtime): preserve deny all tool restrictions`

### T28: Normalize Laya scores onto the declared domain scale ✅

**What**: Translate wire score probability indexes and expectation onto configured level identities and numeric values.
**Where**: `src/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter.ts` and adapter-to-normalizer contract tests.
**Depends on**: T27
**Requirement**: S1OA-03, S1OA-06
**Done when**:
- [x] Domain distributions use declared level IDs and expectation uses declared numeric values.
- [x] Adapter output passes the real normalizer for nonidentity/nonuniform scales.
- [x] Malformed distributions and scale mismatches are rejected before effects.

**T28 evidence**: 26/26 tests, 65 assertions; direct typecheck passes. The new adapter-to-normalizer test initially failed with `decision_distribution_candidates_mismatch:relevance`; it now preserves the named nonuniform scale and expected value 71. Corrected the pre-existing codec expectation identified by the verifier: numeric wire indexes are not domain level identities.
**Tests**: unit contract
**Gate**: quick
**Commit**: `fix(cognitive-runtime): compose laya score normalization`

### T29: Resume persisted closed executions exactly once ✅

**What**: Reconstruct production sessions after restart and atomically claim checkpoint versions before continuation.
**Where**: conversation run/checkpoint service, run repository adapter and public persistence tests.
**Depends on**: T28
**Requirement**: S1OA-10, S1OA-15
**Done when**:
- [x] Restarted service reconstructs a waiting session and resumes the same run with validated input.
- [x] Concurrent submissions atomically claim one version; stale/replayed inputs cannot repeat effects.
- [x] Successful effect fingerprints persist across suspend/restart/resume and mutant M5 is killed.
- [x] Focused, cognitive/messages integration, typecheck and build results are recorded without promoting unrelated failures to PASS.

**T29 evidence**: Public router → real SQLite run repository → helper effect → persisted wait → two restarted service instances → competing resume is covered. One conditional SQL update claims the version; exactly one resumed effect occurs, successful fingerprints persist, invalid input does not change the version and completed replay is rejected. Focused gate: 40/40, 141 assertions. Broad gate: 1090 pass, 18 skip, 45 pre-existing shared-process failures. Direct typecheck and build pass. Full runner stops at stale manifest after native prerequisites; repository check remains blocked by unrelated lint. M5 is killed in isolated file copies (5 pass, 1 intended failure), then scratch files are removed. Original unchecked phase obligations remain open for final reconciliation; this repair does not change the verifier-owned FAIL.
**Tests**: unit + integration
**Gate**: build
**Commit**: `fix(messages): resume persisted closed runs atomically`

### T30: Execute the transport gate through production conversation services

**What**: Replace synthetic acceptance callbacks with persisted public conversation execution over real MCP, filesystem, Git and knowledge transports.
**Where**: `test/fixtures/cognitive-runtime/production-operational-harness.ts`, deterministic/real acceptance tests and production session integration where required.
**Depends on**: T29
**Requirement**: S1OA-01, S1OA-26–S1OA-31
**Done when**:
- [x] One persisted Agent, project, provider and authorized capability set execute all four requests through MessageRouter and production closed sessions.
- [x] MCP is invoked during the run; filesystem searches the allowed boundary; Git stays unchanged; knowledge retrieval excludes persisted distractors.
- [x] Persisted messages and trace contain actual policy/catalog hashes, results and observed zero generative calls.
- [x] Real Laya qualification uses the production adapter and normalizer; deterministic and opt-in evidence remain distinct.
**T30 evidence**: `acceptance-repair-evidence.md` records exact assertion mapping, actual live Broker timing, transport limits and tests-first failures. Focused gate: 32 pass, 123 assertions. Real Laya + live authorized Jira read: 1 pass, 21 assertions; four operational DONE outcomes. Typecheck passes. Aggregate gate retains exactly the same 45 shared-process failures as T29 (1091 pass, 18 skip); browser strategies 4 pass. Global gate is NOT promoted to PASS and remains a T32 obligation. No external writes occurred; verifier-owned validation.md remains FAIL.
**Tests**: integration/e2e + real-provider opt-in
**Gate**: full
**Commit**: `test(cognitive-runtime): exercise production transport acceptance`

### T31: Expose and render the exact closed runtime contract

**What**: Share request planning with inspection, report live argument coverage and incompatible configurations, and render typed chat/trace outcomes.
**Where**: closed session/planner, Agent router, runtime preview/editor, operational result and run UI, associated tests.
**Depends on**: T30
**Requirement**: S1OA-18–S1OA-25
**Done when**:
- [x] Inspection returns live required-field resolution, deny-all state and exact redacted neutral/wire request, normalization and materialization mapping.
- [x] Unsupported source/kind, empty route, unbounded loop and unavailable executor are blocked with exact diagnostics.
- [x] Persisted trace carries engine and effect identity; native UI covers every outcome including score and noul.
- [x] Browser operational chat suspend/resume/result is exercised at wide and narrow viewports.
**T31 evidence**: `inspection-repair-evidence.md` records request parity through the public API, live missing-field/source/deny-all inspection, configured engine and effect identity, helper/noul calls, native outcomes and actual Firefox chat suspend/resume/reload at 1360/390px. Focused 67 pass/257 assertions; public production + SQLite restart 2 pass/54 assertions; Firefox 6 pass; tsc passes. Aggregate remains FAIL with 1096 pass, 18 skip and the same 45 shared-process failures as T29/T30. Global gate closure remains T32; independent validation.md remains FAIL.
**Tests**: unit + DOM + integration + browser
**Gate**: full
**Commit**: `fix(cognitive-runtime): expose exact operational contracts`

### T32: Reconcile production compositions and global validation

**What**: Verify all four seeded compositions through production dispatch, reconcile owned UI changes and refresh full validation evidence.
**Where**: production composition tests, test manifest, feature specs and execution evidence; in-scope gate fixes.
**Depends on**: T31
**Requirement**: S1OA-01–S1OA-31
**Done when**:
- [x] All four seeded compositions execute through production routes, including declared mixed fallbacks.
- [x] Focused, browser, typecheck, check, build and full-suite results are recorded after manifest regeneration.
- [x] Owned UI changes and requirement/task status match actual evidence; residuals remain explicit.
- [x] Verifier-owned validation remains FAIL until independent re-verification.
**T32 status**: Global implementation gates are closed; independent re-verification is pending. `final-pass-evidence.md` supersedes the earlier red residual snapshot: repository check and build pass; the full runner passes 1253/1253 batches; the feature aggregate passes 1153 tests with 18 existing opt-in skips and 4277 assertions; Firefox passes 6/6; and the repeated real Laya gate passes 1 test/21 assertions across the same persisted Agent, policy, catalog and provider for Jira MCP, filesystem, Git and project-knowledge operations. No external write occurred. Completion remains owned by the fresh verifier.
**Tests**: all in-scope
**Gate**: build
**Commit**: `fix(cognitive-runtime): preserve operational compositions and validation`

## Phase 8: Second verification repairs

### T33: Project persisted collections into native declared-field results

**What**: Connect production observations to generic safe collection presentation.
**Where**: closed conversation persistence, operational renderer, production MCP acceptance tests.
**Depends on**: T32
**Requirement**: S1OA-22, S1OA-23, S1OA-27
**Done when**:
- [x] Actual persisted MCP results render native declared-field tables/lists/cards; undeclared fields are excluded and unknown shapes retain raw fallback.
**Tests**: public production transport + persisted renderer
**Gate**: full
**Commit**: `fix(cognitive-runtime): project persisted native collections`

### T34: Preserve exact failed operation and partial results

**What**: Carry failed operation and capability through runtime, persistence and UI.
**Where**: closed executor, session persistence, operational schema/renderer, public tests.
**Depends on**: T33
**Requirement**: S1OA-24
**Done when**:
- [x] Revocation, provider failure and partial tool failure render exact operation, preserved results and recovery from actual persisted output.
**Tests**: public production + renderer
**Gate**: full
**Commit**: `fix(cognitive-runtime): preserve failed operation context`

### T35: Expose complete provider and operation contracts

**What**: Expose provider limits/semantics and shared production previews for configured operations.
**Where**: provider contract/catalog, operation planner/router, API tests.
**Depends on**: T34
**Requirement**: S1OA-01, S1OA-19
**Done when**:
- [x] Catalog API exposes protocol, kinds, batch/context limit, confidence semantics and availability; configured decision-operation previews use production planner/codec/materialization.
**Tests**: catalog + public operation previews
**Gate**: full
**Commit**: `fix(cognitive-runtime): expose complete operational contracts`

### T36: Complete production catalog and argument provenance coverage

**What**: Fill authorized non-tool capability snapshots and assert every argument provenance tuple.
**Where**: runtime snapshot/catalog, resolver and public tests, feature evidence.
**Depends on**: T35
**Requirement**: S1OA-07, S1OA-09
**Done when**:
- [x] Public catalog exposes all seven authorized capability kinds and all sources preserve value/source/sourceId/version/evidence before effects.
- [x] Aggregate, public, browser, typecheck, build and global residual results are recorded; validation remains FAIL pending independent verification.
**T36 status**: Local repair criteria implemented; `second-repair-evidence.md` records 1152 aggregate passes, 6 Firefox passes without duplicate keys, exact public catalog/provenance assertions and 1249/1253 full-runner batches. T32 global gate and independent acceptance remain open.
**Tests**: public catalog + resolver + full in-scope regression
**Gate**: build
**Commit**: `fix(cognitive-runtime): complete catalog and provenance contracts`

### T37: Inspect decision helpers independently of controller

**What**: Exceptional user-authorized repair after iteration 3: reuse live authorized capabilities and argument resolution for every controller, and expose exact helper contracts with discriminating materialization assertions.
**Where**: runtime inspection router/session composition and persisted seed public integration tests.
**Depends on**: T36
**Requirement**: S1OA-18, S1OA-19
**Done when**:
- [x] Unmodified persisted System2First tool selection exposes its exact wire/normalizer/materialization and live argument coverage; System1First/System1Only retain parity.
- [x] Generative-only operations explicitly have no System 1 contract, and empty materialization mutations fail exact-value assertions.
- [x] Focused public tests, aggregate, Firefox, typecheck/build and structural validators are recorded, without changing independent validation FAIL.
**T37 status**: Local repair implemented and verified; `t37-inspection-evidence.md` records exact preset/API/normalization/mapping assertions and a killed M11. Global Build gate remains coordinated by the orchestrator; independent acceptance remains FAIL until a fresh verifier runs.
**Tests**: public persisted composition inspection, contract API, production runtime and browser regressions.
**Gate**: build
**Commit**: `fix(cognitive-runtime): inspect decision helpers across controllers`

## Phase Execution Map

```text
Phase 1 → Phase 2 → Phase 3 → Phase 4 → Phase 5 → Phase 6 → Phase 7 → Phase 8

T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 → T9 → T10 → T11 → T12 → T13
   → T14 → T15 → T16 → T17 → T18 → T19 → T20 → T21 → T22 → T23 → T24 → T25 → T26 → T27 → T28 → T29 → T30 → T31 → T32 → T33 → T34 → T35 → T36 → T37
```

Execution is strictly sequential. At Execute, the 25 tasks pack by whole phase into five task-budgeted batches (5, 5, 5, 5, 5). Because this exceeds one batch, sub-agent batch execution must be offered and explicitly confirmed before dispatch; workers run batches sequentially, never concurrently against the shared checkout.

---

## Task Granularity Check

| Task range | Deliverable shape | Status |
| --- | --- | --- |
| T1–T5 | One contract/adapter/resolver integration point per task | ✅ Granular |
| T6–T10 | One domain service or shared schema per task | ✅ Granular |
| T11–T15 | One entity/service/bridge/state builder per task | ✅ Granular |
| T16–T20 | One endpoint or UI component per task | ✅ Granular |
| T21–T25 | One migration, fixture, gate file or validation artifact per task | ✅ Granular |
| T26–T29 | One production orchestration, authority, codec or recovery repair per task | ✅ Granular |

Test files are co-located obligations inside the implementation task and are not deferred tasks.

## Diagram-Definition Cross-Check

| Task | Depends On | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | Start at T1 | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 | T3 | T3 → T4 | ✅ Match |
| T5 | T4 | T4 → T5 | ✅ Match |
| T6 | T5 | T5 → T6 | ✅ Match |
| T7 | T6 | T6 → T7 | ✅ Match |
| T8 | T7 | T7 → T8 | ✅ Match |
| T9 | T8 | T8 → T9 | ✅ Match |
| T10 | T9 | T9 → T10 | ✅ Match |
| T11 | T10 | T10 → T11 | ✅ Match |
| T12 | T11 | T11 → T12 | ✅ Match |
| T13 | T12 | T12 → T13 | ✅ Match |
| T14 | T13 | T13 → T14 | ✅ Match |
| T15 | T14 | T14 → T15 | ✅ Match |
| T16 | T15 | T15 → T16 | ✅ Match |
| T17 | T16 | T16 → T17 | ✅ Match |
| T18 | T17 | T17 → T18 | ✅ Match |
| T19 | T18 | T18 → T19 | ✅ Match |
| T20 | T19 | T19 → T20 | ✅ Match |
| T21 | T20 | T20 → T21 | ✅ Match |
| T22 | T21 | T21 → T22 | ✅ Match |
| T23 | T22 | T22 → T23 | ✅ Match |
| T24 | T23 | T23 → T24 | ✅ Match |
| T25 | T24 | T24 → T25 | ✅ Match |
| T26 | T25 | T25 → T26 | ✅ Match |
| T27 | T26 | T26 → T27 | ✅ Match |
| T28 | T27 | T27 → T28 | ✅ Match |
| T29 | T28 | T28 → T29 | ✅ Match |
| T30 | T29 | T29 → T30 | ✅ Match |
| T31 | T30 | T30 → T31 | ✅ Match |
| T32 | T31 | T31 → T32 | ✅ Match |
| T33 | T32 | T32 → T33 | ✅ Match |
| T34 | T33 | T33 → T34 | ✅ Match |
| T35 | T34 | T34 → T35 | ✅ Match |
| T36 | T35 | T35 → T36 | ✅ Match |
| T37 | T36 | T36 → T37 | ✅ Match |

## Test Co-location Validation

| Task range | Code Layer | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1–T2, T4, T6–T10, T13, T15 | Cognitive domain/service/schema | unit, all branches and edges | unit in each task | ✅ OK |
| T3 | Provider adapter | unit + real-provider opt-in | unit + real-provider opt-in | ✅ OK |
| T5, T16 | Policy/API service | unit + integration | unit + integration | ✅ OK |
| T11–T12, T14 | Run/persistence integration | unit + integration | unit + integration | ✅ OK |
| T17–T20 | Client configuration/results | DOM; browser where cross-flow | DOM, plus Playwright for cross-flow tasks | ✅ OK |
| T21 | Migration/seed | integration | integration | ✅ OK |
| T22–T23 | Persisted cross-layer runtime | integration/e2e | integration/e2e | ✅ OK |
| T24 | Provider acceptance | real-provider opt-in e2e | real-provider opt-in e2e | ✅ OK |
| T25 | Validation artifact | all in-scope | all in-scope | ✅ OK |
| T26–T27, T29 | Public runtime and persistence | unit + integration | unit + integration | ✅ OK |
| T28 | Provider codec composition | unit contract | unit contract | ✅ OK |

---

## Proposed Execution Tools

- Local source, tests and fixtures: repository shell plus `apply_patch`; no filesystem MCP is necessary.
- Corporate/remote MCP evidence in T24 only: registered `access-broker`, read-only, discovered at execution time.
- Skills: `tlc-spec-driven` for every task; `mcp-first-operations` only for T24's actual authorized MCP gate.
- No external comments, messages, tickets or production writes are part of this plan.

---

## Regression Closure Execution Plan

```text
T37 -> T38 -> T39 -> T40
```

### T38: Materialize granted advisors in the production closed loop

**What**: Resolve the agent's live capability snapshot in the closed session, expose granted advisors as executable finite capabilities and revalidate the grant before the advisor runs.
**Where**: `src/server/lilka/messages/domain/services/closed-conversation-session.service.ts`, production closed-session fixtures/tests
**Depends on**: T37
**Requirement**: S1OA-32, S1OA-33
**Status**: Complete

**Done when**:
- [x] The seeded System 1 First advisor is present in the first closed proposal set.
- [x] Selecting it executes the bound advisor with the exact user mission and persists its text as an observation.
- [x] Revoking or replacing the grant before execution prevents the advisor call.
- [x] Focused tests and Quick gate pass: 13 tests / 86 assertions plus TypeScript.

**Tests**: unit + integration
**Gate**: quick
**Commit**: `fix(cognitive-runtime): restore closed advisor capabilities`

### T39: Persist truthful empty-catalog and engine activity

**What**: Distinguish an empty authorized catalog from a model abstention, record proposal diagnostics and derive the operational engine summary from the invocation trace.
**Where**: closed executor/session result mapping and focused persistence tests
**Depends on**: T38
**Requirement**: S1OA-34, S1OA-35, S1OA-37
**Status**: Complete

**Done when**:
- [x] Empty authority stops as `no_authorized_capabilities` before model inference.
- [x] The trace records proposal count zero and the terminal catalog diagnosis.
- [x] The persisted engine is marked not invoked and recovery is `none`.
- [x] Focused tests and Quick gate pass: 25 tests / 132 assertions plus TypeScript.

**Tests**: unit + integration
**Gate**: quick
**Commit**: `fix(cognitive-runtime): report closed authority failures`

### T40: Render concise closed outcomes and prove the reported regressions

**What**: Remove duplicate empty results, localize the actionable empty-authority explanation and exercise both reported conversations through the production result surface.
**Where**: `OperationalResultView`, translations and DOM/runtime tests
**Depends on**: T39
**Requirement**: S1OA-33, S1OA-34, S1OA-35, S1OA-36
**Status**: Complete

**Done when**:
- [x] Empty partial/final arrays are not rendered twice.
- [x] The empty-authority result explains that no capability is authorized and does not suggest retry.
- [x] The advisor-backed choice request renders its useful result and recorded activity.
- [x] Build and focused DOM/production-composition gates pass; the full runner reached 1252/1253 batches before the composition batch exposed its expected additional advisor call, and that batch passes after updating the assertion.

**Tests**: DOM + integration
**Gate**: build
**Commit**: `fix(chat): clarify closed execution outcomes`
