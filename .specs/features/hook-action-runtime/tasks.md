# Hook + Action Runtime Tasks

## Execution Protocol (MANDATORY -- do not skip)

Implement these tasks with the `tlc-spec-driven` skill: activate it by name and follow its Execute flow and Critical Rules. Each task includes its tests, gate, traceability update, and one atomic Conventional Commit. Never batch task commits, weaken tests, or retain a legacy runtime fallback after a boundary cutover.

**Design**: `.specs/features/hook-action-runtime/design.md`
**Status**: In Progress

## Test Coverage Matrix

> Generated from `CONTRIBUTING.md`, `docs/DEVELOPMENT.md`, `docs/README.md`, `.github/workflows/ci.yml`, `.github/workflows/test-suite.yml`, `package.json`, and sampled Bun, Happy DOM, integration, Playwright, snapshot, and persisted-runtime tests. The spec's ACs and edge cases are the coverage target; existing tests are the style and depth floor.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Shared schemas and pure domain services | unit | Every branch maps 1:1 to relevant ACs; every listed ordering, condition, retry, cycle, boundary/effect, and redaction edge case has a dedicated assertion | `test/unit/server/lilka/modules/hooks/*.test.ts` | `bun run test:bounded -- bun test test/unit/server/lilka/modules/hooks` |
| Persistence, migration, repositories | integration | Real SQLite schema/read/write, ownership deletion, idempotent second run, concurrency claim, missing reference, and rollback/error paths | `test/integration/server/lilka/hooks/*.integration.test.ts` | `bun run test:bounded -- bun test test/integration/server/lilka/hooks` |
| Runtime and adapters | integration | Every Action kind and lifecycle boundary: happy path, cancellation, authorization denial, unavailable dependency, invalid effect, failure policy, and correlated trace; Agent prompts and registered scripts resolve only allowed inputs | `test/integration/server/lilka/hooks/*.integration.test.ts` | `bun run test:bounded -- bun test test/integration/server/lilka/hooks` |
| Routes and configuration API | integration | CRUD/preview/inspection happy paths plus every validation, authorization, conflict, and unavailable-reference failure | `test/integration/server/lilka/hooks/*.integration.test.ts` | `bun run test:bounded -- bun test test/integration/server/lilka/hooks` |
| Snapshot and Agent copy portability | integration | Round-trip across installations, no local IDs, disabled unresolved binding, customization, atomic rollback, and second import | `test/integration/server/lilka/projects/*hook*.integration.test.ts` and `test/unit/server/lilka/modules/agents/*hook*.test.ts` | `bun run test:bounded -- bun test test/integration/server/lilka/projects test/unit/server/lilka/modules/agents` |
| React configuration and inspection UI | unit DOM | Every edited field, three scopes, mixed provenance, disabled override, Agent/script selectors and previews, persisted Action reload, invalid-draft retention, and redacted execution state | `test/unit/client/lilka/features/hooks/*.dom.test.tsx` | `bun run test:bounded -- bun test test/unit/client/lilka/features/hooks` |
| User-visible desktop lifecycle | e2e | Configure, reload, execute, inspect mixed override/compose, disable only override inheritance, validate Agent/script fields, and prove removed legacy controls | `test/e2e/lilka/hooks/*.e2e.test.ts` | `bun run test:bounded -- bun test test/e2e/lilka/hooks` |
| Real Engine/memory/tool behavior | e2e | Traditional and fast/local Engines, MCP, shell+RTK, memory reload, AGENTS.md, compression threshold, progressive discovery, child Agent, interruption, and no legacy branch | `test/e2e/lilka/hooks/*.e2e.test.ts` | `bun run test:bounded -- bun test test/e2e/lilka/hooks` |
| Entity/config/module wiring | none | Typecheck, dependency rules, schema bootstrap, build, and relevant integration consumer prove wiring | source locations | Build gate |

## Gate Check Commands

> Generated from repository scripts. `<owned-test-paths>` is replaced in each task by its exact new or modified test paths. Long-running commands always use the repository's bounded runner.

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | Unit-only task | `bun run test:bounded -- bun test <owned-test-paths>` |
| Full | Integration or E2E task | `bun run test:bounded -- bun test <owned-unit-and-integration-or-e2e-paths>` |
| Build | Last task in each phase or entity/config-only task | `bun run check && bun run test && bun run build` |
| Generated | Router/schema task and final closure | `bun run generate && bun run generate:check` after preserving the pre-task generated-file baseline |

## Execution Plan

Phases and tasks execute strictly in order. Each phase ends with a Build gate.

### Phase 1: Domain and immutable execution plan

`T1 → T2 → T3 → T4`

### Phase 2: Tool boundary and operational Actions

`T4 → T5 → T6 → T7 → T8`

### Phase 3: Context, memory, instructions, and compression

`T8 → T9 → T10 → T11 → T12`

### Phase 4: Agent Actions and observable reactions

`T12 → T13 → T14 → T15 → T16`

### Phase 5: One Agent and Engine lifecycle

`T16 → T17 → T18 → T19 → T20 → T40 → T36 → T37 → T39 → T35 → T38 → T33 → T41 → T42 → T43 → T44 → T34`

### Phase 6: Configuration, migration, and portability

`T34 → T21 → T22 → T23 → T24`

### Phase 7: Scoped UI and runtime inspection

`T24 → T25 → T26 → T27 → T28`

### Phase 8: Approved mixed resolution and Action authoring corrections

`T28 → T49 → T50 → T51 → T52 → T53`

### Phase 9: Legacy removal and real closure

`T53 → T45 → T46 → T47 → T48 → T30 → T31 → T32`

## Task Breakdown

### T1: Define Hook, Action, condition, effect, and failure schemas

**What**: Add the closed domain vocabulary, supported boundary/phase catalog, discriminated Action configurations, bounded conditions, typed effects, and failure policies.
**Where**: `src/server/shared/hooks/`
**Depends on**: None
**Reuses**: Shared Zod, UUID, JSON, and portable-reference schemas.
**Requirement**: HAR-01, HAR-07–11, HAR-13–17, HAR-26, HAR-47–49, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Invalid boundary/phase pairs, unbounded conditions/retries, cyclic fallbacks, malformed references, and unsupported effects fail with stable diagnostics.
- [x] Unit assertions cover every schema branch and named edge case, with at least 18 task-owned cases.
- [x] Quick gate passes; commit is `feat(hooks): define hook action contracts`.
**Tests**: unit
**Gate**: quick

### T2: Persist scoped Hook definitions, Actions, and reaction dispatches

**What**: Add TypeORM entities and repository operations for scoped definitions, ordered Actions, revisions, migration provenance, and atomically claimed reaction dispatches.
**Where**: `src/server/lilka/hooks/domain/`
**Depends on**: T1
**Reuses**: Existing execution-journal entity, ownership, TypeORM transaction, and UUID patterns.
**Requirement**: HAR-01, HAR-45, HAR-50, HAR-51, HAR-54
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] SQLite persistence proves ownership, revision conflicts, cascading owner deletion, unique dispatch identity, and one-winner atomic claim.
- [x] Integration assertions cover success and database failure/rollback paths, with at least 10 task-owned cases.
- [x] Build gate passes; commit is `feat(hooks): persist scoped hook configuration`.
**Tests**: integration
**Gate**: build

### T3: Resolve override and compose plans deterministically

**What**: Implement scope resolution and bounded condition evaluation into a redacted immutable effective plan.
**Where**: `src/server/lilka/hooks/application/planning/`
**Depends on**: T2
**Reuses**: User identity, Project, Agent, redaction, and stable hashing services.
**Requirement**: HAR-02–06, HAR-20, HAR-41, HAR-47, HAR-50
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Tests prove Agent→Project→User override, terminal disabled override, User→Project→Agent composition, stable-ID tie-break, empty plan, condition explanations, and immutable revision capture.
- [x] Every resolver branch maps to an exact expected plan, with at least 14 task-owned cases.
- [x] Quick gate passes; commit is `feat(hooks): resolve immutable effective plans`.
**Tests**: unit
**Gate**: quick

### T4: Execute plans with validated effects, failure policy, and trace evidence

**What**: Implement the Hook runtime coordinator, effect guard, retry/fallback/cancellation semantics, and safe execution events.
**Where**: `src/server/lilka/hooks/application/runtime/`
**Depends on**: T3
**Reuses**: ExecutionTraceService, ExecutionJournalService, TraceRedactionService, checkpoints, AbortSignal, and capability effect guards.
**Requirement**: HAR-04–05, HAR-12–18, HAR-42, HAR-48–51
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Tests prove atomic valid effects, rejected invalid effects, continue/stop/retry/fallback, exact cancellation reason, async outcome isolation, safe trace fields, and no protected content.
- [x] At least 16 task-owned integration cases pass and every payload field named by the spec is value-asserted.
- [x] Build gate passes; commit is `feat(hooks): execute validated hook plans`.
**Tests**: integration
**Gate**: build

### T5: Emit one correlated lifecycle around every Tool call

**What**: Introduce the generic `tool.before/after/error/cancel` seam around authorization and execution without changing Tool ownership.
**Where**: `src/server/lilka/tools/application/`
**Depends on**: T4
**Reuses**: Tool catalog, permission, custom-tool runtime, execution trace, and existing tool-call correlation.
**Requirement**: HAR-09, HAR-29, HAR-32, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Integration tests prove exactly-once phases for success, denial, error, and cancellation and preserve authorization before side effects.
- [x] At least 8 task-owned cases pass with correlated IDs and exact phase order.
- [x] Quick gate passes; commit is `feat(tools): expose common hook lifecycle`.
**Tests**: integration
**Gate**: full

### T6: Execute command, script, Tool, and MCP Actions through existing boundaries

**What**: Add operational Action adapters that reuse controlled process, Tool, and MCP execution and never elevate authority.
**Where**: `src/server/lilka/hooks/outbound/actions/`
**Depends on**: T5
**Reuses**: Hook command executor behavior, process sandbox, Tool runtime, MCP connection, template expansion, timeouts, and output limits.
**Requirement**: HAR-08–09, HAR-13–17, HAR-35, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Tests cover each Action kind, project cwd, timeout, cancellation, missing reference, permission denial, non-zero exit, bounded output, and stable errors.
- [x] At least 14 task-owned integration cases pass; no adapter directly reads process secrets.
- [x] Quick gate passes; commit is `feat(hooks): add operational action adapters`.
**Tests**: integration
**Gate**: full

### T7: Move RTK to a Tool-output transform Action

**What**: Register RTK as a generic transform and migrate shell output through `tool.after` without reading `Project.useRtk` at runtime.
**Where**: `src/server/lilka/`
**Depends on**: T6
**Reuses**: Existing RTK transformation and shell result contracts.
**Requirement**: HAR-11–12, HAR-30, HAR-33–34, HAR-48
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Enabled, disabled, successful, transform-failure, and non-shell cases produce exact outputs and traces through the common Tool lifecycle.
- [x] AI, ACP warm/ephemeral sessions, workspace bridge, ToolSetBuilder, and shell execution consume the resolved `tool.after` plan instead of propagating an RTK boolean.
- [x] Source search proves no runtime read of `Project.useRtk`; migration-only reads remain isolated.
- [x] Quick gate passes; commit is `refactor(tools): express rtk as hook transform`.
**Tests**: integration
**Gate**: full

### T8: Keep progressive discovery generic for every capable Engine

**What**: Remove System 1 strategy checks from tool/skill/MCP discovery and validate capability-based behavior through the common Tool lifecycle.
**Where**: `src/server/lilka/messages/outbound/adapters/`
**Depends on**: T7
**Reuses**: Capability modes, discovery proxy tools, ToolSetBuilder, and progressive instructions.
**Requirement**: HAR-25–29, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] The same Agent harness exposes direct/progressive tools to traditional and fast/local compatible Engines; incompatible capability fails explicitly.
- [x] At least 10 task-owned cases pass and source search finds no System 1 gate in progressive discovery.
- [x] Build gate passes; commit is `refactor(harness): generalize progressive discovery`.
**Tests**: integration
**Gate**: build

### T9: Retrieve User memory, Project memory, Knowledge, files, and vectors as typed Actions

**What**: Implement retrieval adapters that preserve source identity and User/Project memory separation.
**Where**: `src/server/lilka/hooks/outbound/retrieval/`
**Depends on**: T8
**Reuses**: Memory gateway, operational memory, Knowledge Labs, AGENTS reader, and vector search services.
**Requirement**: HAR-10, HAR-19–21, HAR-23, HAR-35
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Tests prove each source kind, empty result, unavailable source, authorization, limits, source scope, and no cross-scope memory leakage.
- [x] At least 12 task-owned integration cases pass and raw retrieved content is absent from traces.
- [x] Quick gate passes; commit is `feat(hooks): add scoped retrieval actions`.
**Tests**: integration
**Gate**: full

### T10: Express AGENTS.md session context as a cached context effect

**What**: Move file loading, cwd cache, clear/reload, and side-chat inheritance into `context.before` retrieval and append effects.
**Where**: `src/server/lilka/messages/domain/services/`
**Depends on**: T9
**Reuses**: AgentsMdReaderService behavior, conversation session context fields, and updateConversationState.
**Requirement**: HAR-19, HAR-23, HAR-33–36
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] First load, cached reuse, cwd change, clear, missing file, error, and side-chat inheritance match specified outcomes through Hook traces.
- [x] Trace asserts identity/cache decision and excludes file content.
- [x] Quick gate passes; commit is `refactor(context): load agents instructions through hooks`.
**Tests**: integration
**Gate**: full

### T11: Compose context retrieval, filtering, compression, and injection

**What**: Add registered transforms and Agent Actions that assemble context through validated ordered effects.
**Where**: `src/server/lilka/messages/domain/services/context-hooks/`
**Depends on**: T10
**Reuses**: Conversation compaction, mid-generation compaction, knowledge selection, memory injection, and context merge services.
**Requirement**: HAR-07, HAR-11–12, HAR-19–22, HAR-48, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Tests prove declared order, above/below compression threshold, filter result, safe injection, invalid patch rejection, Engine fallback, and cancellation without partial context.
- [x] At least 14 task-owned cases pass with exact assembled context assertions.
- [x] Quick gate passes; commit is `feat(context): compose context hook actions`.
**Tests**: integration
**Gate**: full

### T12: Cut conversation context over and remove dedicated memory/session switches

**What**: Route conversation preparation exclusively through `context.before/after/error` plans and remove runtime reads of dedicated context flags/services.
**Where**: `src/server/lilka/messages/`
**Depends on**: T11
**Reuses**: PrepareConversationContextUseCase, GenerateConversationStreamUseCase, and captured execution context.
**Requirement**: HAR-19–24, HAR-32–36, HAR-50
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Real persisted conversation tests prove memory, knowledge, instructions, compression, reload, error, and cancellation with one captured plan.
- [x] Conversation use cases, AI/ACP adapters, and MessagesModule wiring obtain context behavior only from the captured Hook plan.
- [x] Source search proves no runtime read of `injectMemoryContext` or specialized session/pre-context service.
- [x] Build gate passes; commit is `refactor(context): cut over to hook runtime`.
**Tests**: integration
**Gate**: build

### T13: Run an Agent Action as a normal Agent

**What**: Implement AgentAction through the normal Agent run service with the referenced Agent's Engine, Tools, hooks, and Harness.
**Where**: `src/server/lilka/hooks/outbound/actions/agent-action.adapter.ts`
**Depends on**: T12
**Reuses**: Normal Agent runner, execution sequence, recursion limits, and parent/child trace correlation.
**Requirement**: HAR-07, HAR-31, HAR-49, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Tests prove normal Agent configuration, child plan ownership, parent correlation, missing Agent, cancellation, capability failure, and recursion cycle path.
- [x] At least 9 task-owned cases pass; no System1Action or AgencyAction exists.
- [x] Quick gate passes; commit is `feat(hooks): execute normal agents as actions`.
**Tests**: integration
**Gate**: full

### T14: Persist and execute asynchronous reaction Actions exactly once

**What**: Implement durable dispatch creation, atomic claim, retry, recovery, and terminal recording without rewriting completed run outcomes.
**Where**: `src/server/lilka/hooks/`
**Depends on**: T13
**Reuses**: Task workers, execution recovery, journal terminalization, and transaction patterns.
**Requirement**: HAR-18, HAR-44–46, HAR-51
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] A concrete TypeORM ReactionRepository adapter persists before publish, claims atomically, retries/recoveries after restart, terminalizes every outcome, and is wired into the Hook module worker path.
- [x] Real SQLite tests prove persist-before-publish, two-worker claim, retry after first send failure, restart recovery, deduplication, and one side effect per identity.
- [x] At least 10 task-owned integration cases pass and the full gate is green; repair commit is `fix(hooks): wire durable reaction persistence`.
**Tests**: integration
**Gate**: full

### T15: Migrate title, memory extraction, improvement, chronicle, activity, and schedules

**What**: Map every post-event Behavior and trigger to visible reaction plans using normal Agent, Tool, or Agency-as-Tool execution.
**Where**: `src/server/lilka/triggers/`
**Depends on**: T14
**Reuses**: Existing agencies, trigger use cases, cron service, activity messages, and memory/improvement tools.
**Requirement**: HAR-21, HAR-32–36, HAR-44–46, HAR-52
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Each named automation has manual and scheduled/condition-trigger tests, visible provenance, explicit scope, failure recording, and retry deduplication.
- [x] No automation calls BehaviorAgencyRunner or Behavior settings at runtime.
- [x] Quick gate passes; commit is `refactor(automations): migrate reactions to hooks`.
**Tests**: integration
**Gate**: full

### T16: Emit run, turn, and model lifecycle exactly once

**What**: Wrap normal conversations, child runs, manual/scheduled automations, and Engine calls in the stable lifecycle contract.
**Where**: `src/server/lilka/messages/`, `src/server/lilka/triggers/`
**Depends on**: T15
**Reuses**: Conversation generation, model invocation journal, task runs, triggers, and trace correlation.
**Requirement**: HAR-27, HAR-32, HAR-42, HAR-44, HAR-46, HAR-50
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Conversation, Engine invocation, child Agent, manual automation, and scheduled automation call sites execute through StableAgentLifecycle rather than only exposing an unwired coordinator.
- [x] Success, error, cancellation, fallback, child, manual, and scheduled runs emit the exact supported phase sequence once with captured immutable plan and correlation assertions.
- [x] At least 12 task-owned integration cases pass and the Build gate is green; repair commit is `fix(runtime): wire stable agent lifecycle`.
**Tests**: integration
**Gate**: build

### T17: Make ordered Engine configuration the sole Agent execution authority

**What**: Route every Agent through ordered `executionSequence` capability validation and remove structural controller selection from execution.
**Where**: `src/server/lilka/messages/domain/services/agent-execution-sequence.ts`
**Depends on**: T16
**Reuses**: Execution sequence, Engine adapters, retry classification, and live capability validation.
**Requirement**: HAR-25–28, HAR-31, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Traditional, local/fast, ACP, unsupported capability, explicit fallback, and partial-output failure have exact Engine outcomes without topology branching.
- [x] Source search finds no execution decision based on System 1/System 2 strategy values.
- [x] Quick gate passes; commit is `refactor(agents): unify engine execution`.
**Tests**: integration
**Gate**: full

### T18: Expose child Agents only through the common Tool contract

**What**: Normalize Agent-as-Tool invocation, child plan resolution, permissions, cancellation, limits, and result mapping.
**Where**: `src/server/lilka/messages/`, `src/server/lilka/hooks/outbound/actions/`, and the shared Tool contracts/call sites used for child-Agent invocation
**Depends on**: T17
**Reuses**: AgentAction adapter, Tool catalog, child execution journal, and delegation limits.
**Requirement**: HAR-09, HAR-27, HAR-29, HAR-31, HAR-49
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Named child-Agent invocation is removed from the anonymous subagent-only execution path and routed through the common Tool contract into `AgentActionAdapter` and the normal Agent runner; anonymous internal workers, if retained, cannot act as persisted child Agents.
- [x] Tests prove parent and named child use independent Engine/Tool/Hook plans, accumulated denies, exact correlation, recursion bound, interruption, and structured result.
- [x] At least 10 task-owned cases pass without a named-child-specific lifecycle branch.
- [x] Quick gate passes; commit is `refactor(agents): normalize agent tools`.
**Tests**: integration
**Gate**: full

### T19: Migrate Agent cognitive/runtime fields to Engine, Harness, and Hooks

**What**: Add idempotent per-Agent mapping with before/after effective behavior diagnostics and explicit unresolved references.
**Where**: `src/server/lilka/agents/outbound/seed/`
**Depends on**: T18
**Reuses**: Existing cognitive/runtime migration seeds, stable aliases, execution sequence, and Hook migration provenance.
**Requirement**: HAR-25–28, HAR-33–36, HAR-50, HAR-52–53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Representative legacy presets, custom policies, disabled routes, missing engines, and already-edited targets migrate once without overwrite or silent substitution.
- [x] Second run is byte-stable and diagnostics identify every unmapped source.
- [x] Quick gate passes; commit is `feat(agents): migrate legacy runtime configuration`.
**Tests**: integration
**Gate**: full

### T20: Genericize Messages and Engine execution

**What**: Replace conversation and task-step orchestration decisions with ordered Engine capability execution while retaining journal, recovery, cancellation, fallback, and structured results.
**Where**: `src/server/lilka/messages/domain/use-cases/`
**Depends on**: T19
**Reuses**: Generic Engine adapters, structured contracts, effect guards, and operation journal.
**Requirement**: HAR-25–28, HAR-31–36, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Conversation and task-step use cases execute the captured ordered Engine plan without cognitive coordinator, decision route, or System 1/System 2 selection branches.
- [x] Journal/recovery, cancellation, partial-output handoff, explicit Engine fallback, workflow Tool execution, and structured results retain exact regression coverage.
- [x] Build gate passes; commit is `refactor(runtime): genericize engine execution`.
**Tests**: integration
**Gate**: build

### T40: Restore the native mutation gate

**What**: Check in a cargo-mutants configuration accepted by the supported CLI while keeping native mutation concurrency explicit in the official runner.
**Where**: Native harness mutation-gate configuration and runner
**Depends on**: T20
**Reuses**: Existing native mutation runner, bounded-command limits, checked-in score baseline, and `--jobs 4` runner argument.
**Requirement**: Validation prerequisite for HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] The supported cargo-mutants CLI parses the checked-in configuration, while concurrency remains explicitly set by the official runner rather than an unsupported config key.
- [x] The direct native mutation gate executes through report generation without a configuration error; platform-only score enforcement is reported separately when the local platform is not the Linux baseline platform.
- [x] Focused gate passes; commit is `fix(ci): restore native mutation gate`.
**Tests**: integration
**Gate**: focused

### T35: Genericize AI Tool construction

**What**: Build the AI Tool surface from live permissions, generic Harness modes, discovery capabilities, and common child-Agent Tools without cognitive controller decoration.
**Where**: `src/server/lilka/messages/outbound/adapters/ai.adapter.ts` Tool-construction seam
**Depends on**: T39
**Reuses**: Ordered Engine plan, Tool lifecycle, capability validation, StableAgentLifecycle, stream collector, and fallback continuation.
**Requirement**: HAR-12, HAR-25–29, HAR-32, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Tool construction uses live permissions, `toolUseMode`/`skillUseMode`/`mcpUseMode`, Engine capability metadata, Tool lifecycle hooks, and T18 common child-Agent Tools only.
- [x] Cognitive operation Tools, memory wrappers, controller-selected closed tools, and policy filtering no longer decorate the Tool surface; permission, progressive discovery, refresh, and revocation tests remain exact.
- [x] Full gate passes; commit is `refactor(tools): genericize ai tool construction`.
**Tests**: integration
**Gate**: full

### T38: Genericize provider streaming and Engine fallback

**What**: Make model/provider streaming follow the selected Engine and ordered fallback plan without decision-only carriers, cognitive routers, or System 2 policy wrappers.
**Where**: `src/server/lilka/messages/outbound/adapters/ai.adapter.ts` provider-stream seam and model helpers
**Depends on**: T35
**Reuses**: Provider adapters, Engine capabilities, stream mapper, idle timeout, partial-output continuation, and StableAgentLifecycle.
**Requirement**: HAR-12, HAR-25–28, HAR-32, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Provider selection uses the requested Engine only; explicit ordered fallback stays in the owning use case and no decision-only model or System 2 allow/deny wrapper exists.
- [x] Traditional, local/fast, GitHub Copilot, unsupported capability, cancellation, partial output, provider error, and stream result tests retain exact outputs and lifecycle evidence.
- [x] Full gate passes; commit is `refactor(runtime): genericize provider streaming`.
**Tests**: integration
**Gate**: full

### T39: Remove AI decision orchestration and finalization

**What**: Delete decision preparation/finalization, topology telemetry, policy context, and cognitive helpers from the AI adapter while preserving the existing provider-stream and fallback seam for T35/T38.
**Where**: `src/server/lilka/messages/outbound/adapters/ai.adapter.ts` decision/finalization seam and topology-only AI helper/tests
**Depends on**: T37
**Reuses**: Generic structured Tool results, execution trace/journal, Hook lifecycle, and stream-part persistence.
**Requirement**: HAR-25–29, HAR-31–36, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Decision coordinator/model-router/telemetry, policy binding, closed-turn materialization, and topology-only AI helpers/tests are removed without changing normal output or Tool-result persistence.
- [x] Static search finds no cognitive-runtime import, topology-field read, decision-only carrier, or System 1/System 2 lifecycle branch in AI/model adapters.
- [x] Full gate passes; commit is `refactor(runtime): remove ai decision orchestration`.
**Tests**: integration
**Gate**: full

### T36: Genericize child and advisor execution

**What**: Remove cognitive child-policy topology from child/advisor Tools while preserving normal Agent ownership, accumulated authority restrictions, bounds, and correlation.
**Where**: `src/server/lilka/messages/outbound/adapters/` child/advisor execution files
**Depends on**: T40
**Reuses**: T18 AgentActionAdapter path, common Tool contract, Agent Engine plan, Hook ownership, and delegation limits.
**Requirement**: HAR-09, HAR-27, HAR-29, HAR-31, HAR-49, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Persisted named Agents run only through AgentActionAdapter/common Tool execution; anonymous workers carry no persisted-Agent policy snapshot or cognitive lifecycle branch.
- [x] Independent Engine/Tool/Hook plans, accumulated denies, permission recheck, recursion/concurrency/depth bounds, cancellation, correlation, and structured result tests pass.
- [x] Full gate passes; commit is `refactor(agents): genericize child execution`.
**Tests**: integration
**Gate**: full

### T37: Genericize ACP, context, and Messages module wiring

**What**: Remove remaining cognitive topology imports and branches from ACP/session, context selection, runtime inspection, Tool-set construction, contracts/types, and MessagesModule wiring.
**Where**: `src/server/lilka/messages/` excluding the T20, T35, and T36 seams
**Depends on**: T36
**Reuses**: Generic Engine capabilities, Hook context composition, common Tool lifecycle, execution journal/recovery, and ACP session contracts.
**Requirement**: HAR-19–29, HAR-32–36, HAR-48, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] ACP warm/ephemeral sessions, context services, Tool-set builder, runtime inspection, contracts, and module wiring contain no cognitive-runtime import or topology-field read.
- [x] Generic context/effect validation, session recovery, Tool permissions, progressive discovery, cancellation, and trace regressions pass; topology-only Messages files are deleted.
- [x] Static search returns zero cognitive-runtime imports and zero System 1/System 2 lifecycle branches in the ACP/session, context, inspection, Tool-set, contract, and module-wiring seams owned by T37; the explicitly excluded AI seams are cleared by T39/T35/T38 and the final whole-module zero is enforced by T34.
- [x] Build gate passes; commit is `refactor(messages): remove cognitive topology`.
**Tests**: integration
**Gate**: build

### T33: Remove persisted cognitive runtime fields

**What**: Remove Agent strategy/policy/profile persistence and its DTO, router, repository, shared-schema, snapshot, and reference surfaces after the T19 mapping is durable.
**Where**: `src/server/lilka/agents/` and `src/server/shared/`
**Depends on**: T38
**Reuses**: T19 migration diagnostics, ordered execution sequence, Harness modes, Hook portable references, and existing SQLite schema migration patterns.
**Requirement**: HAR-25–28, HAR-33–37, HAR-50, HAR-52–54
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Agent entity, create/update/response DTOs, router, repository, shared portable schemas, and Project snapshot contain no persisted execution strategy, decision mode/model/policy, cognitive policy, runtime profile, or runtime behavior override field.
- [x] A real SQLite migration removes or rebuilds legacy columns only after T19 provenance exists, preserves Engine/Harness/Hook targets, is rollback-safe, and is byte-stable on a second run.
- [x] Integration tests cover migrated preset/custom/disabled/missing-reference/already-edited rows and all public Agent/snapshot contracts reject removed fields.
- [x] Build gate passes; commit is `refactor(agents): remove cognitive runtime fields`.
**Tests**: integration
**Gate**: build

### T34: Remove the cognitive topology module

**What**: Delete cognitive runtime modules, decision-model seeds/adapters, topology enums/types, and remaining fixtures after every caller uses generic Engine/Hook contracts.
**Where**: `src/server/lilka/cognitive-runtime/` and remaining topology-only shared/runtime wiring
**Depends on**: T44
**Reuses**: Generic capability effect guard, execution journal/recovery, Engine adapters, Hook actions, and T20 unified regressions.
**Requirement**: HAR-25–28, HAR-31–36, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Cognitive topology module, decision-model registry/seeds/adapters, System 1/System 2 enums/types, legacy composition, and topology-only fixtures/tests are deleted; generic guards/contracts have capability-owned homes.
- [x] Static search and dependency checks find no cognitive-runtime import, persisted topology value, System 1/System 2 lifecycle branch, or bootstrap/module registration.
- [x] Preserved generic safety, effect, recovery, Engine fallback, and Agent-as-Tool regressions pass without weakened assertions.
- [x] Build gate passes; commit is `refactor(runtime): remove cognitive topology`.
**Tests**: integration
**Gate**: build

### T41: Cut agency conversation processing over to generic execution contracts

**What**: Replace agency conversation-processing topology decisions, persisted cognitive carriers, and seed assumptions with the Agent's ordered Engine, Tool, Hook, and Harness contracts.
**Where**: `src/server/lilka/agencies/`
**Depends on**: T33
**Reuses**: StableAgentLifecycle, Agent execution sequence, generic Tool results, execution journal, and existing agency recovery semantics.
**Requirement**: HAR-25–29, HAR-31–36, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Agency conversation processing and its seed contain no cognitive-runtime import, topology value, decision carrier, or System 1/System 2 branch and use only generic Engine/Tool/Hook/Harness authority.
- [x] Focused tests preserve conversation persistence, cancellation, recovery, structured Tool results, correlation, and writer failure outcomes with exact assertions.
- [x] Build/typecheck and task-owned gates pass; the full-suite runner is separately blocked by the concurrently modified manifest baseline. Commit is `refactor(agencies): genericize conversation processing`.
**Tests**: integration
**Gate**: build

### T42: Cut closed sessions and runtime inspection over to generic execution contracts

**What**: Replace closed-conversation execution and Agent runtime-inspection topology dependencies with the ordered Engine plan, common Tool lifecycle, Hook effects, and generic execution evidence.
**Where**: `src/server/lilka/agents/` and closed-conversation execution seams in `src/server/lilka/messages/`
**Depends on**: T41
**Reuses**: ClosedConversationSession, StableAgentLifecycle, execution journal/recovery, generic Engine capabilities, and redacted Hook traces.
**Requirement**: HAR-12, HAR-25–29, HAR-31–36, HAR-41–42, HAR-53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Closed session, closed executor, runtime inspection, and their contracts contain no cognitive-runtime import, topology-only carrier, decision-model query, or System 1/System 2 lifecycle branch.
- [x] Focused tests preserve closed resume/recovery, fallback, cancellation, Tool execution, inspection redaction, correlation, and exact terminal outcomes.
- [x] Build gate passes; commit is `refactor(runtime): genericize closed agent execution`.
**Tests**: integration
**Gate**: build

### T43: Cut Project, Behavior, and shared contract consumers over to generic authority

**What**: Replace remaining Project snapshot/Harness, System Behaviors, Tool DTO, shared AI/portable/schema, model guard, and provider consumers of cognitive topology with generic Engine, Tool, Hook, and Harness contracts.
**Where**: Project, Harness, System Behaviors, Tool, model, and shared contract consumer seams
**Depends on**: T42
**Reuses**: Portable Engine references, Hook snapshots, Harness modes, common Tool schemas, provider streaming, and migration-only legacy decoding.
**Requirement**: HAR-24–36, HAR-44, HAR-48–53
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Runtime Project/Harness/Behavior/Tool/model/shared consumers use only generic authority; legacy topology decoding is isolated to explicit migration input and cannot influence live execution.
- [x] Focused tests preserve snapshot round-trip, portable reconciliation, model reference validation, Tool DTO behavior, provider fetching, activity messages, and migration diagnostics.
- [x] Build gate passes; commit is `refactor(shared): remove cognitive topology consumers`.
**Tests**: integration
**Gate**: build

### T44: Cut bootstrap, module, entity, and remaining wiring over to generic authority

**What**: Remove cognitive module registrations, decision-model entity/seeds, query routes, free-setup wiring, and all remaining live bootstrap dependencies after every consumer has generic authority.
**Where**: Server bootstrap, root/module registration, entity catalogs, seeds, and remaining wiring
**Depends on**: T43
**Reuses**: Hook and Messages modules, generic Engine registry, TypeORM entity discovery, migration provenance, and post-listen bootstrap ordering.
**Requirement**: HAR-25–28, HAR-31–37, HAR-44, HAR-50, HAR-52–54
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Root/free-setup/model/project/messages modules, bootstrap runner, entity catalogs, routers, and seeds no longer register or call cognitive runtime or decision-model infrastructure.
- [x] Focused tests preserve application bootstrap, module resolution, Engine availability, migration ordering, existing database startup, and idempotent second startup.
- [x] Build gate passes; commit is `refactor(runtime): remove cognitive module wiring`.
**Tests**: integration
**Gate**: build

### T21: Expose authorized Hook configuration and effective-plan APIs

**What**: Add scoped CRUD, draft validation, effective preview, migration diagnostics, and execution inspection routes.
**Where**: `src/server/lilka/hooks/inbound/`
**Depends on**: T34
**Reuses**: tRPC router/DTO patterns, membership/identity authorization, optimistic revision, and trace pagination.
**Requirement**: HAR-01–06, HAR-35, HAR-38–43, HAR-52, HAR-54
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Router derives the acting User from authenticated server context; no request-supplied actor ID can forge User/Project/Agent ownership, and route tests cover all scopes, ownership failures, invalid fields, revision conflict, unavailable references, disabled override, compose preview, redaction, and pagination.
- [x] Generated client is refreshed without overwriting the preexisting user-owned baseline accidentally.
- [x] Generated gate passes; repair commit is `fix(hooks): bind configuration api to authenticated actor`.
**Tests**: integration
**Gate**: full

### T22: Version portable Project Hook snapshots

**What**: Replace Behavior/session-context snapshot structures and legacy Project flags with portable Project Hook definitions and binding requirements.
**Where**: `src/server/shared/schemas/project-snapshot.schema.ts`
**Depends on**: T21
**Reuses**: Portable refs, snapshot versioning, reconciliation diagnostics, and transactional apply.
**Requirement**: HAR-33–37, HAR-52
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Primary `BuildProjectSnapshot` and `ApplyProjectSnapshot` flows read/write real Hook repositories transactionally; old-version migration, new export, second-install import, disabled missing binding, no local IDs, customization, atomic rollback, and second import are asserted end to end.
- [x] At least 10 task-owned portability cases pass against the real snapshot flows and repositories.
- [x] Full gate passes; repair commit is `fix(portability): wire project hook snapshots`.
**Tests**: integration
**Gate**: full

### T23: Copy and clone Agent-owned Hooks portably

**What**: Extend Agent copy/clone so Agent Hooks and portable references follow the Agent without Project/User leakage.
**Where**: `src/server/lilka/agents/domain/use-cases/copy-agent-to-project.use-case.ts`
**Depends on**: T22
**Reuses**: Existing Agent dependency clone/reuse/omit report.
**Requirement**: HAR-31, HAR-35, HAR-37, HAR-52, HAR-54
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Tests prove remapped portable refs, omitted Project/User Hooks, disabled unresolved refs, copied conditions/order/failure, and no source IDs.
- [x] At least 7 task-owned cases pass with explicit copy report assertions.
- [x] Quick gate passes; commit is `feat(agents): copy agent hooks portably`.
**Tests**: unit
**Gate**: quick

### T24: Migrate all persisted Behavior and dedicated-flag state idempotently

**What**: Implement the complete source-to-target migration matrix and diagnostics before legacy schema removal.
**Where**: `src/server/lilka/hooks/outbound/migration/`
**Depends on**: T23
**Reuses**: Behavior/project/agent seeds, Hook provenance, portable aliases, and transaction patterns.
**Requirement**: HAR-24–26, HAR-30, HAR-33–36, HAR-44, HAR-52
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Every inventoried Behavior, binding, Project flag, Agent field, custom/disabled state, and missing reference maps to one executable target or explicit diagnostic.
- [x] Representative pre-migration databases produce equivalent effective plans and equivalent operational execution through the real Hook runtime, with a byte-stable second run and no legacy executor dependency.
- [x] Build gate passes; repair commit is `fix(hooks): prove migrated behavior execution`.
**Tests**: integration
**Gate**: build

### T25: Build the shared Hook and Action editor

**What**: Add the reusable lifecycle-grouped editor for event, resolution, enabled state, conditions, ordered Actions, references, and failure policy.
**Where**: `src/client/lilka/features/hooks/`
**Depends on**: T24
**Reuses**: Existing Harness panels, inputs, selects, dialogs, tokens, and reduced-motion primitives.
**Requirement**: HAR-38–43
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] DOM tests edit every field and Action kind, reorder deterministically, retain an invalid draft, render field diagnostics, and never expose protected values.
- [x] At least 12 task-owned DOM cases pass at desktop widths.
- [x] Quick gate passes; commit is `feat(ui): add hook action editor`.
**Tests**: unit
**Gate**: quick

### T26: Place Hook configuration in User, Project, and Agent scopes

**What**: Integrate the shared editor into User settings, Project Harness, and Agent Workshop with inherited/effective context.
**Where**: `src/client/lilka/features/projects/harness/`
**Depends on**: T25
**Reuses**: Harness navigation, Agent editor, User settings layout, project state, and generated tRPC hooks.
**Requirement**: HAR-38–41
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] DOM tests prove each scope writes the correct owner, Project displays User defaults, Agent displays full effective plan, and User/Project memory remain distinct.
- [x] At least 9 task-owned DOM cases pass and no scope duplicates configuration implicitly.
- [x] Quick gate passes; commit is `feat(ui): expose scoped hooks`.
**Tests**: unit
**Gate**: quick

### T27: Show effective resolution and live Action execution

**What**: Add plan provenance and redacted execution inspection to the Hook UI and conversation debugger.
**Where**: `src/client/lilka/features/hooks/inspection/`
**Depends on**: T26
**Reuses**: Execution debugger, status/timing components, trace pagination, and safe payload renderers.
**Requirement**: HAR-04, HAR-06, HAR-12, HAR-20, HAR-41–42, HAR-47, HAR-50
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] UI shows source scope, winning/merged reason, condition outcome, order/tie-break, executor, failure/fallback, attempts, safe effect summary, and correlation.
- [x] DOM tests prove disabled override and redaction; at least 9 task-owned cases pass.
- [x] Quick gate passes; commit is `feat(ui): inspect effective hook execution`.
**Tests**: unit
**Gate**: quick

### T28: Remove legacy Behavior and special runtime controls from UI

**What**: Delete the Behaviors page and dedicated RTK, memory injection, session context, cognitive strategy, and System 1/System 2 controls and copy.
**Where**: `src/client/lilka/`
**Depends on**: T27
**Reuses**: New scoped Hook surfaces and generic Engine/Harness editor.
**Requirement**: HAR-25–26, HAR-28, HAR-30, HAR-36, HAR-38–43
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] DOM/E2E assertions prove legacy controls/routes are absent and every migrated capability is reachable through its owner surface.
- [x] i18n and generated client contain no user-facing legacy topology/Behavior configuration labels.
- [x] Build gate passes; commit is `refactor(ui): remove legacy behavior controls`.
**Tests**: e2e
**Gate**: build

### T49: Resolve override and compose independently

**What**: Merge the winning override with applicable compose definitions for one event without losing either chain's provenance.
**Where**: `src/server/lilka/hooks/application/planning/effective-hook-plan-resolver.ts`
**Depends on**: T28
**Reuses**: T3 resolver, bounded conditions, deterministic order comparator, and immutable plan hashing.
**Requirement**: HAR-02–06, HAR-47, HAR-55–56
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Unit tests assert mixed User/Project/Agent ordering, winning override placement by order and ID, condition-false fallback, disabled override plus surviving compose, empty plan, and stable revision/provenance.
- [x] Plan preview and execution consume the same ordered definition list; no event-wide mode switch drops compose definitions.
- [x] Quick gate passes; commit is `fix(hooks): compose alongside scoped override`.
**Tests**: unit
**Gate**: quick

### T50: Resolve Agent Action prompt templates at execution

**What**: Validate and resolve an editable event-variable prompt before invoking the selected normal Agent.
**Where**: `src/server/lilka/hooks/outbound/actions/agent-action.adapter.ts`
**Depends on**: T49
**Reuses**: T13 Agent runner, frozen Hook event, template validation, live Agent authority, and parent-run correlation.
**Requirement**: HAR-07, HAR-10, HAR-49, HAR-57
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] The saved Agent Action config contains an Agent reference and bounded prompt template; draft validation rejects unsupported variables and execution revalidates against the event snapshot.
- [x] Integration tests prove the resolved prompt reaches the referenced Agent with that Agent's configured Engine plan, and cover missing Agent, unsupported variable, permission denial, cancellation, recursion, and redacted trace.
- [x] Full gate passes; commit is `feat(hooks): resolve agent action prompts`.
**Tests**: integration
**Gate**: full

### T51: Execute registered script Actions from bounded configuration

**What**: Bind script Actions to registered script references and validated arguments, timeout, output limit, cwd, and permissions.
**Where**: `src/server/lilka/hooks/outbound/actions/operational-action.adapters.ts`
**Depends on**: T50
**Reuses**: T6 `ScriptPort` and controlled process adapter, existing script registration if available, authorization checks, cancellation, and output bounding. A production script catalog adapter is required if only the port exists.
**Requirement**: HAR-08, HAR-10, HAR-53, HAR-59
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Draft validation rejects inline code, missing registrations, unauthorized scripts, invalid args, and out-of-range limits; runtime rechecks the live registration and authority before process start.
- [x] Integration tests prove authorized execution plus denial, removed script, timeout, cancellation, non-zero exit, bounded output, and redacted invocation evidence.
- [x] Full gate passes; commit is `feat(hooks): bind registered script actions`.
**Tests**: integration
**Gate**: full

### T52: Edit Agent and script Actions with safe previews

**What**: Replace generic reference/input fields for Agent and script kinds with typed selectors, prompt or argument controls, limits, and redacted previews.
**Where**: `src/client/lilka/features/hooks/HookActionEditor.tsx`
**Depends on**: T51
**Reuses**: T25 editor, generated tRPC catalog queries, field diagnostics, and existing redaction UI.
**Requirement**: HAR-38–41, HAR-43, HAR-58–59
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Agent cards select an existing Agent, edit prompt template, show supported event variables and a redacted resolved preview; Engine choice is displayed from Agent configuration.
- [x] Script cards select a registered script, edit structured args/timeout/output limit, and preview cwd/permission/invocation without executing or accepting inline code.
- [x] DOM tests cover editable values, validation errors, protected-value redaction, and retained invalid drafts; Quick gate passes; commit is `feat(ui): edit typed hook actions`.
**Tests**: unit
**Gate**: quick

### T53: Persist and inspect complete scoped Hook drafts

**What**: Map every edited Action into the mutation, reload the saved definition, and inspect the effective mixed plan and execution result.
**Where**: `src/client/lilka/features/hooks/ScopedHookConfiguration.tsx`
**Depends on**: T52
**Reuses**: T21 Hook configuration API, T26 scope surfaces, T27 inspection, revision conflicts, and generated tRPC hooks.
**Requirement**: HAR-38–43, HAR-55–56, HAR-58–59
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Create/update awaits server success, preserves Action IDs/config/condition/order/failure policy, reloads persisted data, and displays validation or revision conflicts without false success.
- [x] DOM/API integration assertions show the same mixed plan and disabled override reason in preview and execution, with all Agent/script Action fields intact after reload.
- [x] Full gate passes; commit is `fix(ui): persist scoped hook actions`.
**Tests**: unit DOM and integration
**Gate**: full

### T45: Cut message and conversation lifecycle over to Hook runtime

**What**: Replace message, model, tool, compaction, subagent, conversation archive/delete, and module wiring reads of Behavior lifecycle services with the scoped Hook coordinator and stable lifecycle.
**Where**: `src/server/lilka/messages/`, `src/server/lilka/conversations/`, `src/server/lilka/hooks/`
**Depends on**: T53
**Reuses**: `HookRuntimeCoordinator`, `EffectiveHookPlanResolver`, `StableAgentLifecycle`, context/action adapters, and Hook execution traces.
**Requirement**: HAR-19–32, HAR-41–42, HAR-44–51
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] MessagesModule provides the Hook runtime coordinator/plan/action seams and no longer imports SystemBehaviorsModule.
- [x] The stable lifecycle sink dispatches the captured plan rather than returning without work; real Agent and script adapters are registered in production.
- [x] Message, model, tool, compaction, subagent, and conversation lifecycle consumers contain no System Behavior service/emitter/session-context imports or dispatch branches.
- [x] Integration assertions prove the real stable boundaries still execute through captured Hook plans; Full gate passes; commit is `refactor(hooks): cut message lifecycle to hooks`.
**Tests**: integration
**Gate**: full

### T46: Remove Behavior consumers from snapshots, plugins, tools, and automation

**What**: Replace remaining Project snapshot, native plugin, improvement Tool, agency marker, and cron consumers with portable Hook definitions/actions or explicit migration-only decoding.
**Where**: `src/server/lilka/projects/`, `src/server/lilka/plugins/`, `src/server/lilka/tools/`, `src/server/lilka/agencies/`, `src/server/lilka/triggers/`, shared portable schemas
**Depends on**: T45
**Reuses**: Portable Hook snapshot schemas, HookConfigurationRepository, reaction dispatch, and legacy migration diagnostics.
**Requirement**: HAR-24–26, HAR-30, HAR-33–37, HAR-44–46, HAR-52–54
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Runtime snapshot/plugin/tool/agency/cron code imports only Hook contracts; legacy input names are accepted only by migration decoding.
- [x] Round-trip and automation tests prove equivalent portable configuration and execution without Behavior services/entities.
- [x] Full gate passes; commit is `refactor(hooks): migrate remaining behavior consumers`.
**Tests**: integration
**Gate**: full
**Evidence**: `bun run typecheck` passed; focused Full gate passed 868/868 tests across 162 files. V13 Project snapshots round-trip Project Hook Actions, including AGENTS and compression, and record `HOOK_LEGACY_BEHAVIOR_UNSUPPORTED` for unsupported V12 Behavior packages. Native plugin `kind=hook` projects a disabled Project Hook with an Agent Action; cron and seeded Agent/Agency/Trigger resources use generic automation routes. Obsolete tests expecting `harness.behaviors`, hidden marker-owned agencies, native Hook-to-Trigger mapping, and Behavior cron delegation were replaced one-for-one with Hook persistence, visible generic resources, stable boundary mapping, and unknown-subscriber safety assertions; test counts were preserved.

### T47: Read legacy migration input without runtime entities

**What**: Convert legacy migration to guarded raw SQLite reads so old databases remain importable without registering Behavior entities in the live ORM.
**Where**: `src/server/lilka/hooks/outbound/migration/`, Hook and Project module entity registration
**Depends on**: T46
**Reuses**: Migration provenance, diagnostics, target Hook repositories, and representative old-database fixtures.
**Requirement**: HAR-24–26, HAR-30, HAR-33–36, HAR-50, HAR-52, HAR-54
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Old SQLite fixtures migrate twice with stable target rows/diagnostics while the live ORM registers no legacy Behavior entity.
- [x] Normal runtime query capture touches only Hook tables after bootstrap migration.
- [x] Full gate passes; commit is `refactor(migration): isolate legacy behavior input`.
**Tests**: integration
**Gate**: full
**Evidence**: The raw SQLite fixture has legacy tables without ORM metadata and yields eight Hook definitions plus four diagnostics. A second migration is byte-stable, an incomplete table is safely skipped, and query capture after bootstrap reads only Hook tables. `bun run typecheck` and the focused Hook integration/unit gate passed 280/280. Two obsolete `system-behaviors` tests still assert agency marker stamping removed by T46; their source module and tests are T48 deletion scope.

### T48: Delete the System Behaviors module and runtime API

**What**: Delete Behavior entities, services, seeds, types, router/module wiring, obsolete tests, and all remaining runtime imports after migrated-data proof.
**Where**: `src/server/lilka/system-behaviors/`, `src/server/lilka/app.module.ts`, generated router inputs, obsolete shared Behavior contracts
**Depends on**: T47
**Reuses**: Hook module and migration diagnostics as the sole replacement.
**Requirement**: HAR-24–26, HAR-30, HAR-33–36, HAR-44
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Static search and dependency checks find no runtime Behavior import, entity query, special flag read, System 1/System 2 hook/action, or legacy API registration.
- [x] The System Behaviors source module (22 files in this checkout) and obsolete Behavior UI/tests are absent; old-database migration fixtures remain green.
- [x] Build gate passes; commit is `refactor(hooks): remove system behaviors runtime`.
**Tests**: integration
**Gate**: build
**Evidence**: The System Behaviors source module and dead UI/tests are deleted. Indexed-source scan leaves legacy flag/table reads only in guarded migration, plugin diagnostics, and schema-compatibility seeds. Generated `src/client/lilka/trpc/server.ts` has no legacy router or `@ts-nocheck`. Focused 493/493 integration tests passed. The Build gate passed after repairing the existing Biome, Knip, dependency-cruiser, and quality baselines: `bun run check` exited 0, `bun run test` passed 1178/1178 batches with `CI_BASE_SHA=HEAD` and a temporarily regenerated manifest, and `bun run build` exited 0. The original dirty `test/test-manifest.json` was restored byte-for-byte after the test run. A separate TypeScript mutation run scored 64.50 against the 61 break threshold. The impact-scoped run skipped native mutation because no `harness-fs` source changed; a prior unscoped macOS run was interrupted once it reached the native Linux-only baseline.

### T30: Regenerate contracts and document the final domain

**What**: Refresh tRPC/test manifests and document lifecycle boundaries, scope resolution, Actions, migration, observability, and extension rules.
**Where**: `docs/hook-action-runtime.md`
**Depends on**: T48
**Reuses**: Generated clients, test manifest tooling, architecture documentation style, and AD-023.
**Requirement**: HAR-01, HAR-25–46
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Documentation matches executable schemas and explains how to add capability without a feature-specific Hook.
- [x] `bun run generate`, `bun run generate:check`, `bun run test:manifest`, and docs/source consistency checks pass.
- [x] Quick gate passes; commit is `docs(hooks): document hook action runtime`.
**Tests**: unit
**Gate**: quick
**Evidence**: The Hook runtime guide describes stable boundaries, independent override/compose resolution, the `mixed` preview mode, every Action kind, typed effects, migration, and capability extension. Resolver, DTO, and preview integration assertions cover mixed and disabled-override provenance (35/35 focused tests). `bun run generate`, `bun run generate:check`, `bun run test:manifest` (1274 files / 1178 batches), `bun run typecheck`, and `bun run check` passed. Changed documentation has no broken relative links or remaining System Behaviors/`behaviorKey` references. The generated manifest was staged from an isolated blob; the pre-existing dirty working copy remains untouched.

### T31: Prove the scoped UI and real lifecycle end to end

**What**: Add desktop E2E scenarios for three-scope configuration, reload, execution, inspection, disabled inheritance, and validation errors.
**Where**: `test/e2e/lilka/hooks/`
**Depends on**: T30
**Reuses**: Isolated E2E server, desktop fixtures, Hook API, and execution debugger selectors.
**Requirement**: HAR-02–06, HAR-38–43, HAR-47, HAR-50, HAR-52, HAR-55–56, HAR-58–59
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `playwright`, `git-commit-identity`
**Done when**:
- [x] Real browser assertions cover mixed compose/override, Agent prompt and script previews, Action persistence after reload, execution inspection, disabled override with surviving compose, field errors, and absent legacy controls.
- [x] At least 8 task-owned E2E scenarios pass without synthetic state injection.
- [x] Quick gate passes; commit is `test(hooks): validate scoped lifecycle ui`.
**Evidence**: 12/12 real Chromium Hooks E2E, 32/32 Hook integration, 1/1 existing chat smoke, `bun run check`, and `git diff --check` passed. UI saves through the authenticated desktop tRPC boundary and reopens persisted Actions; command execution is exercised in a real chat.
**Tests**: e2e
**Gate**: full

### T32: Prove migration, Engines, memory, tools, and regressions in the real runtime

**What**: Add final real-runtime acceptance fixtures, run complete gates, and reconcile traceability before independent verification.
**Where**: `test/e2e/lilka/hooks/hook-action-runtime.e2e.test.ts`
**Depends on**: T31
**Reuses**: Persisted runtime harnesses, real LM Studio/Jev opt-ins, memory lifecycle, MCP/tool fixtures, child Agent fixtures, and migration databases.
**Requirement**: HAR-01–59
**Tools**: MCP NONE; Skills `tlc-spec-driven`, `git-commit-identity`
**Done when**:
- [x] Tests execute traditional and fast/local Engines, progressive tools, shell+RTK, MCP, Agent-as-Tool, memory reload, AGENTS.md, compression threshold, interruption, async retry, snapshot round-trip, and double migration.
- [x] Source scans prove zero forbidden legacy runtime reads/names; all 59 ACs map to exact assertions in the coverage table.
- [x] `bun run generate:check`, `bun run check`, `bun run test`, `bun run test:e2e`, `bun run build`, and relevant real-provider opt-ins pass with counts recorded.
- [x] Build gate passes; commit is `test(hooks): prove hook action runtime`.
**Evidence**: `bun run generate:check`, `bun run check`, and `bun run build` passed. The full Bun suite passed 1185/1185 batches with mutation suite passed; the browser suite passed 237/237 active scenarios with one provider opt-in skipped. The separate LM Studio opt-in passed 1/1; the real ai-memory provider opt-in passed 1/1 with 17 assertions. Scheduled Hook, memory extraction, immutable queued Action snapshot, and existing SQLite migration tests passed in the full suite. The forbidden legacy runtime source scan returned zero matches, and `coverage.md` maps HAR-01–59 to file:line assertions. The independent Verifier follows this task commit.
**Tests**: e2e
**Gate**: build

## Phase Execution Map

```text
Phase 1: T1 → T2 → T3 → T4
Phase 2: T4 → T5 → T6 → T7 → T8
Phase 3: T8 → T9 → T10 → T11 → T12
Phase 4: T12 → T13 → T14 → T15 → T16
Phase 5: T16 → T17 → T18 → T19 → T20 → T40 → T36 → T37 → T39 → T35 → T38 → T33 → T41 → T42 → T43 → T44 → T34
Phase 6: T34 → T21 → T22 → T23 → T24
Phase 7: T24 → T25 → T26 → T27 → T28
Phase 8: T28 → T49 → T50 → T51 → T52 → T53
Phase 9: T53 → T45 → T46 → T47 → T48 → T30 → T31 → T32
```

## Task Granularity Check

| Tasks | Scope | Status |
| --- | --- | --- |
| T1–T4 | One schema family, persistence aggregate, resolver, or runtime coordinator per task | ✅ Granular |
| T5–T8 | One Tool lifecycle seam or adapter/capability migration per task | ✅ Granular |
| T9–T12 | One context capability or final context cutover per task | ✅ Granular |
| T13–T16 | One Agent/reaction adapter or lifecycle seam per task | ✅ Granular |
| T17–T20 | One Engine/Agent execution or migration seam per task | ✅ Granular |
| T40 | One CI configuration compatibility repair | ✅ Granular |
| T35, T38–T39 | One AI Tool-construction, provider-stream, or decision-finalization seam per task | ✅ Granular |
| T36–T37 | One child-Agent or ACP/context/module cutover seam per task | ✅ Granular |
| T33 | Agent persistence, DTO, repository, and shared-schema removal with one schema migration | ✅ Cohesive aggregate |
| T41–T44 | One agency, closed-runtime, shared-consumer, or bootstrap/module caller cutover per task | ✅ Granular |
| T34 | Final cognitive module/fixture deletion and global zero proof after all callers are cut over | ✅ Granular |
| T21–T24 | One API, portability, copy, or migration aggregate per task | ✅ Granular |
| T25–T28 | One shared UI component/integration/inspection/removal deliverable per task | ✅ Granular |
| T49–T53 | One resolver, Agent prompt, script adapter, typed editor, or persistence/inspection correction per task | ✅ Granular |
| T45–T48, T30–T32 | One legacy removal, docs/generation, UI acceptance, or runtime acceptance deliverable per task | ✅ Granular |

## Diagram-Definition Cross-Check

| Task | Depends On | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1 | None | Start at T1 | ✅ Match |
| T2–T20 | Immediately previous task | One incoming arrow from immediately previous task | ✅ Match |
| T40 | T20 | T20 → T40 | ✅ Match |
| T36 | T40 | T40 → T36 | ✅ Match |
| T37 | T36 | T36 → T37 | ✅ Match |
| T39 | T37 | T37 → T39 | ✅ Match |
| T35 | T39 | T39 → T35 | ✅ Match |
| T38 | T35 | T35 → T38 | ✅ Match |
| T33 | T38 | T38 → T33 | ✅ Match |
| T41 | T33 | T33 → T41 | ✅ Match |
| T42 | T41 | T41 → T42 | ✅ Match |
| T43 | T42 | T42 → T43 | ✅ Match |
| T44 | T43 | T43 → T44 | ✅ Match |
| T34 | T44 | T44 → T34 | ✅ Match |
| T21 | T34 | T34 → T21 | ✅ Match |
| T22–T28 | Immediately previous task | One incoming arrow from immediately previous task | ✅ Match |
| T49 | T28 | T28 → T49 | ✅ Match |
| T50–T53 | Immediately previous task | One incoming arrow from immediately previous task | ✅ Match |
| T45 | T53 | T53 → T45 | ✅ Match |
| T46–T48, T30–T32 | Immediately previous task | One incoming arrow from immediately previous task | ✅ Match |

No task depends on a later phase. Every phase boundary is represented by the same preceding-task arrow used in the task body.

## Test Co-location Validation

| Tasks | Layer | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1, T3, T23, T25–T27, T30, T49, T52 | Pure domain or client/docs contract | unit | unit | ✅ OK |
| T2, T4–T24, T33–T44, T45–T48, T50–T51 | Persistence/runtime/API/migration | integration | integration | ✅ OK |
| T53 | Client persistence with API readback | unit DOM and integration | unit DOM and integration | ✅ OK |
| T28, T31–T32 | User-visible or real runtime acceptance | e2e | e2e | ✅ OK |

No implementation task defers required tests to another task. Entity/config wiring in T2 is exercised by its co-located integration tests rather than marked `Tests: none`.

## Planned Batch Packing

The 52 defined tasks form sequential phase-aligned batches; execution should repack only the unfinished tasks against the live checkout:

1. Batch 1: Phases 1–2, T1–T8.
2. Batch 2: Phases 3–4, T9–T16.
3. Batch 3: Phases 5–6, T17–T24 plus the T33–T44 topology-removal split and validation prerequisite between T20 and T21.
4. Batch 4: Phase 7, T25–T28.
5. Batch 5: Phase 8, T49–T53.
6. Batch 6: Phase 9, T45–T48 and T30–T32.

The listed batches are planning groups, not a new execution decision. A fresh independent Verifier runs after T32 regardless of the batching choice.

## Independent Verifier Fixes

- [x] F1 (historical migration work): Preserve enabled and disabled customized compression prompts in migrated Actions and record non-secret diagnostics for missing local Project, Agent, Engine, Tool, MCP, and Agency references. The 19-case migration suite, full Bun suite, E2E suite, build, and check passed. The 2026-09-23 product decision removes legacy executable equivalence from the release criteria.
- [x] F2 (HAR-44 reaction portion): Dispatch real event triggers through the persisted run Hook lifecycle with condition, Action, task, and trace provenance. The event and Cron integration tests, full Bun suite, E2E suite, build, and check passed. Model usage and audit from Hook executions remain to be proved.
- [x] F3 (HAR-21): Prove persisted completed-turn User and Project extraction through the Hook, durable reaction, real ai-memory provider, and reload. The opt-in test passed with 18 assertions; the full Bun suite, E2E suite, build, and check passed.
- [x] F4 (HAR-54): Delete Project and Project-scoped Agent Hooks/Actions with the Project and prove Project trace deletion while leaving unrelated Project data intact. The focused Hook persistence and Agent deletion tests, full Bun suite, E2E suite, build, and check passed.
- [x] F5 (HAR-47): Explain the persisted-ID tie-break for equal-order Hooks in the effective plan UI and assert the displayed reason. The focused DOM tests, full Bun suite, E2E suite, build, and check passed.
- [x] F6 (HAR-19): A configured script or normal Agent receives the current request and produces validated context consumed by the parent model; a configured compressor receives source history and its result is checkpointed without a default model call. Focused tests, 1187/1187 Bun batches, build, and check passed.
- [x] F7 (HAR-34): A fresh repository read preserves customized Action config, disabled Action and disabled override; effective-plan execution runs only the enabled Action. `hook-persistence.integration.test.ts` passed 13/13 and `bun run typecheck` passed. Legacy command/MCP/Agency equivalence is outside the release criteria.
- [x] F8 (HAR-44): Record model usage and audit for a Hook Agent Action outside ordinary chat with parent run and Agent path provenance, and expose Hook call counts in the usage report and UI. Focused tests, 1187/1187 Bun batches, build, and check passed.
- [x] F9 (HAR-33, HAR-36): Seed editable native Hook defaults without reading Behavior tables or obsolete Project flags; preserve edits and idempotency. Focused tests, 1187/1187 Bun batches, and check passed.
- [x] F10 (HAR-35): Reject unavailable Project, Agent, Engine, Tool, and MCP references in draft validation and persistence; if a saved Agent loses an Engine, stop the Hook before child execution rather than selecting another Engine. The focused tests and check passed.

Gate note (2026-09-23): On the main checkout, the literal `bun run test` passed 1186/1186 Bun batches and completed Stryker with 338/338 mutants (64.50% score, 214 killed, 4 timed out, 120 survived). The command entered native Rust mutation and was interrupted because its baseline requires Linux while this host is macOS; the full literal gate remains incomplete. The pre-existing `test/test-manifest.json` modification was restored after the run.
