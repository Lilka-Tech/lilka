# T7 local Jev protocol and persisted runtime: PASS

This records the initial T7 gate. The expanded T7 gate reached 120 tests/423 assertions; final T10/T11 coverage and global acceptance are recorded in `global-checks.md` and `validation.md`. Assertion locations below reference the final source.

The local harness runs the actual Jev HTTP adapter, actual LM Studio/OpenAI-compatible provider and AI SDK loop, actual cognitive coordinator/registry, full conversation generation use case, Agent create/query/update and SQLite message repositories. The tool boundary exposes a typed fixture action whose effect is a real temporary JSON file. There are no external credentials or benchmark requests.

## Confirmed regressions fixed

1. **System 2 First repeated the coprocessor-selected tool on every SDK step.** The local generative server honors forced tool choice, revealing repeated effects until the 1000-step/RSS guard. `AiAdapter` now marks only its cognitive selection as `initialToolChoiceOnly`; `AiStreamMapper.prepareStep` releases that forced choice after step zero. Explicit caller constraints remain persistent. Assertion evidence: `test/unit/server/lilka/modules/messages/outbound/mappers/ai-stream-cognitive-choice.test.ts:98` expects forced/auto; `:106` expects caller forced/forced; `:117` and `:126` cover compacted-stream restarts; `test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts:25` expects exactly one effect for every strategy. Initial failure log was overwritten by final green run; reproduction was observed and reported before fix, but no preserved duplicate-effects trace is claimed.
2. **System 1 fallback advertised revoked tools and old schemas.** Effect validation blocked execution, but the actual provider request still used the original declarations. `cognitive-execution-model` now filters the current runtime tool set and rebuilds schemas immediately before provider I/O. Preserved failing unit log: `/tmp/lilka-global-checks/jev-stale-before.log`. Passing assertions: `test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-execution-model.test.ts:679` expects no tools; `:712` expects current `const:false`; `test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts:94` expects no effect and `:98` expects no advertised tools.

An initial open-content duplicate was a fixture defect: the preceding scenario's HTTP handler threw while reading absent artifacts, leaving its stream running. Corrected the fixture; no production duplicate bug is attributed to that observation.

## Gates executed

- `bun run test:bounded -- bun test test/unit/server/lilka/modules/messages/outbound/mappers/ai-stream-cognitive-choice.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-execution-model.test.ts test/unit/server/lilka/modules/messages/outbound/adapters/ai.adapter.test.ts`: **55 pass, 0 fail, 213 assertions** (`jev-unit.log`).
- `bun run test:bounded -- bun test test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts test/unit/server/lilka/modules/messages/outbound/mappers/ai-stream.mapper.test.ts`: **26 pass, 0 fail, 60 assertions** (`jev-regression.log`).
- `bun run test:bounded -- bun test test/integration/server/lilka/cognitive-runtime/jev-http.integration.test.ts`: **8 pass, 0 fail, 23 assertions** (`jev-integration.log`).
- `bun run test:bounded -- bun test test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts`: **8 pass, 0 fail, 53 assertions** (`jev-e2e.log`).
- `bun run test:bounded -- bun test/e2e/lilka/cognitive-runtime/smoke.ts`: **3 strategies PASS on the SAME stored Agent** (`jev-smoke.log`). Observed Jev/generative request counts: S2Only=0/2, S1First=4/0, S2First=2/2; exactly one typed tool effect and completed stored assistant per strategy.
- `bun run test:bounded -- bunx tsc --noEmit --pretty false`: PASS (`jev-typecheck.log`).
- `bunx biome check --config-path src/infrastructure/repo/biome.json` over ten modified/new TypeScript files: PASS, no fixes (`jev-biome.log`).

Total unique test cases in the executed listed suites: **97 passed, 349 assertions**, plus the three-strategy smoke. No assertion weakening, skips or deleted tests. T7 was committed in `85326de21`; later isolation and literal-goal coverage were committed in T10.

## Acceptance evidence and reverse mapping

| AC/outcome | Located assertion and expected result | Adequacy |
|---|---|---|
| CRP-24 actual request protocol/state/fan-out | `test/integration/server/lilka/cognitive-runtime/jev-http.integration.test.ts:46` `expect(stub.requests[0].state).toEqual(state)`; `:47` speculative parent metadata; `:55` only accepted parent selection | Pass |
| CRP-24 typed JSON values | Same file `:79` `expect(result.closedArgs).toEqual({ enabled: true, count: 2, empty: null })` | Pass |
| CRP-24 HTTP/malformed/deadline | Same file `:91` rejects exact `jev_http_503`, `jev_malformed_response`, `jev_timeout`; `:97` actual arrival recorded | Pass |
| CRP-24 cancellation | Same file `:107` rejects `decision_aborted` after server arrival; `:113` one arrival | Pass |
| CRP-24 confidence/network isolation | Same file `:119` confidence=0.15; `:125` accidental external request rejected | Pass |
| CRP-25 stored configuration/effects/all strategies | `test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts:22` exact stored strategy; `:24` typed file; `:26` persisted correlated effect output; `:36` completed lifecycle | Pass |
| CRP-25 closed S1 zero S2 / other strategies model-owned loop | Same file `:39` zero model requests; `:42` two requests; `:44` S2Only has no Jev | Pass |
| CRP-25 S2 content -> S1 control | Same file `:55` expected generated note; `:61` one generation; `:66` subsequent S1 state contains result; `:69` correlated call/result IDs | Pass |
| CRP-25 safe failure fallback | Same file `:81` exact final persisted answer; `:83` exactly typed effect for 503, low confidence and timeout cases | Pass |
| CRP-25 current permissions | Same file `:94` null effect; `:96` no tool result; `:98` no advertised revoked tools | Pass |
| CRP-25 same Agent interchangeability | `test/e2e/lilka/cognitive-runtime/smoke.ts:12` `equal(result.storedAgent.id, agentId)`, `:13` exact stored strategy, `:15` one effect | Pass |
| CRP-27 regressions bounded and repeatable | README commands + two production regression unit cases plus E2E outcomes above | Pass |

Each new unit test maps to CRP-09/24/25 permission and initial-choice outcomes; each new integration case maps to CRP-24; each persisted scenario maps to CRP-25. Fixtures are shared between E2E and smoke. Outcomes are asserted on request payloads, actual filesystem effects and DB rows, beyond spy counts. Repository conventions followed: `test/fixtures`, isolated Bun tests, shared SQLite entity helper, bounded commands. No speculative tests beyond the approved scope.

## Files for T7 commit

- `test/fixtures/cognitive-runtime/README.md`
- `test/fixtures/cognitive-runtime/jev-http-stub.ts`
- `test/fixtures/cognitive-runtime/persisted-runtime-harness.ts`
- `test/integration/server/lilka/cognitive-runtime/jev-http.integration.test.ts`
- `test/e2e/lilka/cognitive-runtime/strategies.e2e.test.ts`
- `test/e2e/lilka/cognitive-runtime/smoke.ts`
- `test/unit/server/lilka/modules/messages/outbound/mappers/ai-stream-cognitive-choice.test.ts`
- `test/unit/server/lilka/modules/messages/outbound/adapters/cognitive-execution-model.test.ts`
- `src/server/lilka/messages/outbound/adapters/cognitive-execution-model.ts`
- `src/server/lilka/messages/outbound/mappers/ai-stream.mapper.ts`
- Three `initialToolChoiceOnly` additions in `src/server/lilka/messages/outbound/adapters/ai.adapter.ts` (same file also has root's separate project memory fix).

New manifest test entries: the integration, E2E, and mapper unit test paths above. `smoke.ts` is a separate executable smoke, not a `.test.ts` file.

Future external validation: real Jev quality/latency and actual service compatibility remain outside this offline proof. Browser/layout proof is owned by the independent Cursor/Kiro agent.
