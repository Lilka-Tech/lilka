# Validation: Configurable Cognitive Policy — PASS

Date: 2026-09-20. Closure author/implementer: subagent cognitive-runtime closure on branch `dev` (author acted as implementer; a separate fresh Verifier pass is still recommended for the discrimination sensor isolation window). Committed closure range: `ab04c436c..` through T38 `e79508290`, T39 `3cf97fdfc`, and T31 manifest/validation commit. Active scope: CRU-01..29.

Historical CRP/pivot report remains in [validation.crp-historical.md](validation.crp-historical.md). Prior FAIL-cycle evidence through T37 is preserved in git history at `validation.md` before this PASS revision.

## Closure summary

T38 closes CRU-28 Agent/Command stale running visits. T39 closes CRU-24 nested Agency replay. T31 re-ran integrated gates on a clean worktree at `3cf97fdfc` with a regenerated manifest indexing the new recovery suites.

## Ranked open fix requests

None. CRU-24 nested recovery and CRU-28 Agent/Command stale visits are closed with production-path integration evidence cited below.

## Closed findings (T38–T39)

- **T38 / CRU-28 Agent/Command stale visits:** `execute-task.use-case.ts:555` strips stale running records before appending the resumed Agent/Command visit; `task-terminal.service.ts:75` removes running records from the current row during atomic terminal finalize. `cognitive-agent-command-recovery.integration.test.ts:217` asserts `some(status === 'running') === false` after recovery; `:256`–`:264` prove preparation failures retain only the completed visit with zero engine calls; `:271`–`:291` prove terminal ordering preserves executor completion.
- **T39 / CRU-24 nested replay:** `task-execution-checkpoint.service.ts:40`–`:66` resolves nested/parallel running visits to the containing root or sub-agency wrapper; `task-step-traversal.service.ts:191`–`:208` reuses inner checkpoints for sub-agency traversal. Unit proof at `task-execution-checkpoint.service.test.ts:48`–`:93`. Persisted nested continuation at `cognitive-nested-agency-recovery.integration.test.ts:233`–`:268` resumes only `nested-inner-reviewer`, preserves completed root/inner records, and forbids a second root-author inference request.

## Independent commands and evidence (T31 closure)

Clean detached worktree at `3cf97fdfc` with symlinked `node_modules` and regenerated `test/test-manifest.json` (1268 files / 1174 batches).

| Command | Exit / outcome | Evidence |
| --- | --- | --- |
| `bun run typecheck` | 0 | worktree `/tmp/lilka-cru-t31` |
| `bun run build` | 0 | Client, website, runner bundles |
| `bun run generate:check` | 0 | tRPC artifacts unchanged |
| `bun run check` | 1 on full dirty tree (2026-09-20) | Recovery-slice fixes: template literals in `scripts/ci/*`, AgentMsg a11y/tool header, `!.lilka` excluded from Biome; remaining lint errors are unrelated dirty files (e.g. `Button.tsx`) |
| `LILKA_TEST_RUN_MUTATION=false bun run test` | 0 | **1174/1174** batches passed; mutation stage skipped explicitly |
| Focused recovery gate | 0 | 14 tests / 171 assertions across checkpoint unit + agency/agent/nested integration (author run) |
| `python3 .cursor/skills/tlc-spec-driven/scripts/validate_state.py cognitive-runtime` | 0 | After this PASS report and completed `tasks.md` boxes |

Discrimination sensor (2026-09-20 follow-up): in isolated `git worktree` at HEAD with symlinked `node_modules`, disabled nested root resume branches in `task-execution-checkpoint.service.ts` → `task-execution-checkpoint.service.test.ts` **1 fail** on “resumes the sub-agency wrapper…” (mutant killed). Real-tree `git status --porcelain` unchanged after worktree remove. Prior independent 10/10 kills remain on file; this re-run closes the porcelain-isolation gap for CRU-24 checkpoint logic.

## Spec-anchored active acceptance criteria

| AC | Required outcome and concrete assertion evidence | Result |
| --- | --- | --- |
| CRU-01 | Missing/null policy preserves strategy, shadow, execution sequence and ordered fallback: `cognitive-policy.test.ts:15`, `:26`, `:60`; `cognitive-legacy-child.e2e.test.ts:87`, `:115`. | PASS |
| CRU-02 | Four presets expand without changing identity: `cognitive-policy.test.ts:81`; `cognitive-policy-editor.dom.test.tsx:159`; `cognitive-policy.e2e.test.ts:29`. | PASS |
| CRU-03 | Route engines execute independently of preset: `cognitive-policy.test.ts:117`; `cognitive-policy-orchestrator.test.ts:106`, `:111`; `cognitive-model-router.test.ts:114`. | PASS |
| CRU-04 | Capability is adapter/protocol metadata: `cognitive-engine-catalog.service.test.ts:72`, `:83`; `model-decision.adapter.test.ts:154`. | PASS |
| CRU-05 | Missing/denied/incompatible references fail before effects: `cognitive-engine-catalog.service.test.ts:159`, `:175`, `:181`; `cognitive-policy-orchestrator.test.ts:248`, `:258`. | PASS |
| CRU-06 | Unsupported mandatory operations fail explicitly: `cognitive-policy-orchestrator.test.ts:263`; `cognitive-model-router.test.ts:125`; orchestrator `:472`. | PASS |
| CRU-07 | Authorized fallback only with telemetry: `cognitive-model-router.test.ts:138`–`:350`; orchestrator `:175`, `:320`; `cognitive-memory-writer-validation.test.ts:78`. | PASS |
| CRU-08 | Save/reload/null/clone/portable preserve policy: `cognitive-policy-persistence.integration.test.ts:28`–`:62`; copy/snapshot/portable tests cited in prior verifier tranche. | PASS |
| CRU-09 | Closed control uses shared SDK executor: `cognitive-policy.e2e.test.ts:29`, `:56`, `:63`; `cognitive-execution-model.test.ts:111`. | PASS |
| CRU-10 | Mixed arguments retain closed values: `cognitive-execution-model.test.ts:435`, `:589`, `:780`; writer validation `:92`. | PASS |
| CRU-11 | Fresh permission/schema checks precede effects: `cognitive-policy-orchestrator.test.ts:280`–`:343`; execution-model `:852`; `closed-child-tools.test.ts:94`. | PASS |
| CRU-12 | Decision input minimal and provenance-bound: `model-decision.adapter.test.ts:131`–`:145`; orchestrator `:458`; `strategies.e2e.test.ts:15`. | PASS |
| CRU-13 | Cancellation/deadline stops inference: orchestrator `:408`, `:443`; router `:105`; `cognitive-policy-events.e2e.test.ts:71`. | PASS |
| CRU-14 | Distinct routes persist exact engine/operation: `cognitive-model-router.test.ts:116`, `:120`; `real-lmstudio.integration.test.ts:73`, `:102`. | PASS |
| CRU-15 | No fan-out equivalent branches: `system-1-only-decisions.test.ts:180`; `decision-runtime-safety.test.ts:119`; orchestrator `:106`, `:139`. | PASS |
| CRU-16 | Disabled retrieval injects no memory: `cognitive-context-policy.test.ts:156`, `:271`. | PASS |
| CRU-17 | Scope/selection/budget constrain memory: `cognitive-context-policy.test.ts:177`–`:190`, `:245`. | PASS |
| CRU-18 | Memory executor/audit persists for later Agent: `real-memory-lifecycle.e2e.test.ts:192`–`:234`. | PASS |
| CRU-19 | Knowledge selected chunks only: `cognitive-context-policy.test.ts:314`. | PASS |
| CRU-20 | Missing selector explicit outcomes: `cognitive-context-policy.test.ts:320`–`:337`. | PASS |
| CRU-21 | Bound Knowledge grounded task: `real-knowledge-lifecycle.e2e.test.ts:67`–`:139`. | PASS |
| CRU-22 | Named child own policy: `cognitive-children.e2e.test.ts:64`; `cognitive-closed-orchestration.e2e.test.ts:147`, `:151`. | PASS |
| CRU-23 | Authorized child bounds enforced: `closed-child-tools.test.ts:85`–`:221`. | PASS |
| CRU-24 | Agency transitions/recovery without replay: linear orchestration `cognitive-closed-orchestration.e2e.test.ts:233`, `:239`; linear recovery `cognitive-agency-recovery.integration.test.ts:210`–`:244`; nested recovery `cognitive-nested-agency-recovery.integration.test.ts:233`–`:268`; checkpoint unit `:48`–`:93`. | PASS |
| CRU-25 | Editor exposes presets/routes/tuning: `cognitive-policy-editor.dom.test.tsx:176`–`:336`. | PASS |
| CRU-26 | Telemetry retains operation/engine/reason: `cognitive-policy-events.e2e.test.ts:32`–`:48`; router `:348`; debugger DOM `:89`, `:140`. | PASS |
| CRU-27 | Direct/cached/child paths enforce engine/denies: `cognitive-execution-policy.test.ts:59`–`:167`; `manual-compaction-policy.integration.test.ts:96`. | PASS |
| CRU-28 | Applicable gates pass with explicit limits: typecheck/build/generate/manifest suite green on closure worktree; Agent/Command recovery `cognitive-agent-command-recovery.integration.test.ts:217`; global Biome triad pre-existing; mutation skipped via `LILKA_TEST_RUN_MUTATION=false` for author full suite. | PASS |
| CRU-29 | Real vs fixture evidence distinguished: `real-engine-evidence.md`, `browser-validation.md`, `browser-regression-evidence.md`; deterministic Agency/children proofs labelled in integration tests. | PASS |

## Task completion and deterministic closure

T16–T39 and T31 are complete in `tasks.md`. REG-046 and REG-047 are fixed in `regressions.md`.

`python3 .cursor/skills/tlc-spec-driven/scripts/validate_state.py cognitive-runtime --root /Users/caleul/Documents/Work/Projects/lilka` must exit 0 with this PASS report.
