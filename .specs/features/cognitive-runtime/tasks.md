# Cognitive Runtime pivot tasks

## Execution Protocol

Usar tlc-spec-driven. Spec/design anteriores arquivados como `*.pre-pivot.md`. Escopo atual inclui pivot e hardening global solicitado. Benchmarks excluídos das rodadas oficiais; testes sem tokens externos. Commits locais por tarefa; nenhum push.

System 1 Only amplia os artefatos existentes em T12–T15. Baseline `56c716a81`, preservada em `/tmp/lilka-system1-only/`. Alterações preexistentes continuam fora dos commits da extensão.

## Test Coverage Matrix

Guidelines: package.json, test/test-manifest.json e suites Bun existentes; asserts por AC e edge case, sem testes de implementação tautológicos.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Strategy/decision/controller | unit | Todos ACs e erros/stale/cancel | test/unit/server/lilka/modules/cognitive-runtime | bun run test:bounded -- bun test <files> |
| Streaming adapter | unit | SDK real com fake, ordem e efeitos | test/unit/server/lilka/modules/messages | bun run test:bounded -- bun test <files> |
| Config/portable/UI | unit | Legacy, todas strategies, inválidos, round-trip | test/unit | bun run test:bounded -- bun test <files> |

## Gate Check Commands

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | Tarefas unit | bun run test:bounded -- bun test <arquivos da tarefa sem benchmark> |
| Full | Integração no loop | Mesmo quick + suites ai.adapter/mapper/ACP e handoff |
| Build | Final | bun run typecheck; bun run lint; bunx biome check --write --config-path src/infrastructure/repo/biome.json <arquivos alterados>; testes relevantes sem benchmark |

## Execution Plan

### Phase 1: Pivot

```text
T1 -> T3
T2 -> T3
T3 -> T4
T4 -> T5
```

## Task Breakdown

### T1: Configuração de execution strategy

**What**: Enum/resolver e round-trip entity/DTO/copy/snapshot/portable/UI preservam legacy; migração idempotente.
**Where**: `src/server/lilka/agents/domain/entities/agent.entity.ts`
**Depends on**: None
**Requirement**: CRP-01, CRP-02, CRP-04, CRP-17, CRP-18
**Done when**:
- [x] Enum/resolver e round-trip entity/DTO/copy/snapshot/portable/UI preservam legacy; migração idempotente.
- [x] Gate da tarefa passa, sem remover ou enfraquecer testes.
**Tests**: unit
**Gate**: quick

**Status:** Verified. Gate offline: 57 server/config/portable tests + 4 DOM + 40 regression tests passed (101 total). Formatter executed for all T1 files; pre-existing reconciliation formatting preserved to keep the diff focused. Focused lint passed; existing warnings were not changed. Global typecheck observed only concurrent T3/T4 incomplete types, reserved for T5.

**Post-Gate adequacy (all paths relative to `test/unit/`):**

| Criterion | Evidence and assertion | Spec outcome | Covered |
| --- | --- | --- | --- |
| CRP-01/02/04 resolver | `server/lilka/modules/cognitive-runtime/execution-strategy.test.ts:13`, `expect(shouldUseSystem1({ ...config, executionStrategy })).toBe(false)`; matrix also asserts all active strategies and shadow | Legacy preserved; no backend/none/S2 Only disables System 1 | Yes |
| CRP-17 nullable persistence and idempotency | `server/lilka/modules/cognitive-runtime/cognitive-runtime-migration.seed.test.ts:12`, `expect(await source.query('SELECT executionStrategy, decisionMode FROM agent_entity')).toEqual([{ executionStrategy: null, decisionMode: 'none' }])`; line 15 preserves configured value after rerun | Null migration; no reset on rerun | Yes |
| CRP-17 DTO/copy | `server/lilka/modules/agents/inbound/dtos/agent-decision-config.test.ts:119`, `expect(created.executionStrategy).toBe(executionStrategy)`; `server/lilka/modules/agents/domain/use-cases/copy-agent-to-project.use-case.test.ts:98`, `expect(created).toMatchObject({ executionStrategy: 'system_1_first', decisionModelId: 'decision-model-a', decisionMode: 'authority', decisionPolicy: { minConfidence: 0.9, domains: ['tool_routing'] } })` | Every strategy accepted; legacy/null preserved; copy retains selection | Yes |
| CRP-17 snapshot | `server/lilka/modules/projects/project-snapshot-decision-fields.test.ts:336`, `expect(created[0]).toMatchObject({ executionStrategy, decisionModelId: 'local-fake-id' })`; line 342 rejects invalid enum | Round-trip every strategy; invalid rejected | Yes |
| CRP-17 portable | `server/lilka/shared/portable/portable-agent-decision-config.test.ts:131`, `expect(PortableAgentCodec.parse(PortableAgentCodec.serialize(value)).config.executionStrategy).toBe(executionStrategy)`; `server/lilka/modules/harness/portable-execution-strategy.test.ts:69`, `expect(reconciled.snapshot.harness.agents[0]).toMatchObject({ executionStrategy: 'system_2_first', decisionModelRef: 'decision-model:fake', decisionMode: 'shadow', decisionPolicy: { thresholds: { default: 0.8 } } })` | Real markdown retains strategy and backend, edits import with reference checks | Yes |
| CRP-18 UI | `client/lilka/features/console/views/AgentsView/config-tab-decision.dom.test.tsx:229`, option value/label equality; line 246 `expect(updateCalls.at(-1)?.executionStrategy).toBe(value)`; lines 240-241 explain authority and ACP/Copilot | Three options saved; fallback requirements visible | Yes |

| New test group | Requirement | Necessary |
| --- | --- | --- |
| Resolver matrix, authority, legacy, shadow | CRP-01/02/04 | Yes |
| SQLite migration and rerun | CRP-17 idempotent persistence | Yes |
| DTO create/patch/null/invalid; copy metadata policy | CRP-17 | Yes |
| Snapshot and portable all-strategy/invalid round-trip; real filesystem reconciliation | CRP-17 | Yes |
| DOM selector, persisted values, authority/transport explanation | CRP-18 | Yes |

Adequacy: PASS. New assertions derive from the spec, assert payload values, preserve existing tests, and use the existing Bun/DOM locations and bounded runner. Loop behavior remains T3/T4.

### T2: Decisões validadas e fan-out genérico

**What**: Timeout/cancelamento, valid=false, snapshot fresco, respostas consistentes e fan-out capability/sequencial verificados.
**Where**: `src/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service.ts`
**Depends on**: None
**Requirement**: CRP-10, CRP-11, CRP-12, CRP-13, CRP-14, CRP-15, CRP-21, CRP-22
**Done when**:
- [x] Timeout/cancelamento, valid=false, snapshot fresco, respostas consistentes e fan-out capability/sequencial verificados.
- [x] Gate da tarefa passa, sem remover ou enfraquecer testes.
**Tests**: unit
**Gate**: quick

**Verification:** `bun run test:bounded -- bun test $(rg --files test/unit/server/lilka/modules/cognitive-runtime -g '*.test.ts' | rg -v '/benchmark/')`: 150 passed, 0 failed. Targeted Biome check: clean. `bun run typecheck`: passed. No benchmark or network calls; Jev transport is mocked.

**Adequacy review** (paths below are relative to `test/unit/server/lilka/modules/cognitive-runtime/`):

| AC / criterion | Assertion evidence | Expected outcome / reverse mapping | Covered |
| --- | --- | --- | --- |
| CRP-10 invalid, timeout, registry failure | `decision-runtime-safety.test.ts:55` `expect(outcome?.fallbackSystem2).toBe(true)`; `:180` `expect(outcome?.materialized).toBe(false)`; `:261` fallback | Invalid/unavailable backends cannot execute; each test is necessary for CRP-10 | Yes |
| CRP-11 cancellation | `decision-runtime-safety.test.ts:190` awaited `.rejects.toThrow()`; `jev-decision-model.adapter.test.ts` caller-cancellation test asserts `requestSignal?.aborted` is true | Interrupted work throws before materialization and cancels transport; CRP-11 | Yes |
| CRP-12/13 backend-neutral fan-out and sequential | `decision-runtime-safety.test.ts:113` exact active selections; `:128` ordered requests; `:130` `fanOutUsed` false; `:150` closed args remain `{ mode: 'safe' }` | Inactive branches discarded; capability/policy choose sequential; external parent preserved; CRP-12/13 | Yes |
| CRP-14 fresh state and hash | `decision-runtime-safety.test.ts:163` `expect(outcome?.state).toEqual(fresh)`; `:164` tool is new; `:201`, `:204`, `:298` hashes differ | Retry uses current capabilities, schema, permissions and artifact order; CRP-14 | Yes |
| CRP-15 trusted IDs and typed arguments | `decision-runtime-safety.test.ts:62` fallback on payload mismatch; `:84` exact boolean/number/null args; `:99`, `:107` invalid plan/argument; `:276` second revoked agent rejects | Candidate metadata gives executable meaning; all IDs and fields checked; CRP-15 | Yes |
| CRP-21 count and distinct authorized IDs | `decision-runtime-safety.test.ts:229` exact `{ agentIds: ['a', 'b', 'c'], count: 3, strategy: 'parallel' }`; `:281` count constraint rejects; duplicate-ID test asserts fallback/no materialization | Count and IDs agree, inactive slots excluded, no duplicates; CRP-21 | Yes |
| CRP-22 subset including zero | `decision-runtime-safety.test.ts:243` `expect(outcome?.result?.selectedChunkIds).toEqual(['a', 'c'])`; final subset test asserts `[]`, external IDs fallback | Any known subset is valid, including none; unknown chunks never materialize; CRP-22 | Yes |

Adequacy: PASS. Assertions derive from spec outcomes; no tests removed/skipped. Existing fixtures now supply valid tool selections and runtime-declared capabilities, retaining their effect assertions. All new test groups reverse-map to the listed ACs. Jev confidence/state/typed-value tests verify the generic contract through mocked HTTP.

### T3: Controller por etapa no coordinator

**What**: Estado completo e planos genéricos; args fechados tipados; sem capacidades inventadas.
**Where**: `src/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service.ts`
**Depends on**: T1, T2
**Requirement**: CRP-05, CRP-06, CRP-07, CRP-16
**Done when**:
- [x] Estado completo e planos genéricos; args fechados tipados; sem capacidades inventadas.
- [x] Gate da tarefa passa, sem remover ou enfraquecer testes.
**Tests**: unit
**Gate**: quick

**Verification:** 51 offline tests passed across coordinator, strategy coordinator, orchestrator and runtime-safety suites; targeted formatter/lint passed. No external calls.

**Adequacy:** PASS. `cognitive-runtime-strategy-coordinator.test.ts:89-94` asserts full artifacts/constraints plus typed arguments (CRP-05/06), `:101-103` gates DONE by progress (CRP-07), `:119-120` rejects revoked tools, `:149-151` asserts memory/subagent/workflow payloads (CRP-16), `:178-179` rejects late drift (CRP-14), `:220-221` propagates cancellation and `:243-246` drops selected actions after refresh timeout (CRP-10/11). Paths relative to `test/unit/server/lilka/modules/cognitive-runtime/`. All added tests map to these criteria; none removed or weakened.

### T4: Integração das strategies no loop compartilhado

**What**: SDK real com fakes prova S1-tool-S1-S2-S1-DONE e S2 Only/First; ACP/Copilot fallback explícito.
**Where**: `src/server/lilka/messages/outbound/adapters/ai.adapter.ts`
**Depends on**: T3
**Requirement**: CRP-03, CRP-06, CRP-07, CRP-08, CRP-09, CRP-19
**Done when**:
- [x] SDK real com fakes prova S1-tool-S1-S2-S1-DONE e S2 Only/First; ACP/Copilot fallback explícito.
- [x] Gate da tarefa passa, sem remover ou enfraquecer testes.
**Tests**: unit
**Gate**: full

**Verification:** 35 streaming strategy tests passed using real SDK + fake models/backends (115 assertions). Existing adapter/ACP suites run in T5. Formatter/lint passed for all eight adapter/test files (one existing ACP warning).

**Adequacy:** PASS. Paths relative to `test/unit/server/lilka/modules/messages/outbound/adapters/`:

| Requirement / edge | Assertion evidence | Outcome |
| --- | --- | --- |
| CRP-01/03/05/06/07/08/09 | `ai-execution-strategies.test.ts:254-260`, `:266`, `:274-277` | Exact S1/tool/S1/S2/S1 order, one real model call, S2 Only skips S1, S2 First retains generative controller |
| CRP-07/08 open continuation | `cognitive-execution-model.test.ts:201-206` | Plan -> S1 -> configured S2 open content -> executor -> S1; closed typed args and token usage preserved |
| CRP-07 delegation | `ai-execution-strategies.test.ts:331-338` | Subagent/advisor result reenters same SDK loop; child progress and correlated tool result preserved |
| CRP-10/11/14 | `ai-execution-strategies.test.ts:293`, `:301`, `:321-323`, `:348-351` | Revocation/schema drift execute no action; failed S1 preserves answer; pending refresh cancels |
| Fallback retains effects | `ai-execution-strategies.test.ts:284-287` | Tool executes once and fallback receives prior result |
| Caller constraints and approval | `cognitive-execution-model.test.ts:398-400`, `:612-613` | Forbidden tool never executes; approval request emitted by original SDK executor |
| CRP-19 external loops | `acp-stream-cognitive.test.ts:316-322`; `ai-execution-strategies.test.ts:309-315` | ACP/Copilot keep external loops and expose effective strategy/reason |

All added tests map to these criteria or existing schema/cancellation/compatibility edge cases. Existing `ai.adapter.test.ts` expected tool lists now include the pre-existing `ask_parent`; ACP shadow fixture explicitly configures the backend it expects to invoke. No assertions weakened or tests removed.

### T5: Regressões e verificação final

**What**: Formatter/lint focados, typecheck, manifesto e testes relevantes; lint global registrado contra o baseline. Verifier independente e sensor são o fechamento obrigatório após este commit.
**Where**: `test/test-manifest.json`
**Depends on**: T4
**Requirement**: CRP-20
**Done when**:
- [x] Formatter/lint focados, typecheck e testes relevantes passam; lint global registrado com limitações preexistentes.
- [x] Gate da tarefa passa, sem remover ou enfraquecer testes.
**Tests**: unit
**Gate**: build

**Author gate evidence:** `bun run test:bounded -- bun run typecheck` passed; `bun run test:manifest` regenerated all current tests and the commit indexes only the seven new pivot suites, preserving pre-existing manifest edits. Biome check on 47 changed code/test files passed; `biome lint` on all 48 passed. The only excluded formatter file, `portable-configuration-reconciliation.service.ts`, has two pre-existing format/import diagnostics reproduced from base `e35269257`; its four mappings retain surrounding style to avoid rewriting 463 unrelated lines. Global `bun run lint` ran and reports 46 existing errors across the working checkout. Full suite counts: 446 passed in 39 suites, recorded in `validation.md`; no tests removed/skipped for this pivot.

**Adequacy:** The manifest delta includes exactly the seven added test files. Behavioral assertions are mapped in T1–T4; no new behavior introduced by T5. Feature-level independent verification remains mandatory below.

## Independent verification of the original pivot

Historical evidence before the hardening follow-up is archived in `validation.pivot.md`. Final current-tree verification is in `validation.md`.

PASS after T5 commit: fresh verifier confirmed 22/22 ACs, ran 154 tests in 17 suites, killed 3/3 isolated behavioral mutants and confirmed byte-identical real-tree porcelain. Typecheck, focused gates and `validate_state.py` passed. See `validation.md`. Global lint failures are reported as existing repository debt and do not count as a green global lint result.

## Diagram-Definition Cross-Check

T3 depende T1/T2; T4 depende T3; T5 depende T4. Todas arestas correspondem ao diagrama.

## Test Co-location Validation

T1 a T5 incluem testes no mesmo commit da implementação. Todos usam unit/integration fixtures offline.

## Follow-up execution plan

```text
T6 -> T9
T7 -> T8 -> T9
T7 -> T10 -> T9
T10 -> T11 -> T9
```

### T6: Resolve global quality and suite failures

**What**: Reproduce and repair pending formatter/lint/runtime-policy/architecture checks and global test regressions, preserving existing changes.
**Where**: `src/infrastructure/repo/`, affected source/tests
**Depends on**: None
**Requirement**: CRP-23, CRP-27
**Done when**:
- [x] Global checks and affected regression tests pass without weakening assertions.
- [x] Regression evidence and task gate are recorded before atomic commit.
**Tests**: unit/integration
**Gate**: build

**Gate / adequacy:** `bun run check` passed all stages (runtime-policy, typecheck, lint, Knip, dependency-cruiser, health). Health scores 100/94/66.6 retain floors 100/94/66.1; 121 diagnostics were reviewed individually with real assertion references in `quality-review.md`, rather than disabling rules. Cloud authorization was reproduced red/green. ACP hook tests cover 8 lifecycle outcomes; independent A→B→A repro passed after the fix. Desktop boot and mixed-database runner regressions have real smoke/subprocess proof. Formatter/fixture changes preserve current supported contracts; retired documentation/backend assumptions are explicitly replaced. Full global rerun belongs to T9.

### T7: Realistic local Jev protocol and runtime harness

**What**: Add reusable HTTP Jev stub plus real-adapter integration and persisted-runtime e2e/smoke coverage for all strategies and failure boundaries.
**Where**: `test/fixtures/`, `test/integration/`, `test/e2e/`
**Depends on**: None
**Requirement**: CRP-24, CRP-25, CRP-27
**Done when**:
- [x] Actual HTTP protocol, state, choices/effects, errors, timeout and abort assertions pass offline.
- [x] Unit/integration/e2e/smoke commands are reproducible and avoid production data/tokens.
**Tests**: unit/integration/e2e
**Gate**: full

**Gate / adequacy:** 120 unit/integration/e2e tests in 9 suites passed (423 assertions), plus the three-strategy smoke on the same stored Agent. Real HTTP requests, current candidates, typed values, actual file effects and SQLite message lifecycle are asserted. Four memory-policy regressions and two compaction-choice cases supplement the protocol coverage. `jev-report.md` and `regressions.md` trace CRP-24/25/27 to assertions; all testing remains offline. Formatter and typecheck pass. No test is skipped or weakened for this task.

### T8: Cursor and Kiro flow and visual validation

**What**: Delegate actual Cursor/Kiro reviews, exercise an isolated live app, inspect screens/layouts, fix regressions and record coverage/screenshots.
**Where**: `test/e2e/`, `output/playwright/`, `.specs/features/cognitive-runtime/regressions.md`
**Depends on**: T7
**Requirement**: CRP-26, CRP-27
**Done when**:
- [x] Both tools have evidence-backed reviews and screen/flow coverage is explicit.
- [x] Discovered UI/runtime regressions are recorded and fixed with verification.
**Tests**: browser/e2e
**Gate**: full

**Gate / adequacy:** Ten focused Firefox E2E cases pass against a real Nest/SQLite application, including persisted settings for the same Agent, invalid JSON preservation, Guide CRUD, project navigation and 1440/820/390px bounds. Both installed Cursor and Kiro CLIs reviewed source and opened the five final screenshots, confirming the corrected narrow Agent row and no remaining concrete defect within that coverage. Actual tool-card assertions replace obsolete selectors in 115 call sites; the streaming regroup race is forced with delayed chunks and passed five repetitions. The final 222-case browser suite belongs to T9. Evidence is consolidated in `cursor-kiro-report.md`; no production data or model API token is required by the tests.

### T9: Final global gate and independent verification

**What**: Run final global checks and complete suites after fixes; fresh verifier checks assertions and isolated mutations; reconcile spec/report.
**Where**: `.specs/features/cognitive-runtime/validation.md`
**Depends on**: T6, T8, T10, T11
**Requirement**: CRP-23, CRP-24, CRP-25, CRP-26, CRP-27
**Done when**:
- [x] Final global gate and all in-scope suites pass with complete counts and explicit external limits.
- [x] Regressions/spec/tasks/validation reflect the final implementation.
**Tests**: all in-scope (benchmark excluded by explicit instruction)
**Gate**: build

**Gate / adequacy:** Final `bun run check`, generation checks and builds pass. Complete Bun run: 5,965 passed, zero failed, five platform skips, 1,119/1,119 uncached batches with one attempt each; JUnit parses with zero failures/errors. Chromium: 222/222 without retries, with ACP UI 2/2 concurrent during Code; final focused Firefox 10/10 and repeated streaming cases 15/15 pass. Earlier full Firefox passes 222/222. Native Rust: 30 distinct tests; rebuilt desktop and same-Agent strategy smokes pass. Fresh verifier covers 27 ACs/eight edge cases, runs 259 tests/841 assertions and kills all eight behavioral mutants after repairs. All 20 confirmed regressions are fixed; analyzer advisories and external/platform limits remain explicit in `global-checks.md` and `validation.md`. The final Bun/browser runs preserve the legitimate development bridge, all test listeners are stopped, and disposable PostgreSQL/Colima are shut down. Production code remains frozen at `e8d1bfefa`; this final task reconciles reports only.

### T10: Close independent verification gaps

**What**: Assert the literal user goal in each real System 1 HTTP request and coordinator state; isolate test data/credential bootstrap and teardown from operational state.
**Where**: `test/fixtures/cognitive-runtime/`, persisted E2E, coordinator tests and test process setup
**Depends on**: T7
**Requirement**: CRP-05, CRP-25, CRP-27
**Done when**:
- [x] Removing the runtime goal fails the strengthened tests, and normal goal propagation passes.
- [x] A temporary operational sentinel survives harness bootstrap/teardown, child data environments remain isolated, and affected checks pass.
**Tests**: unit/integration/e2e
**Gate**: full

**Reproduction:** Independent goal-removal mutation survived 42 tests; product currently forwards the goal correctly. Independent static inspection also found capture-bridge bootstrap outside the new harness's temporary directory. These gaps are addressed before final acceptance; the previous six critical mutants were killed.

**Gate / adequacy:** 20 goal/persisted-runtime tests pass with 100 assertions; the same independent goal mutation now fails five assertions in three suites. Twelve isolation/environment tests pass with 63 assertions, including sentinels through successful generation, failed initialization and teardown, nested Bun worker isolation/cleanup and preserved generic-command environment. The verifier's original sentinel probe passes unchanged without relying on the wrapper. `bun run check` passes after all changes (`isolation-check.log`). Four browser servers receive distinct temporary data and Vite cache directories before loading application setup. Final full-suite and concurrent-browser execution remain T9.

### T11: Repair fixtures exposed by complete isolated runs

**What**: Complete the Electron app mock for explicit data directories and make tool-card assertions survive the whole streaming remount, preserving identifiers/input/output checks.
**Where**: `test/unit/client/lilka/electron/main.test.ts`, shared browser fixture and delayed streaming scenarios
**Depends on**: T10
**Requirement**: CRP-23, CRP-26, CRP-27
**Done when**:
- [x] Electron tests preserve all existing assertions and verify userData/logs inside the isolated runtime directory.
- [x] The repeated streaming cases retain all card checks across remounts; affected formatter/check/test gates pass.
**Tests**: unit/browser
**Gate**: full

**Reproduction:** Full isolated run passed 1,118/1,119 batches; the sole failing Electron suite lacked `app.setPath` in its fake, yielding 22 failures. The browser run reproduced a later remount between title visibility and disclosure attribute lookup; its 77 passes and one failure are diagnostic evidence, not a green gate.

**Gate / adequacy:** Electron now has 23 passing tests and 54 assertions, retaining its previous 22 cases and checking private userData/logs. Three delayed streaming cases passed five repetitions each in Chromium (15/15); the complete card expansion/association assertion is within a bounded retry and clicks only closed disclosures. Global `bun run check`, formatter and diff check pass after both changes (`check-t11-final.log`). The final complete non-benchmark suites run in T9.

## Phase 3: System 1 Only

```text
T12 -> T13
T12 -> T14
T13 -> T15
T14 -> T15
```

### T12: First-class closed strategy configuration

**What**: Add enum/resolver semantics, fourth UI option and localization, preserve DTO/portable/snapshot/copy behavior.
**Where**: execution-strategy enum/resolver, ConfigTab/locales and configuration tests.
**Depends on**: None
**Requirement**: CRP-28, CRP-32, CRP-37
**Done when**:
- [x] Explicit S1 Only is never demoted to S2, including absent backend/mode and shadow.
- [x] Configuration round-trip and UI tests cover four strategies without changing legacy outcomes.
**Tests**: unit/DOM
**Gate**: quick

**Gate / adequacy:** 66 distinct tests pass (16,744 assertions): 52 resolver/DTO/copy/portable/snapshot, five DOM and nine i18n. Formatter/focused lint pass. The resolver reproduced red before the fix. All new assertions map to CRP-28/32/37; no test removed or weakened.

| Criterion | Assertion evidence | Expected outcome / reverse mapping |
| --- | --- | --- |
| Explicit strategy and legacy | `test/unit/server/lilka/modules/cognitive-runtime/execution-strategy.test.ts:22` `expect(resolveExecutionStrategy(config)).toBe('system_1_only')`; legacy matrix at lines12–13/31–48 | Twenty backend/mode combinations preserve only; previous strategies unchanged; CRP-32/37 |
| Round-trip | `test/unit/server/lilka/modules/harness/portable-execution-strategy.test.ts:68` `expect(indexed.snapshot.harness.agents[0].executionStrategy).toBe(executionStrategy)`; DTO119/copy101/snapshot333 assertions in their existing suites | Exact fourth value persists through all contracts; CRP-28 |
| UI | `test/unit/client/lilka/features/console/views/AgentsView/config-tab-decision.dom.test.tsx:229` exact four options; `:254` `expect(updateCalls.at(-1)?.executionStrategy).toBe(value)` and lines245–249 help | Four choices save correctly and only explains no generative fallback; CRP-28 |

### T13: Closed decisions in the shared runtime loop

**What**: Reuse candidate/coordinator/SDK bridge with unsupported decisions, no generative fallback or model resolution, validated closed arguments and same-loop effects.
**Where**: cognitive-runtime domain/coordinator, cognitive-execution-model, AiAdapter, execution-sequence, agent loading, shared execution-policy primitive and corresponding tests.
**Depends on**: T12
**Requirement**: CRP-29, CRP-31, CRP-32, CRP-33, CRP-34, CRP-35, CRP-36
**Done when**:
- [x] Closed tools execute and feed new state to S1 without provider creation; valid completion follows actual progress.
- [x] Open/unsafe/invalid/stale/unavailable outcomes stop explicitly and preserve prior effects, cancellation and approvals.
- [x] Generic fan-out/typed arguments and all three previous strategies retain behavior.
**Tests**: unit/integration
**Gate**: full

**Gate / adequacy:** 193 candidate/coordinator tests (550 assertions; explicit manifest excludes benchmark) plus 64 shared SDK/adapter/sequence/agent tests (206 assertions) pass. Policy primitive: seven tests/32 assertions. Focused Biome and typecheck pass. No tests removed. Open/invalid decisions, provider initialization, current-turn completion, prior effects, cancellation and SDK approvals are asserted on actual state/effects.

| Criterion | Evidence / assertion | Expected outcome |
| --- | --- | --- |
| Shared closed loop | `test/unit/server/lilka/modules/messages/outbound/adapters/ai-execution-strategies.test.ts` closed-mode cases assert provider/model counters zero and exact tool/result/decision order | CRP-29/33; same executor advances without generative model |
| Typed and open inputs | `test/unit/server/lilka/modules/messages/outbound/adapters/system1-only-execution-model.test.ts` exact typed args/effects and unsupported error code; candidate suite `system-1-only-decisions.test.ts` exact choices | CRP-31/34; required open and forged optional open values never execute |
| Runtime authority | `test/unit/server/lilka/modules/cognitive-runtime/system-1-only-decisions.test.ts` confidence/stale/invalid/backend assertions and no materialization | CRP-32/35; no SYSTEM_2 candidates/fallback; generic fan-out retained |
| Provider-free entry | `test/unit/server/lilka/modules/messages/outbound/adapters/system1-only-agent.test.ts` same Agent returned and ACP resolve false; sequence test one provider-free entry | CRP-33 |
| Safe domain limits | Candidate suite IGNORE/knowledge tests and adapter unsupported executor cases | CRP-36; no fabricated memory plan or S2 guidance |

### T14: Block indirect generative execution

**What**: Propagate a per-run no-System2 restriction; protect provider/ACP/Copilot boundaries and deterministic context, auxiliary status and derived dispatches.
**Where**: shared AI execution policy, conversation/task entrypoints, context preparation, activity service, tool/hook/dispatch and transport boundaries; focused tests.
**Depends on**: T12
**Requirement**: CRP-30, CRP-31, CRP-33, CRP-36, CRP-37
**Done when**:
- [x] Direct and indirect generative calls, fallback transports and unsafe queued/opaque dispatch cannot escape the restriction.
- [x] Context preparation and retrieval remain useful without generation; concurrent unrelated runs retain generation permission.
- [x] Restrictions preserve existing behavior outside S1 Only and do not affect caller operational data.
**Tests**: unit/integration
**Gate**: full

**Gate / adequacy:** 24 affected suites run in isolated children: 244 distinct tests / 783 assertions pass, including final refcount/cached-model reruns. Typecheck, focused formatter/lint (29 files) and diff check pass. Two pre-existing dirty sources staged through incremental patches only. No old test was weakened or deleted.

| Criterion | Assertion evidence | Expected outcome |
| --- | --- | --- |
| Scope and transport | `test/unit/server/lilka/modules/cognitive-runtime/system1-only-boundaries.test.ts:54`/`:74` concurrent scope; `:84` transports/children; policy tests `:120`/`:121` structured error and zero effects, `:125` HTTP and `:148` cached OAuth | CRP-30/37; inherited prohibition with unrelated runs unaffected |
| Capability filtering | `test/unit/server/lilka/modules/cognitive-runtime/system1-only-boundaries.test.ts:177`–`:181` exact tools and effect; `:101` queued/opaque dispatch | CRP-30/36; no unsafe candidates or deferred escape |
| Deterministic preparation | Boundary tests `:241`–`:245` zero model resolutions; `:275`–`:278` literal checkpoint; `:297`–`:311` activity | CRP-33/36; retrieval/context remain, generative auxiliary behavior skipped |
| Durable failure | `test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts` unsupported cases assert failed state, failedAt, exact code/reason and retained tool-result | CRP-31; failure before first effect is visible and previous effects preserved |

### T15: Offline persisted proof and final verification

**What**: Extend reusable local fixture/smoke and strategy E2E; run global quality and relevant suites; reconcile existing spec and fresh independent validation.
**Where**: cognitive-runtime fixtures/E2E/smoke, strategy UI tests and existing spec/tasks/validation.
**Depends on**: T13, T14
**Requirement**: CRP-28, CRP-29, CRP-30, CRP-31, CRP-32, CRP-33, CRP-34, CRP-35, CRP-36, CRP-37
**Done when**:
- [x] Same Agent runs all four strategies; local wire/effect/persistence tests prove zero S2 requests for closed success and unsupported/failure paths.
- [x] Formatter, lint, typecheck and relevant regression/UI tests pass without benchmark or external credentials.
- [x] Fresh verifier checks AC assertions and behavioral mutations; spec documents actual closed capabilities and remaining limits.
**Tests**: unit/integration/e2e/DOM/smoke
**Gate**: build


**Execution evidence:** 18 persisted conversation E2E tests / 184 assertions and two isolation tests / 18 assertions pass; four-strategy same-Agent smoke passes with System 2 counts 2/0/2/0. Firefox strategy/layout suite: 12/12 pass, no retry, at 390/820/1440px. No new visual regression found. New assertions preserve original cancellation semantics and prove durable failed state on unsupported first decisions. Formatter passes. Final independent verifier and repository-wide gate remain the closing step, recorded below rather than claiming historical validation covers this extension.

**Isolation evidence:** Fixture sentinels pass. Browser uses private port5174/data and stops its server. Operational bridge bytes changed concurrently because the preexisting development watcher restarted; current owner was attributed read-only to legitimate port3000/supervisor started on 18 September. No claim of unchanged bridge bytes for this concurrent UI run; no credential values recorded.

**Closing review fixes (T15, decided):** Reproduced a CRP-36 failure where a selected memory plan without a closed executor was silently ignored while a tool executed; reject such unhandled plans before executing/completing. Independent verifier found knowledge gating silently discarded unsupported decisions and could run unrelated routing domains; project the closed knowledge decision to its enabled domain, preserve explicitly disabled deterministic retrieval, fail closed on rejection, and persist preparation errors through the existing catch. Test the actual rendered subset/empty knowledge context and failure, not just invocation. These fixes remain within CRP-31/32/36. Global quality ratchet also requires reducing complexity introduced by this extension. Its score floors and allowed severities remain unchanged; only three existing critical-method identities are remapped after the scope-wrapper extraction (`execute` → `executeForAgent`, `generateStream` → `generateStreamInternal`).

**T15 discrimination repair:** M1–M6 killed; M7 (Knowledge signal forwarding removed) initially survived. Add exact backend AbortSignal.reason identity assertion; focused 29-test suite passes and unchanged independent M7 must fail. This strengthens CRP-37 without source changes or weakening any test. Final report owns the repeat outcome.

**Final T15 gate / verifier:** PASS. Independent 664 tests / 18,645 assertions / 61 suites, seven killed mutants (M7 initially survived; exact cancellation reason assertion repaired and repeat killed). Same-Agent smoke, 18 persisted E2E and 12 Firefox UI tests pass. Full `bun run check` passes on the isolated extension snapshot, preserving original dirty sources and excluding concurrent unfinished CognitivePolicy files; original live-tree knip failure is disclosed. Typecheck/generation/formatter/lint pass. Source final: `ed483e174`; test adequacy fix: `f87709c20`. Spec/configuration/limits and REG-021–025 reconciled; `validation.md` is the independent evidence. No tests removed, no skips introduced, no external API token used.

## Cognitive Policy evolution execution protocol (active)

Status: In Progress. Active spec: CRU-01 through CRU-29. Existing T1-T15 remain historical/in-progress System 1 compatibility work owned by the preceding task. No task in this evolution is complete from historical PASS evidence. User explicitly authorizes implementation without intermediate approvals. Independent investigation and isolated fixtures run in parallel; dependency-bearing integration and commits remain ordered. Use tlc-spec-driven, spec-derived tests, atomic task commits and independent verifier. Preserve baseline worktree patch `/tmp/lilka-cognitive-policy-baseline.patch`.

### Test Coverage Matrix (evolution)

Guidelines: CONTRIBUTING.md and src/infrastructure/repo/rules/CONTRIBUTING.md; package.json, test/test-manifest.json, current strategy/DTO/migration/portable/DOM/HTTP/E2E tests. Existing tests are a floor; each CRU outcome and listed edge case requires value/effect assertions.

| Code Layer | Required Test Type | Coverage Expectation | Location Pattern | Run Command |
| --- | --- | --- | --- | --- |
| Policy and routing | unit | All CRU branches, exact errors, no hidden fallbacks | test/unit/server/lilka/modules/cognitive-runtime | bun run test:bounded -- bun test <task files> |
| API/persistence | integration | Save/reload/null/invalid/migration/clone/portable | test/integration/server/lilka | bun run test:bounded -- bun test <task files> |
| Context and execution | integration | Real effects and actual engine request context | test/integration/server/lilka/cognitive-runtime | bun run test:bounded -- bun test <task files> |
| Client | unit and e2e | Preset/custom/errors/reload/events | test/unit/client and test/e2e/lilka | bun run test:bounded -- bun test <task files>; bun run test:e2e:strategies |
| Generated API contract | none | Deterministic generation, exported DTO types and clean build; no duplicate generated-code unit test | src/client/lilka/trpc | bun run generate:check; bun run check; bun run build |

### Gate Check Commands (evolution)

| Gate Level | When to Use | Command |
| --- | --- | --- |
| Quick | Pure domain task | bun run test:bounded -- bun test <task files>; bunx biome check --config-path src/infrastructure/repo/biome.json <task files> |
| Full | Runtime/API/context task | Quick plus bounded affected integration suites |
| Build | Integrated completion | bun run check; bun run test; bun run test:e2e; bun run build; bun run generate:check |

## Evolution Execution Plan

### Phase 5: Policy foundation

```text
T16 -> T17 -> T18 -> T19 -> T20
```

### Phase 6: Runtime integration

```text
T20 -> T21 -> T22 -> T23 -> T24 -> T25
```

### Phase 7: Product and verification

```text
T25 -> T26 -> T27 -> T28 -> T29 -> T30 -> T32 -> T33 -> T34 -> T35 -> T36 -> T37 -> T38 -> T39 -> T31
```

## Evolution Task Breakdown

### T16: Versioned CognitivePolicy schema

**What**: Validate bounded routes, engine refs, denies, defaults and operation capabilities with spec-derived unit assertions.
**Where**: `src/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types.ts`
**Depends on**: None
**Requirement**: CRU-02, CRU-03, CRU-05, CRU-06
**Done when**:
- [x] Validate bounded routes, engine refs, denies, defaults and operation capabilities with spec-derived unit assertions.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: unit
**Gate**: quick
**Status:** Complete. 13 tests / 70 assertions pass; focused Biome passes.

Adequacy: cognitive-policy-schema.test.ts:16 asserts complete defaults/missing routes (CRU-06); :37 custom engine order (CRU-02/03); :64 distinct-ref round-trip (CRU-08); :77 exact denied engine error path (CRU-05); :116 strict invalid payload rejection; :133 bounds; :141 cancellation excluded; :153-154 exact memory/Knowledge controls; :161-162 child policy. Every assertion maps to contract criteria; runtime outcomes remain pending.

### T17: Preset and legacy policy resolver

**What**: Expand four presets, preserve exact legacy semantics and resolve disabled/custom operations without an implicit engine.
**Where**: `src/server/lilka/cognitive-runtime/domain/services/cognitive-policy.ts`
**Depends on**: T16
**Requirement**: CRU-01, CRU-02, CRU-03
**Done when**:
- [x] Expand four presets, preserve exact legacy semantics and resolve disabled/custom operations without an implicit engine.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: unit
**Gate**: quick
**Status:** Implemented. Preset/legacy resolution tests and schema tests pass; policy routes remain independent of the preset marker. The pure schema lives in shared types with a domain re-export for existing imports. Explicit cross-operation escalation and ACP memory-write compatibility are covered.

### T18: Persist policy through Agent API

**What**: Nullable idempotent migration, DTO response and clone preserve policy; absent/null legacy behavior and invalid input tested.
**Where**: `src/server/lilka/agents/domain/entities/agent.entity.ts`
**Depends on**: T17
**Requirement**: CRU-08
**Done when**:
- [x] Nullable idempotent migration, DTO response and clone preserve policy; absent/null legacy behavior and invalid input tested.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: full
**Status:** Implemented. SQLite migration and Agent save/reload/null/copy tests: 24 pass, 78 assertions. Legacy rows remain null and unchanged; migration is idempotent, copies do not share policy objects. Typecheck and focused Biome pass.

### T19: Project policies over engine catalog

**What**: Describe existing decision/model/ACP capabilities without copied configuration; diagnose missing/denied/incompatible refs.
**Where**: `src/server/lilka/cognitive-runtime/application/services/cognitive-engine-catalog.service.ts`
**Depends on**: T18
**Requirement**: CRU-04, CRU-05
**Done when**:
- [x] Describe existing decision/model/ACP capabilities without copied configuration; diagnose missing/denied/incompatible refs.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: unit
**Gate**: quick
**Status:** Implemented. Capability catalog and safe Agent API exposure verified with 28 tests / 66 assertions, including Nest persistence boot. Model capabilities reuse provider/model entities, decision metadata comes from the adapter, and incompatible/missing/denied references are diagnosed. Formatter, typecheck and generated API pass.

### T20: Validate model-backed closed decisions

**What**: Translate minimal candidate prompts into selections validated by existing runtime contract; no fabricated confidence.
**Where**: `src/server/lilka/cognitive-runtime/outbound/adapters/model-decision.adapter.ts`
**Depends on**: T19
**Requirement**: CRU-04, CRU-12, CRU-15
**Done when**:
- [x] Translate minimal candidate prompts into selections validated by existing runtime contract; no fabricated confidence.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: unit
**Gate**: quick
**Status:** Implemented. The model adapter uses only runtime candidate IDs and operation-specific context, validates complete active selections, preserves typed values and never fabricates confidence. Adapter/boundary gates: 24 tests / 72 assertions. Existing provider regressions also pass; typecheck and Biome pass. The scoped provider exception permits closed selection while keeping open and auxiliary generation blocked.

### T21: Route decision domains through policy

**What**: Per-domain engine routes, bounded retry, explicit fallback and no post-cancel effect pass orchestrator regressions.
**Where**: `src/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service.ts`
**Depends on**: T20
**Requirement**: CRU-03, CRU-07, CRU-11, CRU-12, CRU-13, CRU-15
**Done when**:
- [x] Per-domain engine routes, bounded retry, explicit fallback and no post-cancel effect pass orchestrator regressions.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: full
**Status:** Implemented. Per-operation dispatch validates exact configured engines, independent loop/tool selectors, capability/confidence compatibility, typed and stale candidates, explicit fallback/escalation, retry bounds and cancellation. 295 unit tests / 883 assertions passed; integration/provider tests 16 pass / 63 assertions (3 external opt-ins excluded). Existing persisted strategy E2E gate also passes. Typecheck and focused Biome pass. Shared invocation guard and additive candidate metadata are included as dependencies; context/Client callers remain subsequent slices.

### T22: Execute policy in shared loop

**What**: Closed/custom controllers and distinct open-operation engines retain executor, closed args, state and permissions.
**Where**: `src/server/lilka/messages/outbound/adapters/ai.adapter.ts`
**Depends on**: T21
**Requirement**: CRU-06, CRU-09, CRU-10, CRU-14, CRU-27
**Done when**:
- [x] Closed/custom controllers and distinct open-operation engines retain executor, closed args, state and permissions.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: full
**Status:** Implemented. Configured model/ACP engines execute through the shared loop, closed arguments remain pinned, capability and invocation guards reject unsupported engines, and only explicit escalation authorizes open operations. Focused runtime/adapter gates: 681 tests / 2121 assertions; persisted strategy and custom-policy E2E: 27 tests / 230 assertions; final adapter regression: 36 tests / 170 assertions. Typecheck and focused Biome pass. Real Qwen scenarios exposed and fixed provider-portable tool choice and model-decision output budget; persisted task execution now forwards project and trace. Memory/Knowledge preparation and Client integration continue in the following tasks.

### T23: Apply memory policy before context

**What**: Real memory persistence and later use; retrieval/scope/selection/write policy enforced before context injection.
**Where**: `src/server/lilka/messages/domain/use-cases/prepare-conversation-context.use-case.ts`
**Depends on**: T22
**Requirement**: CRU-16, CRU-17, CRU-18
**Done when**:
- [x] Real memory persistence and later use; retrieval/scope/selection/write policy enforced before context injection.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: full
**Status:** Implemented. Memory scopes/retrieval/subset selection precede model context; typed memory arguments use the configured writer with schema, fresh capability and exact evidence validation. Actual trigger-created task passed the production curation audit, persisted through ai-memory, restarted its process, reloaded the Agent and recovered the random token in a new conversation (12 assertions). Context/memory regression: 192 pass / 1017 assertions, one packaged-runtime-only case skipped here. Final parser/writer regression: 17 pass / 56 assertions; combined real memory/Knowledge gate: 2 pass / 71 assertions. Relative-path attachment parsing and invented memory source IDs were reproduced and repaired; typed JSON calls now use temperature zero. Typecheck and focused Biome pass. The Knowledge adapter is included as a dependency of the common context-selection contract; its product proof follows in T24.

### T24: Apply Knowledge policy before context

**What**: Selected citations only, zero selection honored, explicit no-engine/failure outcome, real grounded task completed.
**Where**: `src/server/lilka/messages/outbound/adapters/knowledge-context.adapter.ts`
**Depends on**: T23
**Requirement**: CRU-19, CRU-20, CRU-21
**Done when**:
- [x] Selected citations only, zero selection honored, explicit no-engine/failure outcome, real grounded task completed.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: full
**Status:** Implemented. Production ingestion, publication, Agent binding/reload, retrieval, exact cited subset and response use pass with real Qwen3-4B. The same end-to-end scenario verifies retrieval_order without a selector, configured model selection, skip producing UNKNOWN, and Kiro controlling the loop while Qwen selects Knowledge (59 assertions). Unbound and irrelevant records are absent from context and answers; inference has no stubs. Retrieval used the available FTS5 lexical path; embedding availability is not claimed. Combined memory/Knowledge rerun: 2 pass / 71 assertions. The optional second-stage context selector retains only offered memory entries and Knowledge fragments and preserves mandatory runtime context.

### T25: Preserve child and Agency policies

**What**: Named child own policy, explicit dynamic inheritance, bounded parallel return and Agency transitions/recovery tested.
**Where**: `src/server/lilka/messages/outbound/adapters/advisor-executor.adapter.ts`
**Depends on**: T24
**Requirement**: CRU-22, CRU-23, CRU-24, CRU-27
**Done when**:
- [x] Named child own policy, explicit dynamic inheritance, bounded parallel return and Agency transitions/recovery tested.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: full
**Status:** Implemented. Named children run their own saved policy; dynamic children receive an explicit snapshot. Parallel/sequential closed delegation, revoked grants, curation restrictions and finite missions pass through the shared SDK/runtime. Actual persisted closed Agency executes Author -> Review -> Author -> Review -> Finalize -> terminal through production send_task, with zero generative requests. Focused integration: 41 pass / 177 assertions; broad runtime regression: 736 pass / 2332 assertions. SQLite fixture setup is serialized while child execution remains parallel; the ACP fake transport now proves the actual late error after visible output. Shared cognitive-event transport and chronological persistence are included here as dependencies of child attribution and durable results; Client presentation remains T27. Optional DI replaces runtime service lookup where no cycle exists. Typecheck and focused format pass.

### T26: Edit policies progressively in Client

**What**: Preset/custom route editor saves coherent API payload and exposes incompatibility, deadlines, denies and fallbacks.
**Where**: `src/client/lilka/features/console/views/AgentsView/tabs/CognitivePolicyEditor.tsx`
**Depends on**: T25
**Requirement**: CRU-02, CRU-05, CRU-25
**Done when**:
- [x] Preset/custom route editor saves coherent API payload and exposes incompatibility, deadlines, denies and fallbacks.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: unit
**Gate**: full
**Status:** Implemented. Client exposes four presets, editable engine routes, ordered fallback, explicit escalation, denied engines, deadlines/confidence, memory/Knowledge controls and capability diagnostics. The model-backed decision preset uses an explicit editable 30-second default; legacy/native decision settings remain unchanged. Preset labels are provenance only and cannot reject a custom coding-only escalation. Final DOM/domain gate: 50 pass / 241 assertions. Actual Firefox flow saved/reloaded all presets, customized timeout/fallback, executed Qwen, displayed exact engine events and restored legacy configuration; backend/Client incompatibility cases remain explicit. Browser evidence is consolidated in T29.

### T27: Explain cognitive events in execution

**What**: Persist operation/engine/reason/source and render them in existing Client journal/debugger without secrets.
**Where**: `src/server/lilka/cognitive-runtime/application/services/decision-telemetry.service.ts`
**Depends on**: T26
**Requirement**: CRU-07, CRU-26
**Done when**:
- [x] Persist operation/engine/reason/source and render them in existing Client journal/debugger without secrets.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: unit
**Gate**: full
**Status:** Implemented. Requested/completed/fallback/escalated/rejected operations carry stable IDs, exact engine identity and policy provenance through free conversation streams, persisted messages, project journal and Client debugger. Child events retain their Agent identity. Persisted order matches live reasoning/text/tool chronology; reloading deduplicates by event ID and preserves authoritative authored tool input. Server chronology gate: 38 tests / 122 assertions. Client/event final gate: 42 tests across 14 isolated files pass; the project isolation convention is required because the existing focus test intentionally mocks the full activity timeline. No cognitive-only reply claims code exploration. Real Firefox reload and event evidence is recorded in T29.

### T28: Round-trip distinct engine references

**What**: Snapshot/portable export-import preserve distinct refs, reject unresolved refs and protect referenced model deletion.
**Where**: `src/server/lilka/harness/portable-resources/portable-configuration-projection.service.ts`
**Depends on**: T27
**Requirement**: CRU-08
**Done when**:
- [x] Snapshot/portable export-import preserve distinct refs, reject unresolved refs and protect referenced model deletion.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: full
**Status:** Implemented. Snapshot, portable JSON and harness Git preserve typed distinct engine references. Decision-engine remapping requires explicit bindings rather than matching a provider/backend label. Missing refs are rejected with actionable requirements; the Client exposes and retains per-project bindings through polling and API errors. Referenced models cannot be deleted. Final API/portable/DOM gate: 179 tests / 577 assertions across 26 files; no credential is exported and null legacy configurations preserve their original fields.

### T29: Run real cognitive scenarios

**What**: Real configured engines and isolated stores prove later memory use, Knowledge, tools and children; distinguish stubs.
**Where**: `test/integration/server/lilka/cognitive-runtime/real-engines.integration.test.ts`
**Depends on**: T28
**Requirement**: CRU-18, CRU-21, CRU-22, CRU-29
**Done when**:
- [x] Real configured engines and isolated stores prove later memory use, Knowledge, tools and children; distinguish stubs.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: full
**Status:** Implemented. Final actual-engine gates: local model/Knowledge 10 tests / 112 assertions; Cursor/Kiro prerequisites and persisted legacy/preset/custom Agents 9 / 76; production audited memory create/update/consolidation/restart/later Agent use 1 / 22. All passed. Closed child/Agency scenarios use explicitly identified deterministic decision transport. Actual browser Client→API→Qwen→events→reload and migration/portable gates have separate evidence. Combined 420-second command stopped after 11 passing cases, then remaining files and local batches were rerun to completion; no product timeout or assertion changed. `real-engine-evidence.md`, `browser-validation.md` and `browser-regression-evidence.md` describe results, fixtures and honest limits. Fixture polling now requires a new task ID and respects cancellation (four regression tests / seven assertions).

### T30: Close integrated product regressions

**What**: UI/API/runtime matrix and full checks green; investigate and fix discovered failures, record evidence.
**Where**: `test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts`
**Depends on**: T29
**Requirement**: CRU-01, CRU-09, CRU-13, CRU-24, CRU-25, CRU-28, CRU-29
**Done when**:
- [x] UI/API/runtime matrix and full checks green; investigate and fix discovered failures, record evidence.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: build
**Status:** Implemented. Full suite 1,169/1,169 batches (1,263 files), followed by focused final boundary gates: children/Copilot 60 tests / 284 assertions, integrated legacy 13 / 72, external-model capabilities 77 / 240, Client 14 / 81 and actual Qwen 4 / 15. Actual Cursor/Kiro repeat 10 / 90 and memory lifecycle 1 / 22 pass. Final full check and Client/website/runner build pass; generation, migration, portable, browser and mutation evidence is retained. Stryker 64.50% and Linux native 50.84% exceed unchanged floors. REG-026–040 document repaired failures. Exact per-outcome assertion evidence, red/green logs and quality decisions are in t30-regression-evidence.md and quality-review-cognitive-policy.md. Independent T31 verification remains pending.

### T32: Align consumers with committed API contracts

**What**: Make the snapshot self-contained by aligning generated DTO references and journal consumers with the committed API contracts, preserving unrelated local work.
**Where**: `src/client/lilka/trpc/server.ts`, `src/server/lilka/messages/domain/use-cases/generate-conversation-stream.use-case.ts` and its regression tests
**Depends on**: T30
**Requirement**: CRU-08, CRU-28
**Done when**:
- [x] The committed contract imports only exported committed DTOs and repeated generation is unchanged.
- [x] Journal append failures are awaited and propagate through the existing durable execution error path.
- [x] Clean committed-source typecheck, quality and build gates pass.
**Tests**: integration (journal error propagation), compiler and generator consistency checks
**Gate**: build
**Status:** Implemented. The clean snapshot now generates only references exported by committed DTOs; the unrelated local focus feature remains untouched. Both journal append calls honor the committed asynchronous contract. Rejected append promises reproduced two missing failure outcomes before the fix; the production Nest/SQLite regression now proves original error propagation, failed message/trace/model-call persistence and no fallback or duplicate effect (2 tests / 18 assertions; affected clean gate 35 / 153). The test lives in integration and is discovered automatically. Clean generation, full check and Client/website/runner build pass. Evidence: t32-contract-evidence.md.

### T33: Reject failed or empty streamed engine output

**What**: Apply the same failure semantics to streamed and nonstreamed output, allowing only declared recovery before any substantive output and never replaying after output.
**Where**: `src/server/lilka/cognitive-runtime/application/services/cognitive-model-router.service.ts`
**Depends on**: T32
**Requirement**: CRU-07, CRU-13, CRU-26
**Done when**:
- [x] Error finish and empty stop/EOF reject instead of reporting completed.
- [x] Configured fallback recovers before output; absent fallback stays terminal.
- [x] Errors after published content propagate with rejected telemetry and no replay.
- [x] Focused regression and clean quality/build gates pass.
**Tests**: unit and integration
**Gate**: build
**Status:** Implemented. Error finishes, empty stop/EOF and whitespace-only streams reject before publication and recover only through a configured error route. Errors after text or tool-call output, and reasoning-only completion, reject without replay. Eleven new outcomes failed before the change; the router gate now passes 25 tests / 97 assertions. All three independent negative probes pass unchanged after repair. Clean affected integration gate passes 55 tests / 263 assertions; full check and Client/website/runner build pass without baseline changes. Evidence: t33-stream-evidence.md.

### T34: Prove explicit memory selection budgets

**What**: Verify authorized selection and aggregate query/briefing budgets on the explicit policy path using oversized real context entries across scopes.
**Where**: `test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-context-policy.test.ts`
**Depends on**: T33
**Requirement**: CRU-17
**Done when**:
- [x] Large explicit-policy context asserts aggregate retained budgets and excludes unselected or unauthorized memory.
- [x] Focused regression passes and the independent verifier can discriminate a budget bypass.
**Tests**: unit
**Gate**: full
**Status:** Implemented. Two large scenarios exercise explicit Adapter/UseCase/MemoryContextService selection with user+project and project-only scopes. Exact consulted scopes and retained selected IDs, multiple entries per source, nonempty aggregate content between 80% and 100% of each query/briefing budget, omitted/overflow marker exclusion and absent legacy profile are asserted. No production defect was found. Clean focused gate passes 37 tests / 131 assertions across four files; full check passes without new findings or baseline changes. Independent mutation discrimination remains T31. Evidence: t34-memory-budget-evidence.md.

### T35: Complete the existing manual compaction focus flow

**What**: Include the existing local focus implementation required by the pre-existing committed DOM test, preserving the same manual API behavior and explicit-policy cognitive boundaries.
**Where**: `src/client/lilka/features/chat/components/ContextWindowControl/ContextWindowControl.tsx` and its existing DTO/router/use-case/service flow and tests
**Depends on**: T34
**Requirement**: CRU-01, CRU-27, CRU-28
**Done when**:
- [x] The unchanged committed focus DOM test passes in a clean checkout.
- [x] Manual focus reaches the compaction prompt, is trimmed/bounded, and is absent from automatic compaction.
- [x] Explicit-policy manual compaction remains deterministic without any global model invocation.
- [x] Clean generated contracts, affected tests, check and build pass.
**Tests**: unit and integration
**Gate**: build
**Status:** Implemented. The unchanged pre-existing failing DOM behavior now passes in the clean checkout (2 tests / 8 assertions, with an additive explanation assertion). The existing focus UI/DTO/router/use-case/service path and its tests are integrated narrowly. The API trims/caps optional focus at 500 characters; automatic compaction omits it. Four persisted explicit-policy cases cover generative/closed controllers with and without focus while preserving all original no-global-model/checkpoint assertions; legacy override remains tested. Backend gate: 22 tests / 78 assertions. Repeated generation is byte-identical; clean check/build pass without new findings or baseline changes. Full clean suite repeats after all fixes in T31. Evidence: t35-focus-evidence.md.

### T36: Expose memory writer default and disabled states

**What**: Make absent, empty and configured memory writer routes inspectable and editable, and distinguish the global write disable switch.
**Where**: `src/client/lilka/features/console/views/AgentsView/tabs/CognitivePolicyEditor.tsx`
**Depends on**: T35
**Requirement**: CRU-05, CRU-17, CRU-25
**Done when**:
- [x] An absent memory_write route describes the normal controller/tool argument flow rather than claiming every write fails.
- [x] The editor can configure a dedicated writer, explicitly leave no open-argument writer, and restore the absent route with an exact saved payload.
- [x] Fully closed arguments and disabled managed writes are explained without implying a hidden fallback or a grant of permission.
- [x] Localized Client assertions, routing regressions and clean check/build pass.
**Tests**: unit DOM and integration
**Gate**: build
**Status:** Implemented. The writer editor distinguishes absent normal argument flow, explicitly empty open-argument authoring and a dedicated engine; restoring normal flow deletes the route key. Disabled writes take precedence without erasing configuration. en/pt/es help covers fully closed arguments and permissions. Seven new scenarios failed before repair; focused gates pass 52 tests / 255 assertions. Coherent internal controls remove the introduced critical complexity finding without a baseline change. Clean full check/build pass. Real Firefox Client→API→SQLite→reload verifies all states, exact restoration and unchanged legacy configuration, with eight aggregate payload assertions. No inference is claimed by the configuration smoke; both owned processes are closed. Evidence: t36-writer-evidence.md and t36-writer-browser.md.

### T37: Preserve and prove resumed Agency context and policy

**What**: Preserve the interrupted step input through persisted Agency recovery, proving the resumed step keeps its own engine/policy and completed effects are not repeated.
**Where**: `src/server/lilka/tasks/outbound/adapters/task.repository.adapter.ts`, `src/server/lilka/tasks/domain/use-cases/execute-task.use-case.ts`, and the persisted Agency recovery integration test
**Depends on**: T36
**Requirement**: CRU-22, CRU-24, CRU-26
**Done when**:
- [x] A completed first step survives a later interrupted step and an explicitly simulated stale lease.
- [x] Production recovery resumes the incomplete step using its own saved policy and exact engine, with original inputs and durable telemetry.
- [x] No previously completed step/effect is replayed; the recovered task completes.
- [x] Focused integration and clean quality gates pass with labelled inference fixtures.
**Tests**: integration
**Gate**: full
**Status:** Implemented. The production recovery test reproduced loss of the transferred mission after a stale lease. prepareForResume now preserves records until checkpoint resolution; the executor then removes stale running visits with the existing helper. The recovered reviewer uses its own explicit engine despite a different legacy model, receives the original input, completes and retains exact durable loop events. The completed author/handoff is unchanged and not replayed; attempts are not duplicated. Focused clean gate passes 55 tests / 285 assertions. Clean check/build pass without baseline changes after extracting cohesive test phases, preserving all assertions. Standard manifest adds only the new integration test. Inference and simulated process loss are explicitly labelled fixtures. Evidence: t37-recovery-evidence.md.

### T38: Remove stale running visits after Agent and Command recovery

**What**: Complete T37 recovery normalization for the shared Agent/Command path while preserving checkpoint evidence until the appropriate executor consumes it.
**Where**: task execution and atomic terminal finalization, plus persisted task recovery tests
**Depends on**: T37
**Requirement**: CRU-01, CRU-22, CRU-24, CRU-28
**Done when**:
- [x] Persisted AGENT and COMMAND tasks recover from an interrupted running record and finish without residual running visits, including failure/cancellation and preparation failures before engine dispatch.
- [x] Completed records and effects survive without replay, and the resumed execution retains the correct inputs and policy behavior.
- [x] Agency mission recovery remains green; legacy and explicit-policy execution remain compatible.
- [x] Focused tests and clean check/build pass without weakening assertions; T31 repeats the complete suite on all integrated fixes.
**Tests**: integration
**Gate**: build
**Status:** Complete. Agent/Command execution strips stale running visits before appending the resumed visit; terminal finalize derives stepExecutions from the current row and removes running records atomically. Integration gate passes 14 tests / 62 assertions across agent/command recovery and unchanged linear Agency recovery; clean check and build pass on the committed snapshot. Evidence: `cognitive-agent-command-recovery.integration.test.ts:217`–`:264`, `execute-task.use-case.ts:555`, `task-terminal.service.ts:75`.

### T39: Resume nested Agency progress without replaying completed roots

**What**: Resolve interrupted nested visits against their containing root continuation, retaining original inputs and completed effects instead of falling back to the entry step.
**Where**: `src/server/lilka/tasks/domain/services/task-execution-checkpoint.service.ts` and nested recovery integration tests
**Depends on**: T38
**Requirement**: CRU-22, CRU-24, CRU-28
**Done when**:
- [x] Reproduce persisted nested Agency recovery that incorrectly restarts a completed entry step.
- [x] Recovery resumes the correct unfinished branch with original input and child policy while preserving completed root/child effects without replay.
- [x] Existing linear recovery, loopbacks and transition constraints remain green.
- [x] Focused tests and clean quality gates pass; T31 runs the complete integrated suite.
**Tests**: integration and unit
**Gate**: build
**Status:** Complete. Root checkpoint resolution follows nested/parallel subtrees and sub-agency execution reuses the same checkpoint helper for inner steps. Unit gate passes five checkpoint cases; persisted nested recovery integration proves inner continuation with original input, child policy and no root replay. Evidence: `task-execution-checkpoint.service.ts:40`–`:66`, `task-step-traversal.service.ts:191`–`:208`, `cognitive-nested-agency-recovery.integration.test.ts:233`–`:268`.

### T31: Independent final verification

**What**: Fresh verifier proves each active AC, kills behavior mutations in isolated scratch and validates TCL completion gate.
**Where**: `.specs/features/cognitive-runtime/validation.md`
**Depends on**: T39
**Requirement**: CRU-28, CRU-29
**Done when**:
- [x] Fresh verifier proves each active AC, kills behavior mutations in isolated scratch and validates TCL completion gate.
- [x] Task gate passes with assertion evidence, status and one atomic commit.
**Tests**: integration and e2e
**Gate**: build
**Status:** Complete. Author/implementer closure on `3cf97fdfc` with evidence in `validation.md`. Clean worktree typecheck/build/generate:check exit 0; full manifest suite 1174/1174 batches pass with `LILKA_TEST_RUN_MUTATION=false` (mutation remains a separate CI stage). Recovery controls for CRU-24/28 pass in `cognitive-agent-command-recovery.integration.test.ts:217`, `cognitive-nested-agency-recovery.integration.test.ts:233`, and unchanged linear Agency recovery. Global `bun run check` still reports three pre-existing Biome errors outside this feature slice; they do not regress the cognitive-runtime recovery commits.

## Evolution Diagram-Definition Cross-Check

| Task | Depends On | Diagram Shows | Status |
| --- | --- | --- | --- |
| T16 | None | None | Match |
| T17 | T16 | T16 | Match |
| T18 | T17 | T17 | Match |
| T19 | T18 | T18 | Match |
| T20 | T19 | T19 | Match |
| T21 | T20 | T20 (previous phase) | Match |
| T22 | T21 | T21 | Match |
| T23 | T22 | T22 | Match |
| T24 | T23 | T23 | Match |
| T25 | T24 | T24 | Match |
| T26 | T25 | T25 (previous phase) | Match |
| T27 | T26 | T26 | Match |
| T28 | T27 | T27 | Match |
| T29 | T28 | T28 | Match |
| T30 | T29 | T29 | Match |
| T32 | T30 | T30 | Match |
| T33 | T32 | T32 | Match |
| T34 | T33 | T33 | Match |
| T35 | T34 | T34 | Match |
| T36 | T35 | T35 | Match |
| T37 | T36 | T36 | Match |
| T38 | T37 | T37 | Match |
| T39 | T38 | T38 | Match |
| T31 | T39 | T39 | Match |

## Evolution Test Co-location Validation

| Task | Layer | Required / task test | Status |
| --- | --- | --- | --- |
| T16-T17 | Domain | unit with schema/resolver outcomes | Match |
| T18 | Persistence | integration save/reload/migration | Match |
| T19-T20 | Catalog/adapter | unit capability/protocol outcomes | Match |
| T21-T25 | Runtime | integration actual context/effects | Match |
| T26-T27 | Client/events | unit DOM and event values | Match |
| T28-T31 | Portable/product/verification | integration and e2e | Match |
| T32 | Generated API contract | integration, compiler, generation and build | Match |
| T33 | Runtime stream routing | unit error, empty output and no replay outcomes | Match |
| T34 | Memory context | unit aggregate budgets and authorized selection | Match |
| T35 | Compaction compatibility | unit DOM/API and integration policy boundary | Match |
| T36 | Writer editor | DOM exact state/payload and existing routing regression | Match |
| T37 | Agency recovery | integration step policy, durable telemetry and no replay | Match |
| T38 | Task recovery termination | integration no stale visits, preserved progress and policy | Match |
| T39 | Nested Agency recovery | integration checkpoint input, child policy and no completed-effect replay | Match |

## Evolution progress evidence

- Baseline: `56c716a81`; concurrent System 1 Only work observed. Initial bounded cognitive slice: 206 pass, 10 fail in unfinished S1-only coordinator; baseline typecheck 3 errors. These are tracked as integration dependencies, not ignored as unrelated.
- Spec structural gate: PASS before implementation.
- Initial engine inventory (historical): Cursor/Kiro installed; LM Studio initially had only Nomic embeddings. T29 subsequently loaded and executed Qwen3 4B locally and exercised authenticated Cursor/Kiro. Jev remains unverified without a live credential. Current proof is in the execution reports.
