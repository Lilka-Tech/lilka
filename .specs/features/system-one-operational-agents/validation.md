# System One Operational Agents Validation

**Date:** 2026-09-22  
**Spec:** `.specs/features/system-one-operational-agents/spec.md`  
**Diff range:** `658d5c30b^..28b52cfa8`  
**Verifier:** independent sub-agent (author != verifier)  
**Verdict:** PASS

## Outcome

The feature passes. One unchanged persisted Agent, effective policy, authorized capability catalog and local Laya provider complete Jira MCP, bounded filesystem, read-only Git and project-knowledge work through the production conversation path. The same execution records typed decisions, argument provenance, effects and structured results while making zero direct or indirect generative calls.

All 31 acceptance criteria have exact assertion evidence. The mandatory repository check, build, full suite, feature aggregate, Firefox flow and real Laya/live Jira gate pass. A fresh isolated discrimination sensor killed 3/3 high-risk mutations and left the real tree byte-identical.

## Task Completion

| Task range | Status | Evidence |
| --- | --- | --- |
| T1-T10 | PASS | Typed provider contracts, policy, proposals, argument resolution, guards and result schema are implemented and covered below. |
| T11-T20 | PASS | Persistent closed execution, resume, dispatch, inspection and native UI are implemented and covered below. Historical unchecked phase notes are superseded by the final green gates. |
| T21-T25 | PASS | Seeds, deterministic/real gates and traceability were delivered. |
| T26-T37 | PASS | Independent repair tasks closed production dispatch, authority, codec, persistence, transport, UI, catalog and inspection gaps. |
| T32 global reconciliation | PASS | `.specs/features/system-one-operational-agents/final-pass-evidence.md:11` records every mandatory gate green at the current implementation commit. |

## Spec-Anchored Acceptance Criteria

| AC | Spec-defined outcome and exact assertion evidence | Result |
| --- | --- | --- |
| S1OA-01 | Registered provider exposes protocol, kinds, limits, confidence and availability. `test/integration/server/lilka/cognitive-runtime/operational-contract-api.integration.test.ts:13` asserts the exact contract; `test/unit/server/lilka/modules/cognitive-runtime/cognitive-engine-catalog.service.test.ts:72` asserts the known context/confidence contract. | PASS |
| S1OA-02 | Choice preserves named candidates, selected identity, distribution and confidence. `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:105` and `:109` assert exact aliases/result; `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:97` asserts the real normalized choice. | PASS |
| S1OA-03 | Score preserves ordered scale, legend, distribution, expectation and confidence. `test/unit/server/lilka/modules/cognitive-runtime/laya-score-composition.test.ts:35` asserts exact normalized score `71`; `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:102` asserts real score qualification. | PASS |
| S1OA-04 | Noul preserves proposition, probability true and confidence. `test/unit/server/lilka/modules/cognitive-runtime/typed-decision-question.service.test.ts:35` asserts proposition semantics; `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:188` asserts exact probability/confidence; `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:107` asserts the real result. | PASS |
| S1OA-05 | Unsupported kinds reject before inference and identify incompatibility. `test/unit/server/lilka/modules/cognitive-runtime/decision-model-contract.test.ts:48` asserts the exact route diagnostic and `:49` asserts zero inference calls. | PASS |
| S1OA-06 | Malformed, out-of-space or low-authority answers cannot materialize effects. `test/unit/server/lilka/modules/cognitive-runtime/typed-decision-question.service.test.ts:78` asserts abstain/fallback/input dispositions and `:137` asserts identity/kind rejection; `test/unit/server/lilka/modules/messages/domain/services/closed-composition-fallback.test.ts:111` asserts permitted fallback versus denied effects. | PASS |
| S1OA-07 | Current authorized catalogs dynamically produce executable actions without recipes. `test/integration/server/lilka/cognitive-runtime/operational-catalog.integration.test.ts:21` asserts all seven capability kinds and `:30` asserts denied kinds disappear; `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:57` asserts actual MCP helper-to-read execution. | PASS |
| S1OA-08 | Helper observation materializes a subsequent authorized action. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:152` asserts the two-effect argument flow and `:153` asserts `prior_result` provenance. | PASS |
| S1OA-09 | Every resolved argument records value, source and provenance. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:27` asserts all nine provenance tuples; `test/unit/server/lilka/modules/cognitive-runtime/closed-argument-resolver.service.test.ts:65` asserts schema-bound provenance. | PASS |
| S1OA-10 | Missing input persists a typed form and resumes the same run exactly once. `test/integration/server/lilka/cognitive-runtime/closed-public-resume.integration.test.ts:29` asserts invalid input leaves version unchanged, `:37` asserts one concurrent winner and `:40` asserts completed effects; `test/e2e/lilka/chat/closed-operational.e2e.test.ts:35` asserts the same run ID. | PASS |
| S1OA-11 | System 1 Only performs zero direct and indirect generation. `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:84` asserts empty model/AI/generation paths; `test/integration/server/lilka/cognitive-runtime/production-compositions.integration.test.ts:229` asserts no model requests; `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:133` asserts all real generation channels remain empty. | PASS |
| S1OA-12 | Live identity, schema, permission, arguments and confirmation are revalidated before effects. `test/unit/server/lilka/modules/cognitive-runtime/capability-effect-guard.service.test.ts:66` asserts revoked/schema errors, `:82` forbidden source, `:91` invalid arguments and `:100` confirmation; `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:241` asserts live revocation yields no effect. | PASS |
| S1OA-13 | Tool results become structured observations with source, args, result/error and evidence. `test/unit/server/lilka/modules/cognitive-runtime/closed-agent-executor.service.test.ts:56` asserts successful observation shape and `:201` asserts failed observation/evidence. | PASS |
| S1OA-14 | DONE returns accumulated structured conclusions/results. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:213` asserts completed persisted native output; `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:62` asserts all four operational results. | PASS |
| S1OA-15 | Budgets, timeout, cancellation and no-progress stop safely without repeating effects. `test/unit/server/lilka/modules/cognitive-runtime/closed-agent-executor.service.test.ts:149` asserts budget reasons and `:181` timeout/cancel; `test/integration/server/lilka/cognitive-runtime/closed-public-resume.integration.test.ts:37` asserts atomic claim and `:48` asserts replay rejection. | PASS |
| S1OA-16 | Explicit Agent routes win; project restrictions only tighten. `test/unit/server/shared/cognitive/effective-cognitive-policy.test.ts:31` asserts exact engine, `:17` persistent deny-all and `:61` tightened filters/limits; `test/unit/server/lilka/modules/agents/domain/use-cases/agent-policy-persistence.test.ts:28` asserts policy survives persistence. | PASS |
| S1OA-17 | Disabled/empty project defaults do not erase explicit routes. `test/unit/server/shared/cognitive/effective-cognitive-policy.test.ts:42` asserts both disabled and empty defaults retain the Agent engine. | PASS |
| S1OA-18 | Editor/inspection exposes controller, engine, kind, fallback, source, scope, argument coverage, limits and status. `test/unit/client/lilka/features/projects/agent-runtime-editor.dom.test.tsx:197` asserts the visible fields; `test/integration/server/lilka/cognitive-runtime/production-compositions.integration.test.ts:68` asserts live resolved arguments for every decision operation. | PASS |
| S1OA-19 | Operation inspection exposes redacted exact request, normalized response and materialization. `test/integration/server/lilka/cognitive-runtime/production-compositions.integration.test.ts:85` asserts exact tool materialization, `:98` exact argument mappings and `:117` preview/wire parity; fresh sensor M1 killed removal of this mapping. | PASS |
| S1OA-20 | Invalid configuration identifies the exact operation and blocks save/execution. `test/unit/server/lilka/modules/agents/inbound/routers/agent.router.test.ts:70` asserts exact rejection and unchanged stored state; `test/unit/server/lilka/modules/cognitive-runtime/closed-agent-executor.service.test.ts:94` asserts unbounded-loop rejection before effects. | PASS |
| S1OA-21 | Catalog changes immediately refresh authority/compatibility. `test/integration/server/lilka/cognitive-runtime/operational-catalog.integration.test.ts:30` asserts denied-kind removal; `test/unit/server/lilka/modules/cognitive-runtime/capability-proposal-builder.service.test.ts:101` asserts changed hash, remaining identity and deterministic MCP diagnostic. | PASS |
| S1OA-22 | Chat renders every typed outcome natively and leaves raw data optional. `test/unit/client/lilka/components/agent-msg/operational-result.dom.test.tsx:186` asserts choice/score/noul/proposal/tool/input/partial/recovery blocks; `test/e2e/lilka/chat/closed-operational.e2e.test.ts:25` asserts real form/resume/result/reload. | PASS |
| S1OA-23 | Collections render declared safe fields with raw fallback. `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:66` asserts table/header/rows and excluded undeclared data; `test/unit/server/lilka/modules/messages/domain/services/operational-collection.test.ts:13` asserts table/list/card projections and `:26` raw fallback. | PASS |
| S1OA-24 | Failures show exact operation/reason, partial result and recovery instead of generic generation error. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:50` exercises revoked/provider/tool failures and `:60` asserts exact failed operation/capability/partial result/retry; `test/unit/server/lilka/modules/cognitive-runtime/closed-agent-executor.service.test.ts:108` asserts typed provider error. | PASS |
| S1OA-25 | Activity preserves ordered engine/kind/measures/provenance/fallback/effect/duration. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:120` asserts identity and `:158` order; `test/integration/server/lilka/cognitive-runtime/production-compositions.integration.test.ts:233` asserts mixed engine/fallback order; `test/unit/client/lilka/features/console/views/AgentsView/runs-tab-closed-runtime.dom.test.tsx:112` asserts visible trace order. | PASS |
| S1OA-26 | Four real scenarios use one unchanged Agent/project/policy/catalog/provider. `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:118` asserts four completed runs and `:119`/`:120` assert one policy and capability hash. | PASS |
| S1OA-27 | Authorized current-user Jira MCP read returns structured tickets. `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:122` asserts an `ECD` issue, exact integration/tool and persisted output; `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:66` asserts native ticket table. | PASS |
| S1OA-28 | Same Agent finds a named folder inside the allowed boundary. `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:76` asserts the nested target and no outside symlink; `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:128` asserts the real path. | PASS |
| S1OA-29 | Same Agent inspects Git read-only without mutation. `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:78` asserts changed path and identical porcelain; `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:129` asserts `tracked.txt` and unchanged before/after state. | PASS |
| S1OA-30 | Same Agent retrieves relevant project guidance and excludes distractors. `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:80` asserts source and port while excluding `Bananas`; `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:131` asserts the same against persisted knowledge. | PASS |
| S1OA-31 | Every scenario trace proves capability, typed decision, provenance, effects, result and zero generation. `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:52` asserts DONE/wire/engine/MCP/effects and `:84` zero generation; `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:118` through `:136` assert all real transport proofs. | PASS |

**Spec-anchored status:** 31/31 PASS; 0 uncovered criteria; 0 spec-precision gaps. Payload/conjunction assertions verify exact values and states, not merely call occurrence.

## Edge Cases

- PASS: untrusted prompt/tool text cannot expand authority (`test/unit/server/lilka/modules/cognitive-runtime/capability-proposal-builder.service.test.ts:82`).
- PASS: permission/schema changes after inference prevent effects (`test/unit/server/lilka/modules/cognitive-runtime/capability-effect-guard.service.test.ts:66`).
- PASS: missing confirmation suspends/rejects by saved policy (`test/unit/server/lilka/modules/cognitive-runtime/capability-effect-guard.service.test.ts:100`).
- PASS: empty authorized catalog returns typed abstention (`test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:272`).
- PASS: batched answers retain question identity/kind (`test/unit/server/lilka/modules/cognitive-runtime/typed-decision-question.service.test.ts:137`).
- PASS: oversized catalogs reduce deterministically and record the reduction (`test/unit/server/lilka/modules/cognitive-runtime/capability-proposal-builder.service.test.ts:74`).

## Fresh Independent Discrimination Sensor

The verifier captured a clean real-tree baseline, created detached worktree `/tmp/lilka-s1oa-final-verifier.METm1R/tree`, applied each fault alone, restored it, reran the baseline and removed the scratch. Real-tree porcelain before/after is 0 bytes with SHA-256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`.

| Mutation | File:line | Behavior fault | Result |
| --- | --- | --- | --- |
| M1 | `src/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service.ts:167` | Replace exact operation materialization with an empty mapping. | KILLED: exact `tool_choice -> tool:record_status` assertion failed; 1 pass/1 fail. |
| M2 | `src/server/lilka/cognitive-runtime/application/services/closed-agent-executor.service.ts:253` | Bypass the direct/indirect generative-invocation stop. | KILLED: exact `generative_invocation_forbidden` outcome failed; 7 pass/1 fail. |
| M3 | `src/server/shared/cognitive/effective-cognitive-policy.ts:131` | Discard explicit `denyAll` during repeated policy resolution. | KILLED: unauthorized `read` tool became visible; 4 pass/1 fail. |

Baseline and restored focused sensor gate: 15 pass, 0 fail, 375 assertions across 3 files. Sensor result: **3 injected, 3 killed, 0 survived - PASS**. Logs: `/tmp/s1oa-verifier-sensor-baseline.log`, `/tmp/s1oa-verifier-mutant-1.log`, `/tmp/s1oa-verifier-mutant-2.log`, `/tmp/s1oa-verifier-mutant-3.log`, `/tmp/s1oa-verifier-sensor-restored.log`.

## Mandatory Gates

| Gate | Result | Evidence |
| --- | --- | --- |
| Repository check | PASS | `bun run check`; runtime policy, TypeScript, Biome quality baseline, Knip, dependency-cruiser with 0 violations, React Doctor 100, NestJS Doctor 94 and Fallow 66.9. `/tmp/s1oa-final-check.log`. |
| Build | PASS | `bun run build`; client, website and server bundles. `/tmp/s1oa-final-build.log`. |
| Full repository suite | PASS | `LILKA_TEST_RUN_MUTATION=false bun run test`; **1253/1253 batches passed**. Mutation was intentionally handled by the independent sensor. `/tmp/s1oa-final-full.log`. |
| Feature aggregate | PASS | **1153 pass, 18 existing opt-in skips, 0 fail, 4277 assertions, 152 files**. `/tmp/s1oa-final-aggregate.log`. |
| Browser | PASS | `bun run test:e2e:strategies`; **6/6 Firefox tests** including wide/narrow operational suspend-resume-reload. `/tmp/s1oa-final-firefox.log`. |
| Real provider | PASS | Local Laya plus one authorized live Jira GET; **1 pass, 21 assertions**, four DONE results. `/tmp/s1oa-final-real.log`; exact assertions at `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts:97` and `:118`. |
| Fresh verifier sensor | PASS | **15/15 baseline/restored**, **3/3 mutants killed**, real tree unchanged. |

The 18 feature-aggregate skips are pre-existing opt-in tests for additional LM Studio/ACP/ai-memory/persisted-Agent environments and one platform-gated ACP sandbox. The mandatory real Laya operational gate ran separately and passed. No test was deleted, skipped or weakened to obtain the final result. The pre-feature individual-test count was not captured, so no unsupported global delta is claimed; the stable full manifest contains 1253 batches.

## Code Quality

| Principle | Result |
| --- | --- |
| Requested scope only; no task-specific Jira recipe | PASS |
| Shared production runtime, authority and transports reused | PASS |
| Laya remains a registered custom decision provider/model | PASS |
| Runtime owns permissions, schemas, confirmations and effects | PASS |
| Exact spec outcomes asserted at domain, integration, browser and real-provider layers | PASS |
| No unclaimed feature tests or weakened assertions found | PASS |
| Project quality/testing guidelines followed (`AGENTS.md`, TLC validation protocol and repository gates) | PASS |

## Real External Boundary

The real test opened a nonce-bound relay before the external request. Access Broker executed one bounded `atlassian-dgo-jira/jira_get` query for at most five unresolved `ECD` keys assigned to the authenticated user. Only issue keys entered the still-running test. No comment, transition, issue mutation, credential disclosure or other external write occurred.

## Requirement Traceability Update

All requirements `S1OA-01` through `S1OA-31` move from Implemented/Complete pending verification to **Verified**. All feature success criteria are satisfied by the exact AC table and mandatory gate evidence above.

## Final Verdict

**PASS.** No surviving mutant, failed or uncovered acceptance criterion, spec-precision gap, mandatory-gate failure or test-integrity regression remains. A clean PASS adds no new lesson.

---

## Regression Closure Re-verification (S1OA-32 through S1OA-37)

**Date:** 2026-09-22  
**Diff range:** `461487439^..496a04e98`  
**Verifier:** fresh independent TLC sub-agent (author != verifier)  
**Scope:** only the production-harness and presentation regression closure added by T38-T40  
**Verdict:** FAIL

### Outcome

The advisor materialization, live-grant revalidation, empty-authority diagnosis, truthful engine summary and concise empty-state rendering all have exact passing unit evidence. Commit `496a04e98` corrected the nested coverage-entry assertions, but the required focused aggregate is still not green: its downstream `tool_choice` materialization assertion still expects only the runtime tool, while `System 1 First` now correctly exposes the advisor candidate as well. The gate reports **19 pass, 1 fail, 398 assertions**, so validation stops before the mandatory discrimination sensor. This was the third allowed fix/reverify cycle; the TLC guardrail requires escalation rather than another automatic retry.

### Task Completion

| Task | Status | Notes |
| --- | --- | --- |
| T38 | PASS | Advisor is schema-bound, selected with the exact user prompt and revalidated before execution. |
| T39 | PASS | Empty authority stops before decision inference and persists catalog/engine/recovery facts honestly. |
| T40 | FAIL | DOM behavior and capability coverage pass, but production-composition inspection still omits the advisor from the expected `tool_choice` materialization. |

### Spec-Anchored Acceptance Criteria

| AC | Spec-defined outcome and exact assertion evidence | Result |
| --- | --- | --- |
| S1OA-32 | A granted advisor is executable and schema-bound, and a revoked grant blocks execution. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:18` asserts the exact advisor ID and prompt; `:30` asserts zero effects after revocation; `:33` asserts `capability_missing`. | PASS |
| S1OA-33 | A `System 1 First` open-text request completes by consuming the advisor result. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:17` asserts `completed`; `:20`-`:23` assert the persisted observation contains `text: 'B'` and the advisor identity. | PASS |
| S1OA-34 | Empty authority produces `no_authorized_capabilities`, zero decision requests/effects and non-retry recovery. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:296`-`:303` assert empty effects, empty requests, the stop reason and `recoverableAction.kind === 'none'`. | PASS |
| S1OA-35 | A configured but unused engine is persisted as not invoked. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:300` asserts exactly `{ kind: 'decision', provider: 'not_invoked' }`; `test/unit/client/lilka/components/agent-msg/operational-result.dom.test.tsx:275` asserts the localized header. | PASS |
| S1OA-36 | An incomplete empty result shows one explanation and no duplicate empty arrays. `test/unit/client/lilka/components/agent-msg/operational-result.dom.test.tsx:276`-`:279` assert the explanation, non-retry recovery and absence of `<pre>[]</pre>`. | PASS |
| S1OA-37 | The first empty step records proposal count and terminal diagnosis. `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:298` asserts the exact single catalog trace with `proposalCount: 0` and `outcome: 'no_authorized_capabilities'`. | PASS |

**Spec-anchored status:** 6/6 acceptance criteria have exact outcome evidence; 0 spec-precision gaps. Feature completion remains blocked by the failed integration gate.

### Mandatory Gate Evidence

| Gate | Result | Evidence |
| --- | --- | --- |
| Focused closure tests | FAIL | Fresh clean detached worktree at `496a04e98`: `bun run test:bounded -- bun test test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts test/unit/client/lilka/components/agent-msg/operational-result.dom.test.tsx test/integration/server/lilka/cognitive-runtime/production-compositions.integration.test.ts` produced **19 pass, 1 fail, 398 assertions**. `test/integration/server/lilka/cognitive-runtime/production-compositions.integration.test.ts:93` expects only `tool:record_status`, but `System 1 First` additionally materializes `tool:ask_advisor_system_2_only` with `openArgumentNames: ['question']`. Log: `/tmp/s1oa-regression-last-focused.log`. |
| TypeScript | PASS | `bunx tsc --noEmit --pretty false` completed with exit 0 in the clean detached worktree. The bounded wrapper was separately killed at its 2 GiB RSS ceiling and is treated as an environmental runner limit, not type evidence. |
| Production build | PASS | `bun run build` completed with exit 0 in the clean detached worktree; only the existing large-chunk warning was emitted. Log: `/tmp/s1oa-regression-build.log`. |

### Discrimination Sensor

Not run. The TLC protocol requires a green gate before fault injection; the focused integration gate failed first. The isolated worktree was removed. The shared checkout changed concurrently because the implementer committed a fixture correction during verification; no verifier mutation escaped the scratch worktree.

### Ranked Gap and Fix Task

1. **Gate-blocking stale materialization expectation** — update `test/integration/server/lilka/cognitive-runtime/production-compositions.integration.test.ts:93` so `system1First` expects both the existing `tool:record_status` materialization and the advisor candidate `tool:ask_advisor_system_2_only` with `openArgumentNames: ['question']`. This is a test reconciliation for the specified advisor proposal, not an implementation rollback. The third fix/reverify cycle has been exhausted, so the next action requires explicit human direction under the TLC guardrail.

### Regression Closure Verdict

**FAIL.** The six new acceptance criteria are behaviorally covered, but T40 cannot be verified until the production-composition gate passes and the discrimination sensor is run afterward. Three fix/reverify cycles were attempted; automatic iteration stops here.

### Post-Verifier Maintainer Evidence

After the verifier exhausted the three-cycle guardrail, commits through `f2623e19b` reconciled the remaining inspection expectations with both seeded First strategies: `System 1 First` exposes its System 2 advisor and `System 2 First` exposes its System 1 advisor. A clean detached checkout then ran the same focused aggregate with **20 pass, 0 fail, 516 assertions**. This removes the reported integration failure, but it does not replace independent verification: the discrimination sensor was not run, so the formal regression-closure verdict above remains **FAIL** until a new human-authorized verification cycle is started.
