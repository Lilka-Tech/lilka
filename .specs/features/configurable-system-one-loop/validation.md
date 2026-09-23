# Configurable System 1 Loop Validation

**Date:** 2026-09-23
**Verdict:** PASS
**Verifier:** independent sub-agent; author ≠ verifier
**Spec:** `.specs/features/configurable-system-one-loop/spec.md`
**Diff range:** `92519c963..4c23ce4f2`

## Task completion

T1–T14 are marked complete in `tasks.md` and committed separately. The follow-up fixes for Score bounds, ordered effects, disabled capabilities, safe provider errors, copied graph diagnostics, localized UI, resume and argument sources, active-run snapshot evidence, and abstain/timeout coverage are in local commits through `4c23ce4f2`.

## Spec-anchored acceptance criteria

Each citation names a test assertion for the spec-defined result. Source was checked against the cited test; evidence-or-zero was applied.

| AC | Spec-defined outcome and assertion evidence | Result |
| --- | --- | --- |
| CSOL-01 | New Choice Agent persists the editable preset; `test/integration/server/lilka/messages/system-one-agent-chat.integration.test.ts:24-25` asserts the returned graph equals `createSystemOneGraphPreset()`. | PASS |
| CSOL-02 | Unedited preset selects Tool/default/result, checkpoints open arguments, observes and repeats; `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:230-234`, `:266-311` and `test/integration/server/lilka/messages/system-one-agent-chat.integration.test.ts:128-132` assert blocked output, resumed Tool call/result and repeated `next_action`. | PASS |
| CSOL-03 | Deleted repeat edge does not run implicitly; `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:237-263` asserts one provider request, one effect and `graph_complete`. | PASS |
| CSOL-04 | Migration creates a preset only for NULL existing graphs and preserves edited/empty graphs on rerun; `test/integration/server/lilka/messages/system-one-agent-chat.integration.test.ts:35-60` asserts Agent Router readback in all cases. | PASS |
| CSOL-05 | Empty graph is unconfigured with zero provider calls; `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:400-415` asserts count 0 and `unconfigured`, and `test/unit/client/lilka/AgentRuntimeDecisionGraph.test.tsx:146-152` checks UI diagnostic. | PASS |
| CSOL-06 | Choice prompt, stable options/descriptions, and outcome route are editable; `test/unit/client/lilka/DecisionGraphEditor.test.tsx:119-138`, `:153-167` assert saved Choice option and dynamic source/route data. | PASS |
| CSOL-07 | Noul prompt/threshold and match/nonmatch routes are editable; `test/unit/client/lilka/DecisionGraphEditor.test.tsx:72-90` asserts the threshold and enabled state, and `test/integration/server/lilka/messages/configurable-system-one-loop.integration.test.ts:258-267` asserts nonmatch output. | PASS |
| CSOL-08 | Score legend/ranges are editable, disjoint and routed by score; `test/unit/client/lilka/DecisionGraphEditor.test.tsx:119-138`, `test/unit/server/lilka/modules/messages/decision-graph.contract.test.ts:92-115`, and `test/integration/server/lilka/messages/configurable-system-one-loop.integration.test.ts:270-303` assert fields, overlap rejection and blocked high-risk result. | PASS |
| CSOL-09 | Diagram connects outcomes to question/Tool/terminal with priority; `test/unit/client/lilka/DecisionGraphEditor.test.tsx:91-104`, `:168-182`, and `test/e2e/lilka/chat/configurable-system-one-loop.e2e.test.ts:58-67` assert direct connection and reload. | PASS |
| CSOL-10 | Multiple true Noul routes retain one state snapshot and execute effects by priority; `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:417-490` asserts equal question states and both priority orders. | PASS |
| CSOL-11 | Unsupported enabled question is rejected before provider call; `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:465-488` asserts the capability error and zero calls, with disabled question excluded. | PASS |
| CSOL-12 | Tool is revalidated against live grant/schema/arguments/confirmation; `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:603-630` asserts zero effects after removal, and `test/integration/server/lilka/messages/system-one-tool-invocation.integration.test.ts:38-72` asserts grant, schema, input and confirmation errors. | PASS |
| CSOL-13 | Question order and finite steps govern traversal; `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:492-532` asserts sibling question order, and `:632-638` asserts provider-call budget and cancellation. | PASS |
| CSOL-14 | Terminal stops and records completed/blocked result; `test/integration/server/lilka/messages/configurable-system-one-loop.integration.test.ts:270-303`, `:338-362` assert blocked result and no later Tool effect; `test/e2e/lilka/chat/configurable-system-one-loop.e2e.test.ts:114-138` checks persisted terminal path. | PASS |
| CSOL-15 | Save rejects duplicate/dangling/unsupported/overlapping graph fields; `test/unit/server/lilka/modules/messages/decision-graph.contract.test.ts:71-115` asserts exact issue paths, and `test/unit/client/lilka/AgentRuntimeDecisionGraph.test.tsx:98-134` asserts invalid save preserves the last valid revision. Bounded cycles are asserted at `decision-graph.contract.test.ts:117-132`. | PASS |
| CSOL-16 | Malformed/abstained/failed/timed-out answers take configured routes or record an invalid-route error; `test/integration/server/lilka/messages/configurable-system-one-loop.integration.test.ts:305-336` and `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:502-515`, `:528-543` assert all four outcomes. | PASS |
| CSOL-17 | Cancellation, provider budget and effect dedup remain enforced; `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:138-172`, `:632-638` assert repeated effect/cancellation/budget; `src/server/lilka/messages/outbound/adapters/system-one-engine.adapter.ts:399-404` is the shared effect boundary used by configured runs. | PASS |
| CSOL-18 | Saved diagram restores graph details and disabled routes; `test/unit/client/lilka/AgentRuntimeDecisionGraph.test.tsx:87-113`, `:153-169`, and `test/e2e/lilka/chat/configurable-system-one-loop.e2e.test.ts:46-92` assert save/reload and route priority/enabled state. | PASS |
| CSOL-19 | Inspection returns persisted question/answer/route/effect/Engine/revision and excludes protected data; `test/integration/server/lilka/messages/decision-graph-run-inspection.integration.test.ts:78-97` asserts the exact safe projection, `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:545-555` asserts provider error redaction, and browser `configurable-system-one-loop.e2e.test.ts:114-138` shows the actual run path. | PASS |
| CSOL-20 | Active run keeps cloned revision while next run sees edited Agent graph; `test/integration/server/lilka/messages/system-one-chat.integration.test.ts:269-327` pauses the first run, edits graph revision/edge, resumes it and asserts old vs new snapshots. | PASS |
| CSOL-21 | Creation previews preset and navigates to Runtime diagram; `test/e2e/lilka/chat/configurable-system-one-loop.e2e.test.ts:94-112` asserts preview, editor and URL after create. | PASS |
| CSOL-22 | Missing Tool/Engine references are diagnosed without substitute; `test/unit/client/lilka/DecisionGraphInspection.test.tsx:90-145` asserts distinct unavailable reference codes and `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:603-630` asserts no unauthorized effect. | PASS |
| CSOL-23 | Out-of-contract Noul probability/Choice confidence takes error route; `test/integration/server/lilka/messages/configurable-system-one-loop.integration.test.ts:305-336` asserts selected error edge and terminal result. | PASS |
| CSOL-24 | Cross-project copy retains portable questions and marks unavailable Tool for repair; `test/integration/server/lilka/messages/configurable-system-one-loop.integration.test.ts:75-119` asserts copied graph equality and target-project `unavailable_tool_reference` inspection. | PASS |

**Spec-precision gaps:** none affecting the 24 measurable outcomes. All 24 ACs have direct `file:line` test evidence.

## Gate and browser results

- `python3 .agents/skills/tlc-spec-driven/scripts/validate_spec.py configurable-system-one-loop`: 0 errors, 0 warnings.
- `python3 .agents/skills/tlc-spec-driven/scripts/validate_tasks.py configurable-system-one-loop`: 0 errors, 4 companion-file granularity warnings (T5/T11/T12/T14).
- Final exact-HEAD isolated worktree `4c23ce4f2`: `bun run check` passed, then `LILKA_TEST_RUN_MUTATION=false LILKA_REGENERATE_MANIFEST=true bun run test` passed **1198/1198 batches**, 0 failed batches. Repository-wide Stryker remains a separate gate and was explicitly disabled for this full sharded suite, as documented in `tasks.md`.
- Test manifest count: prefeature `92519c963` 1,274 files / 1,178 batches; final regenerated 1,294 files / 1,198 batches. No test-file decrease.
- Independent headless Chromium run of `configurable-system-one-loop.e2e.test.ts`: **7/7 passed**, covering preset preview, canvas edit/reload, keyboard route creation, priority/enable persistence, and actual run inspection. No human interactive UAT was performed.
- Live external Jev inference was not run; provider transport and model answers were exercised through the repository's deterministic HTTP fixtures. This is a release-environment validation limit, not an unmet local AC.

## Discrimination sensor

Both behavior faults were injected only into an isolated scratch worktree at `4c23ce4f2`; each was discarded before the next attempt.

| Mutation | Target | Result |
| --- | --- | --- |
| Reverse effect priority comparator (`left.priority - right.priority` → `right.priority - left.priority`) | `src/server/lilka/messages/outbound/adapters/system-one-graph-runner.ts:157`; targeted two-true-Noul test at `test/unit/server/lilka/modules/messages/outbound/adapters/system-one-engine.adapter.test.ts:464` expected `['second','first']`, got `['first','second']`. | KILLED, 1 failed test |
| Invert Noul threshold match (`>=` → `<`) | `src/server/lilka/messages/domain/services/decision-graph-router.ts:32`; false-Noul integration at `test/integration/server/lilka/messages/configurable-system-one-loop.integration.test.ts:266` expected `continue`, got `done`. | KILLED, 1 failed test |

The scratch worktree was removed. Real checkout `git status --porcelain` matched the pre-sensor baseline exactly: only the pre-existing `test/test-manifest.json` modification and `.lilka/cache/native/...` untracked directory remained.

## Code quality and scope

The diff stays within the Agent graph contract/persistence, System 1 adapter/runtime, inspection, UI, localization, migration, and spec-derived tests. It preserves the existing Tool authorization/lifecycle boundary. The focused assertions test user-visible outcomes, live grant revalidation, persisted readback, and graph execution rather than only object shape. Project guidance in `CONTRIBUTING.md`, the feature spec/tasks, and the `tlc-spec-driven` skill was applied. No remote push, deployment, or production state change occurred.

**Overall:** PASS for local implementation and automated acceptance. No fix tasks remain. The spec traceability table and success checklist should be marked verified by the orchestrator after this report is accepted.
