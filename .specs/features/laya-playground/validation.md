# Laya Playground Validation

**Verdict**: FAIL ❌
**Date**: 2026-09-21
**Spec**: `.specs/features/laya-playground/spec.md`
**Diff range**: `7e2a7e1d8f07d5f64694319d9a5bd6f365f3500d..c83527a91`
**Verifier**: independent sub-agent (author != verifier)

## Validation: FAIL ❌

The product flow now works end to end. Firefox exercised the real Console surface and sidecar: examples populate without auto-submit, inference displays selected candidate, confidence, probabilities, duration and matching raw JSON, duplicate IDs are rejected on the field, and a simulated request failure preserves form state and shows an error. Runtime tests prove concurrent-start serialization, loopback binding, owned stop, shutdown cleanup, missing-checkpoint protection, external ownership, occupied-port protection, the canonical payload, and exact endpoint.

Final PASS remains blocked because the repository quality gate reports four new feature-specific violations, and the missing-Python half of the dependency criterion has no executable assertion. Unrelated dirty-worktree violations are context only and are not attributed to Laya.

## Task Completion

| Task | Status | Notes |
| --- | --- | --- |
| Runtime supervisor and router | ⚠️ Partial | Runtime behavior passes; missing Python runtime has implementation but no independent test. |
| Structured playground UI | ✅ Done | Real Firefox validation passed against the sidecar and a simulated failure. |
| Documentation and navigation | ✅ Done | Console location and ownership model are wired and documented. |
| Repository quality gate | ❌ Blocked | The ratchet reports four feature-specific additions. |

## Spec-Anchored Acceptance Criteria

| Criterion | Spec-defined outcome | `file:line` + assertion/evidence | Result |
| --- | --- | --- | --- |
| Runtime status is shown on open | Health, endpoint, checkpoint and ownership visible | Firefox rendered `src/client/lilka/features/console/views/SettingsView/tabs/LayaPlaygroundTab.tsx:105`; external state asserted at `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:75` | ✅ PASS |
| Stopped runtime starts one owned loopback sidecar | One child, `lilka` ownership, loopback bind | `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:43` asserts ownership/PID, line 45 one spawn, line 46 exact bind arguments | ✅ PASS |
| Healthy external sidecar cannot be stopped | `external` and stop unavailable | `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:75` asserts `canStop: false`; line 76 preserves external state; Firefox showed no Stop button | ✅ PASS |
| Owned stop terminates only Lilka's child | Child terminates and status is stopped | `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:47` asserts stopped state for the tracked child | ✅ PASS |
| Missing checkpoint or Python is actionable without spawn | Both failures return path-specific errors and zero spawns | `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:68` asserts missing checkpoint and line 69 zero spawn; Python path at `src/server/lilka/cognitive-runtime/application/services/laya-runtime.service.ts:142` is not asserted | ❌ GAP |
| Valid form sends canonical payload and shows structured result plus raw JSON | Candidate, confidence, probabilities, duration and raw JSON agree | Payload asserted at `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:110`; Firefox rendered matching real values through `src/client/lilka/features/console/views/SettingsView/tabs/LayaPlaygroundTab.tsx:217` | ✅ PASS |
| Example fills valid form without sending | Complete update; no automatic result | Firefox clicked Safety example and observed expected fields with zero results before submit; handler at `src/client/lilka/features/console/views/SettingsView/tabs/LayaPlaygroundTab.tsx:72` | ✅ PASS |
| Duplicate candidate IDs fail before inference with field error | Invalid field identified; submit blocked | Schema rejection at `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:129`; Firefox observed `aria-invalid=true`, field error and disabled Run at `src/client/lilka/features/console/views/SettingsView/tabs/LayaPlaygroundTab.tsx:166` | ✅ PASS |
| Sidecar failure preserves form and shows failure | Values remain; failure visible | Firefox intercepted HTTP 500, observed unchanged state and visible error at `src/client/lilka/features/console/views/SettingsView/tabs/LayaPlaygroundTab.tsx:216` | ✅ PASS |
| Requests remain loopback-only | Spawn bind and inference URL are loopback | Bind asserted at `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:46`; exact URL at line 122 | ✅ PASS |

**Status**: 9/10 criteria have complete executable evidence. The only acceptance-evidence gap is missing Python runtime.

## Edge Cases

- [x] Fewer than two candidates rejected at `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:138`.
- [x] Occupied non-Laya endpoint unhealthy and cannot start at `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:86`.
- [x] Application shutdown terminates owned child at `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:49`.
- [x] Concurrent start creates one child at `test/unit/server/lilka/cognitive-runtime/laya-runtime.service.test.ts:42` and line 45.

## Interactive Runtime Validation

| Test | Outcome | Evidence |
| --- | --- | --- |
| Open Console > Integrations > Laya | ✅ Pass | Firefox rendered healthy/external, endpoint and checkpoint. |
| Load Safety example | ✅ Pass | Expected state and question populated; no result before submit. |
| Real sidecar inference | ✅ Pass | `inspect`, numeric confidence, three probabilities, duration and raw JSON matched. |
| Duplicate candidate ID | ✅ Pass | Candidate 2 invalid, field error visible and Run disabled. |
| Rejected request | ✅ Pass | Intercepted HTTP 500 preserved state and displayed an error. |

Live `/health` returned `status: ok`, `engine: laya`, checkpoint `laya-typed-decisions-mlx`, and the expected LM Studio path.

## Discrimination Sensor

| Mutation | File:line | Description | Killed? |
| --- | --- | --- | --- |
| 1 | `src/server/lilka/cognitive-runtime/application/services/laya-runtime.service.ts:94` | Disabled reuse of `startPromise`, allowing concurrent starts | ✅ Killed: spawn count became 2 |

**Sensor depth**: lightweight
**Isolation**: detached worktree removed; real-tree porcelain matched the baseline.
**Sensor outcome**: 1/1 killed, PASS ✅.

## Gate Check

- **Focused test**: 6 passed, 0 failed, 0 skipped, 17 assertions.
- **Typecheck**: PASS.
- **Changed-file Biome**: exit 0 with one informational suggestion; no error or warning.
- **Repository gate**: FAIL.
- **Feature-specific additions**:
  - `src/client/lilka/features/console/views/SettingsView/tabs/LayaPlaygroundTab.tsx|LayaPlaygroundTab|high|all`
  - `src/server/lilka/cognitive-runtime/application/services/laya-runtime.service.ts|constructor|high|crap`
  - `src/server/lilka/cognitive-runtime/application/services/laya-runtime.service.ts|correctness/no-async-without-await|warning`
  - `src/server/lilka/cognitive-runtime/application/services/laya-runtime.service.ts|status|moderate|cognitive_crap`
- **Unrelated entries**: website tours, Lilka Free, free-model-pool, free-setup, providers and module exports. They do not change the Laya product result.

## Code Quality

| Principle | Status |
| --- | --- |
| Minimum code | ❌ Ratchet flags new Laya complexity. |
| Surgical changes | ✅ Corrective commit changes only playground and focused tests. |
| No scope creep | ✅ No persistence, remote access or chat-provider registration. |
| Matches patterns | ✅ Console, tRPC and runtime patterns are consistent. |
| Spec outcomes | ⚠️ 9/10 complete; missing Python needs exact assertion. |
| Per-layer coverage | ✅ Browser covers UI happy/error/validation; unit tests cover runtime except missing Python. |
| Guidelines | ✅ `.agents/skills/tlc-spec-driven/references/coding-principles.md` applied. |

## Ranked Fix Plan

1. Add the missing-Python sibling test and assert its actionable error plus zero spawn.
2. Refactor the playground and runtime service until the four feature-specific quality-ratchet entries disappear. Do not change the baseline to accept them.
3. Re-run focused tests, `bun run check`, and independent verification.

## Requirement Traceability Update

| Requirement | Spec status | Independent status |
| --- | --- | --- |
| LPLAY-01 Runtime status | Verified | ✅ Verified |
| LPLAY-02 Owned start | Verified | ⚠️ Missing Python evidence |
| LPLAY-03 Safe stop | Verified | ✅ Verified |
| LPLAY-04 Structured inference | Verified | ✅ Verified |
| LPLAY-05 Form validation | Verified | ✅ Verified |
| LPLAY-06 Loopback boundary | Verified | ✅ Verified |
