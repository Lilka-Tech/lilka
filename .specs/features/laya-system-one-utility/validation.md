# Laya System One Utility Validation

**Date**: 2026-09-21
**Spec**: `.specs/features/laya-system-one-utility/spec.md`
**Diff range**: `508abb7e6^..b3b127843`
**Verifier**: independent sub-agent (author != verifier)
**Result**: PASS

## Task Completion

| Task | Status | Verification note |
| ---- | ------ | ----------------- |
| T1 | Done | Fresh real-checkpoint corpus contains 18 cases across all six domains. |
| T2 | Done | Candidate IDs and semantic descriptions remain distinct and validated. |
| T3 | Done | Serialized inference, checkpoint health, and transport failure behavior pass. |
| T4 | Done | Per-domain allowlist, `0.1` floor, and head-budget restriction pass. |
| T5 | Done | Closed arguments and allowed/forbidden open-argument behaviors have direct unit evidence. |
| T6 | Done | Browser/SQLite prove the specified open-tool-argument flow and the English-only authority boundary now fails closed. |

## Spec-Anchored Acceptance Criteria

| Requirement | Spec-defined outcome and evidence | Result |
| ----------- | --------------------------------- | ------ |
| LAYU-01 | Six domains with three decisions each: exact map asserted at `test/unit/scripts/laya-system-one-qualify.test.py:27`; corpus starts at `test/fixtures/cognitive-runtime/laya-qualification.json:4`. | PASS |
| LAYU-02 | Per-domain metrics are emitted at `scripts/laya-system-one/qualify.py:50`; aggregate accepted accuracy, coverage, distribution and latency at `scripts/laya-system-one/qualify.py:69`; exact aggregates asserted at `test/unit/scripts/laya-system-one-qualify.test.py:26`. | PASS |
| LAYU-03 | Qualification requires accuracy and zero violations at `scripts/laya-system-one/qualify.py:62`; fresh report reproduced three qualified and three unqualified domains. | PASS |
| LAYU-04 | Trusted metadata is rendered at `src/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter.ts:65` while `option.id` remains the key at `:156`; exact distinct criteria asserted at `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:287`. | PASS |
| LAYU-05 | Invented candidate produces no selection/tool at `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:547`; validator asserts `candidate_not_in_space` at `test/unit/server/lilka/modules/cognitive-runtime/decision-validation.service.test.ts:95`. | PASS |
| LAYU-06 | Typed closed arguments/tool materialization asserted at `test/unit/server/lilka/modules/cognitive-runtime/system-1-only-decisions.test.ts:180`; boolean, number and null preservation at `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:451`. | PASS |
| LAYU-07 | Allowed mode reaches the explicit `SYSTEM_2` argument option without invented args at `test/unit/server/lilka/modules/cognitive-runtime/cognitive-runtime-strategy-coordinator.test.ts:98`; forbidden mode returns `open_arguments` without materialization at `test/unit/server/lilka/modules/cognitive-runtime/system-1-only-decisions.test.ts:204`. | PASS |
| LAYU-08 | Refreshed state wins at `test/unit/server/lilka/modules/cognitive-runtime/decision-runtime-safety.test.ts:153`; duplicate subagents and external knowledge IDs are rejected at `:316` and `:329`. | PASS |
| LAYU-09 | Timeout fallback/no materialization at `test/unit/server/lilka/modules/cognitive-runtime/decision-runtime-safety.test.ts:168`; Laya threshold override at `test/unit/server/lilka/modules/cognitive-runtime/decision-orchestrator.service.test.ts:226`; unqualified authority denied before inference at `:272`. | PASS |
| LAYU-10 | Shadow requested/completed/skipped telemetry and no materialization at `test/unit/server/lilka/modules/cognitive-runtime/decision-orchestrator.service.test.ts:499`; shadow record/no tool at `test/unit/server/lilka/modules/cognitive-runtime/cognitive-runtime-turn-coordinator.service.test.ts:65`. | PASS |

**Spec-anchored status**: 10/10 numbered acceptance criteria and all explicit edge cases have direct evidence.

## Corrective Commit and Edge Checks

| Check | Evidence | Result |
| ----- | -------- | ------ |
| Aggregate qualification metrics | `scripts/laya-system-one/qualify.py:65` computes accepted totals and `:75` emits aggregate accepted accuracy/coverage/distribution. | PASS |
| Candidate head budget | `src/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service.ts:605` rejects overflow; test at `test/unit/server/lilka/modules/cognitive-runtime/decision-orchestrator.service.test.ts:315` asserts zero inference. | PASS |
| Harness policy precedence | `src/server/lilka/messages/outbound/adapters/agent.adapter.ts:68` resolves project policy and `:77` makes it authoritative; exact replacement asserted at `test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-agent-resolution.test.ts:23`. | PASS |
| Duplicate labels | Distinct IDs/descriptions asserted at `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:262`. | PASS |
| Concurrent requests | Lock at `scripts/laya-system-one/server.py:58`; no-overlap assertion at `test/unit/scripts/laya-system-one-server.test.py:100`. | PASS |
| Non-English prompt | `src/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service.ts:617` rejects non-ASCII letters/known foreign function words and requires every alphabetic token to belong to the explicit English vocabulary, with at least two recognized tokens (`:706`). Tests at `test/unit/server/lilka/modules/cognitive-runtime/decision-orchestrator.service.test.ts:388` cover German ASCII including `Bitte file tool speichern.`, Portuguese, Spanish, French, plus English punctuation/emoji controls; rejected cases perform zero inference at `:427`. | PASS |

## Real Checkpoint Report

`/tmp/laya-final-report-v2.json` was inspected and a fresh `/tmp/laya-verifier-report-v3.json` was generated from the live typed checkpoint:

- 18 total, 15 correct, accuracy `0.8333`.
- 16 accepted, 14 accepted-correct, accepted accuracy `0.875`, coverage `0.8889`.
- Confidence: min `0.056`, p25 `0.119`, median `0.2035`, p75 `0.291`, max `0.4181`.
- Qualified: `tool_routing`, `tool_args_closed`, `subagent_routing`.
- Unqualified: `memory_routing`, `knowledge_gate`, `workflow_transition`.
- Live health reported `checkpoint=laya-typed-decisions-mlx`.

## Browser and SQLite Evidence

Read-only SQLite inspection confirmed trace `0deb87a3-31e1-4d7a-9472-6d119a50df20` completed for conversation `f500097b-cf0f-48b8-8338-130d5246cc88`. The prompt requested `read_guide` with an open `guideId`; Laya was requested, rejected with `low_confidence`, and escalated to `generation`; `qwen/qwen3-4b` authored the call; `tool.call.started` persisted `read_guide` with the requested `guideId`; `tool.call.completed` persisted the existing no-active-project tool error; the final message and `execution.completed` persisted. This satisfies the open-argument routing boundary at `.specs/features/laya-system-one-utility/spec.md:71`: System One neither invented nor prematurely executed the open argument, and System 2 used the normal tool lifecycle.

## Gate Check

- Python sidecar/qualification: 6 passed, 0 failed.
- Focused cognitive/message suite after the final correction: 384 passed, 0 failed, 0 skipped across 37 files.
- `bun run typecheck`: passed.
- Spec/tasks validators: 0 errors, 0 warnings.
- Fresh real-checkpoint corpus: passed execution with the metrics above.
- The earlier unscoped `bun test` remains non-gating: `.specs/features/laya-system-one-utility/baseline.md:45` records 5,936 passes alongside 286 failures and 90 errors from Playwright loading and unrelated dirty-worktree/runtime failures.

## Discrimination Sensor

The valid sensor run used a detached temporary worktree at `2f5854555`; mutations were discarded and real-tree porcelain matched byte-for-byte before and after.

| Mutation | Target | Result |
| -------- | ------ | ------ |
| Force aggregate `acceptedAccuracy` to `0.0` | `scripts/laya-system-one/qualify.py:75` | KILLED by exact aggregate assertion |
| Disable candidate head-budget predicate | `decision-orchestrator.service.ts:610` | KILLED by expected overflow assertion |
| Restore legacy agent policy precedence | `agent.adapter.ts:77` | KILLED by exact effective-policy assertion |
| Relax all-token English qualification back to the 50% rule | `decision-orchestrator.service.ts:707` | KILLED by `Bitte file tool speichern.` zero-inference assertion |

**Sensor result**: 4/4 killed across isolated scratch runs; no surviving mutants. Real-tree porcelain matched before and after the final sensor.

## Code Quality

| Principle | Status | Note |
| --------- | ------ | ---- |
| Minimum, surgical implementation | PASS | Corrective diff is scoped to report, authority guards, policy resolution, tests and docs. |
| Runtime-owned authorization | PASS | Domain, threshold, cardinality and stale-state checks precede effects. |
| Spec-anchored assertions | PASS | 10/10 numbered ACs have direct assertions. |
| Edge and independent-test coverage | PASS | Browser open-argument, language, cardinality, duplicate-label and concurrency boundaries are covered. |
| Repository validation rules | PASS | Focused tests, typecheck, real runtime, SQLite and dirty-worktree evidence were separated. |

## Ranked Gaps

None.

## Requirement Traceability Recommendation

| Requirement | Verified status |
| ----------- | --------------- |
| LAYU-01..LAYU-10 | Verified at numbered acceptance-criterion level |
| Non-English edge | Verified |
| Browser open-argument independent test | Verified |

## Summary

**Overall**: READY - PASS

The typed Laya checkpoint is useful within the measured boundary: tool routing, closed arguments and subagent routing are authority-qualified; unsafe domains stay fallback/shadow; low-confidence choices fall back; open arguments reach System 2 without invention; candidate overflow and unqualified language fail closed; project Harness policy wins over stale agent policy; and the real browser/SQLite trace proves the full open-argument tool lifecycle. The deliberately strict vocabulary can reject valid English outside the evaluated corpus, but that is a safe fallback and does not violate the authority contract.
