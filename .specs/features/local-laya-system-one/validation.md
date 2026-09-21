# Local Laya System One Validation

**Date**: 2026-09-21
**Spec**: `.specs/features/local-laya-system-one/spec.md`
**Diff range**: `3a86a007e^..3523c10d6`
**Verifier**: independent sub-agent (author != verifier)
**Verdict**: PASS

## Task Completion

| Task | Status | Notes |
| ---- | ------ | ----- |
| Local sidecar | Verified | HTTP contract, validation, health metadata, and loopback default passed focused tests. |
| Lilka integration | Verified | Catalog resolution, credential-free transport, provenance, safety boundary, timeout, and fallback behavior passed. |
| Real runtime and UI smoke | Verified | Live health plus persisted conversation trace identified Laya for memory and tool-routing decisions; the browser run exposed the decision activity. |

## Spec-Anchored Acceptance Criteria

| Requirement | Spec-defined outcome | Evidence and assertion | Result |
| ----------- | -------------------- | ---------------------- | ------ |
| LAYA-01 | One typed answer per question with selected choice and probabilities | `test/unit/scripts/laya-system-one-server.test.py:84` asserts HTTP `200`; lines `85-87` assert choice `investigate`, the exact probability map, and measured duration. | PASS |
| LAYA-02 | Invalid questions return machine-readable HTTP `400` | `test/unit/scripts/laya-system-one-server.test.py:89-93` asserts `400`, `error=invalid_request`, and the precise validation message. | PASS |
| LAYA-03 | Loopback binding and checkpoint-identifying health response | `test/unit/scripts/laya-system-one-server.test.py:58-62` asserts the exact health object; `scripts/laya-system-one/server.py:71-72` constrains the host to `127.0.0.1` or `localhost`. A live `curl http://127.0.0.1:1235/health` returned engine `laya` and the downloaded checkpoint path. | PASS |
| LAYA-04 | Catalog exposes `Laya (local MLX)` as backend `laya` without an API key | `src/server/lilka/cognitive-runtime/outbound/seed/decision-models.seed.ts:70-81` seeds the exact catalog record without a provider; `test/unit/server/lilka/modules/cognitive-runtime/cognitive-engine-registry.test.ts:64-84` asserts the backend, absent credential, adapter, and loopback config. The live SQLite catalog contains the same row. | PASS |
| LAYA-05 | Lilka calls loopback endpoint and persists provider `laya` | `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:109-133` asserts the URL, absence of authorization, result backend, and operational provider/model. Live trace `55b213ed-02b0-470c-b66a-ff6b63f990ac`, events `5` and `13`, persisted `backend=laya` and `engine.provider=laya`. | PASS |
| LAYA-06 | Deadline/unavailability is a decision failure and configured fallback semantics remain intact | `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:100-112` and `:260-274` exercise missing credential and timeout failure in the shared adapter; `test/unit/server/lilka/modules/cognitive-runtime/cognitive-policy-orchestrator.test.ts:155-187` asserts fallback only on an allowed trigger, while lines `418-445` assert timeout abort and the configured fallback call sequence. | PASS |
| LAYA-07 | A real conversation exposes Laya decision activity in persistence and browser UI without Jev transport | The live checkpoint health response identifies `/Users/caleul/.lmstudio/models/aac6fef/laya-mlx`; persisted trace `55b213ed-02b0-470c-b66a-ff6b63f990ac` records `Laya (local MLX)` cognitive operations and two `decision.completed` events with backend/provider `laya`. `src/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter.ts:33-51` selects the Laya transport independently of Jev credentials, and lines `101-108` send to that resolved loopback URL. Browser smoke showed the same Laya activity. | PASS |

**Status**: all 7 acceptance criteria match their specified outcomes.

## Discrimination Sensor

| Mutation | File:line | Description | Result |
| -------- | --------- | ----------- | ------ |
| 1 | `src/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter.ts:48` | Replaced the protocol/loopback guard with `false` in a detached temporary worktree. | Killed: the non-loopback rejection test failed because the request resolved instead of throwing. |

**Sensor depth**: lightweight, highest-risk transport boundary
**Result**: 1/1 killed - PASS
**Isolation**: real-tree `git status --porcelain` was byte-for-byte unchanged after the scratch worktree was removed.

## Code Quality

| Principle | Status |
| --------- | ------ |
| Minimum code and no scope creep | PASS |
| Surgical integration through the existing System One adapter | PASS |
| Existing catalog and registry patterns preserved | PASS |
| Assertions target spec-defined values | PASS |
| Domain fallback and validation coverage retained | PASS |
| Every new focused test maps to an acceptance criterion or edge case | PASS |
| Project guidance followed: `AGENTS.md` and tlc-spec-driven validation contract | PASS |

## Edge Cases

- Candidate IDs outside the runtime-owned set are discarded by `src/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter.ts:185-188`, with broader rejection/fallback assertions in `test/unit/server/lilka/modules/cognitive-runtime/cognitive-policy-orchestrator.test.ts:278-322`.
- Non-loopback Laya endpoints are rejected before fetch by `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:136-149`.
- Conditional speculative answers whose parent was not materialized are discarded by `src/server/lilka/cognitive-runtime/outbound/adapters/jev-decision-model.adapter.ts:174-176` and asserted in `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:199-232`.

## Gate Check

- `python3 test/unit/scripts/laya-system-one-server.test.py -v`: 3 passed, 0 failed, 0 skipped.
- `bun test test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts test/unit/server/lilka/modules/cognitive-runtime/cognitive-engine-registry.test.ts`: 20 passed, 0 failed, 0 skipped, 53 assertions.
- `bun test test/unit/server/lilka/modules/cognitive-runtime/cognitive-policy-orchestrator.test.ts test/unit/server/lilka/modules/cognitive-runtime/decision-validation.test.ts`: 19 passed, 0 failed, 0 skipped, 50 assertions. The second requested path did not exist; Bun ran the matching orchestrator suite.
- `bun run typecheck`: passed (`tsc --noEmit`).
- Focused total: 42 passed, 0 failed, 0 skipped.
- Test count before feature: not recorded; the commits add 5 sidecar/transport/catalog tests, and no tests were deleted.

## Runtime Limitation Observed

The real root checkpoint produced and persisted valid Laya decisions, but the sampled conversation later stopped at the pre-existing closed-action boundary `COGNITIVE_OPERATION_UNSUPPORTED: tool_arguments: open_arguments`. This does not invalidate the integration criteria: the decision service, transport, provenance, persistence, and UI activity all completed before that boundary. It does mean this English base checkpoint should not be presented as reliably completing arbitrary Lilka conversations; quality parity with Jev remains explicitly out of scope.

## Requirement Traceability Update

| Requirement | Previous | New |
| ----------- | -------- | --- |
| LAYA-01 through LAYA-07 | Implemented | Verified |

## Summary

**Overall**: Ready for the requested local experiment.

The local checkpoint is reachable only through the loopback sidecar, Lilka exposes it without a cloud credential, the runtime preserves `laya` provenance, the safety mutation is detected, and real browser-driven execution created persisted Laya decision events. The remaining limitation is model behavior at unsupported open-argument decisions, not an integration defect.
