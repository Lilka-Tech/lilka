# T32 — composition and validation repair

Author evidence, 2026-09-22 UTC. Implementation is ready for independent re-verification; this is **not** a feature acceptance verdict. `validation.md` remains the independent verifier's FAIL report. The global build gate is still open because the full suite and repository check have unrelated residual failures.

## Behavior and cause

The public conversation path now preserves the configured controller and engine order. System 1 Only remains a closed loop, retries only explicitly configured decision engines and cannot generate. System 1 First remains a closed loop; an explicitly permitted escalation calls the configured generative operation through `CognitiveModelRouterService`/`AiPort`, records its output as an observation, then returns control to the closed loop. A model route is never silently converted into a decision provider. System 2 First retains the actual generative loop with closed tool-routing helpers, including declared generative fallback order. System 2 Only retains generation without decision helpers.

Red-first malformed-response tests additionally exposed a fallback-discriminator bug: an `invalid_decision`-only route stopped, while an `error`-only route retried a malformed response. Typed normalization failures now retain their failed-engine trace and use `invalid_decision`; tests prove both the explicitly permitted retry and the denied generic-error retry, including exact effect/non-effect results.

Agent create/update previously discarded explicit cognitive policies, and the DTO returned null. Explicit policies now survive creation, unrelated execution-field edits and reload, while an explicit policy edit is honored. Runtime profile/behavior overrides remain intact. Runtime policy consumers now remove only known inspection metadata before strict policy validation; they do not discard the policy or broaden its authority. The public run records the same effective policy hash returned by the editor API, including generative compositions.

The prior shared-process aggregate's 45 failures had three safe, in-scope causes: a decision-adapter test restored fetch only inside its first describe block, a mapper test permanently replaced the `ai` module, and enriched runtime policy objects were rejected by strict policy consumers. Fetch restoration now applies after every test, the mapper uses restored spies instead of permanent module replacement, and runtime metadata is parsed explicitly. These repairs turn the same cognitive/messages/integration aggregate green; no tests were deleted or skipped to achieve that result.

Feature-owned operational UI text now uses the existing English/Portuguese/Spanish catalogs (41 keys per language). A repeated completed-run invalidation is guarded by run ID. Five empty generator fixtures use an empty delegation to satisfy the existing lint rule without changing emitted chunks or assertions. Feature-owned source/test formatting was reconciled; unrelated Secrets, LilkaFree, website, billing and working-tree changes were not rewritten.

## Exact production evidence and adequacy

Paths are relative to the repository. C = `test/integration/server/lilka/cognitive-runtime/production-compositions.integration.test.ts`; F = `test/unit/server/lilka/modules/messages/domain/services/closed-composition-fallback.test.ts`; P = `test/unit/server/lilka/modules/agents/domain/use-cases/agent-policy-persistence.test.ts`; D = `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts`.

| Requirement / criterion | Assertion evidence | Expected behavior |
| --- | --- | --- |
| Four persisted seed compositions, S1OA-11/16/17/18 | C:90 `expect({ key, status: run?.status, error: run?.error }).toEqual({ key, status: 'completed', error: undefined })`; C:91 exact executor; C:92 run hash equals preview hash | All four run through `MessageRouter` with real Nest/SQLite persistence and the editor's effective policy |
| Actual output and effects, S1OA-08/13/14 | C:95 output contains observed result or actual generated text; C:96 `expect(effects).toEqual([{ enabled: true, count: 2 }])` | Exactly one authorized effect, persisted output, not merely a controller/call-count assertion |
| Exact controller order, S1OA-11/16/25 | C:99 System 1 Only exactly `['decision','decision']`; C:102 System 1 First exactly `['decision','model','decision','decision','decision']`; C:103–105 actual model identity/text/generation trace; C:109 System 2 Only exactly `['model','model']`; C:112 System 2 First exactly `['decision','decision','model','decision','decision','model','model']`; C:113 primary then configured fallback twice | Actual HTTP engine observations preserve controller ownership and ordered fallback; both mixed seeded policies encounter a real transport failure |
| Closed fallback, S1OA-11/14/16/25 | F:33 `expect(calls).toEqual([decision, alternative, decision])`; F:34 exact ordered trace; F:35 exact fallback reason; F:36 exact effect; F:37 zero generation; F:38 exact native result | A failed decision engine retries only the declared alternative, then the next step starts with the configured primary |
| Closed-to-generation escalation, S1OA-14/16/25 | F:81 `expect(calls).toEqual([decision, modelId, decision, decision, decision])`; F:82 exact effect; F:83 requested/completed generative trace; F:87 exact native result with model observation and tool result | Actual cognitive model router executes the declared operation, then closed selection resumes |
| Fallback discriminator and denial, S1OA-06/14/16 | F:111 public status is completed only when `invalid_decision` is configured, otherwise error; F:112 exact retry/no-retry order; F:113 exact effect or empty effect list; F:114 zero generation; F:115 exact invalid-decision fallback trace | Malformed output never borrows authority from a generic-error fallback |
| Persistence, S1OA-16/18 | P:28 created policy equals input; P:31 DTO after unrelated edit equals policy; P:32/33 profile and overrides equal inputs; P:36 edited policy equals new policy | No create/update/DTO policy erasure or replacement of edited policy |
| SQLite persistence, S1OA-16/18 | `test/integration/server/lilka/cognitive-runtime/cognitive-policy-persistence.integration.test.ts`: explicit policy, profile and overrides are asserted after repository reload | The previous v0 null-policy assertion was superseded by AD-021, not retained as a contradictory expectation |
| Broad zero-generation boundary, S1OA-11/31 | D:69/70 model HTTP and AiPort calls empty; D:71/72/73 generation use case and external-loop generate/open have zero calls; D:74 node exec empty; D:75/76 native/Bun spawn restricted to Git; D:77 exact ExecHelper commands; D:84/85 no generation URL and exact fetch allowlist | Four actual production operations cannot hide generation behind a helper, process, model endpoint or external controller |
| Actual transport outcomes, S1OA-26..31 | D asserts exact MCP identity→tickets arguments, ticket result IDs, real target folder/no outside symlink, Git state unchanged, source-backed knowledge and distractor exclusion | One unchanged persisted policy/catalog handles MCP, filesystem, Git and knowledge; not four per-task harnesses |

Reverse mapping: every C assertion covers T32 production composition/parity/effect criteria; every F assertion covers ordered configured fallback/escalation and resulting effects; every P assertion covers explicit policy/profile persistence; D's added spies cover the explicit zero-direct/indirect-generation requirement. Existing native outcome/inspection DOM and Firefox tests cover S1OA-18..25. No speculative behavior or count-only acceptance was substituted for these outcomes. Runtime metadata tests assert retained restrictions as well as successful parsing. The obsolete null-policy test was updated to the approved AD-021 requirement; other old assertions remain.

## Gate results

All commands ran in the shared dirty checkout based on `48fda73b9`; unrelated changes are therefore present in repository-wide results. The manifest was regenerated before these gates: 1351 files, 1250 batches. Its six added entries are feature tests from T26/T28/T29/T32, not new test exclusions or altered runner tiers.

| Gate | Command / scope | Result |
| --- | --- | --- |
| Focused | `bun run test:bounded -- bun test` with C, D, F, P and operational-result/agent-runtime-editor/runs-tab DOM tests | **PASS**, 17 tests, 174 assertions, `/tmp/s1oa-t32-focused-final.log` |
| Aggregate | `bun run test:bounded -- bun test test/unit/server/lilka/modules/cognitive-runtime test/unit/server/lilka/modules/messages test/integration/server/lilka/cognitive-runtime` | **PASS**, 1146 pass, 18 opt-in skips, 0 fail, 3916 assertions, `/tmp/s1oa-t32-aggregate-commit.log` |
| Firefox | `bun run test:e2e:strategies` | **PASS**, 6 tests, including operational chat suspend/resume/result/reload at 1360px and 390px, `/tmp/s1oa-t32-browser-final.log` |
| TypeScript | `bun run test:bounded -- bunx tsc --noEmit --pretty false`; again in final check | **PASS**, `/tmp/s1oa-t32-tsc-final2.log` and `/tmp/s1oa-t32-check-last.log` |
| Build | `bun run build` | **PASS**, client, website and server runner, `/tmp/s1oa-t32-build-final.log` |
| Owned-file formatting | `bunx biome check --config-path src/infrastructure/repo/biome.json` on the exact 50 owned source/test/manifest paths | **PASS**, no errors or fixes, 15 warnings, `/tmp/s1oa-t32-owned-biome.log` |
| Repository check | `bun run check` | **FAIL**, runtime policy and tsc pass; lint has exactly 12 unrelated Secrets formatting errors. Downstream knip/dependency/health steps are not reached, `/tmp/s1oa-t32-check-last.log` |
| Full suite | `LILKA_TEST_RUN_MUTATION=false bun run test` | **FAIL**, 1246/1250 batches pass, four unrelated failing batches below, `/tmp/s1oa-t32-full-final.log`. Mutation disabled; no mutation-strength claim |

The real local Laya + during-run Access Broker gate remains T30's evidence in `acceptance-repair-evidence.md`; T32 did not rerun or claim a fresh authenticated Jira/Laya qualification. Deterministic HTTP fixtures prove orchestration and transport boundaries, not model accuracy. The fresh independent verifier must reassess the complete repair range and discrimination sensor.

The last full-runner pass includes the final runtime repair and malformed-response tests. Its seed-composition batch had already run when the System 1 First HTTP-failure assertions were strengthened; the final focused and aggregate commands above reran that strengthened file successfully afterward. No product source changed after those full-runner tests began.

### Exact unrelated residuals

`check`'s 12 formatting errors: `src/client/lilka/features/console/views/SettingsView/tabs/SecretsTab.tsx`; `src/server/api/projects/domain/entities/project-secret-metadata.entity.ts`; `src/server/api/projects/domain/entities/secret-share.entity.ts`; `src/server/api/projects/domain/services/project-secret.service.ts`; `src/server/api/projects/domain/services/secret-share.service.ts`; `src/server/api/projects/inbound/dtos/project-secret.dto.ts`; `src/server/api/projects/inbound/routers/project-secret.router.ts`; `src/server/api/projects/projects.module.ts`; `test/unit/client/lilka/features/console/views/SecretsTab.dom.test.tsx`; `test/unit/server/api/projects/domain/services/project-secret.service.test.ts`; `test/unit/server/api/projects/domain/services/secret-share.service.test.ts`; `test/unit/server/api/projects/inbound/routers/project-secret.router.test.ts`. These are not operational-agent edits; they are preserved.

The full runner's four failing batches are:

1. `pure:file:test/unit/client/lilka/i18n/i18n.test.ts`: 20 new raw JSX literals confined to existing `ProvidersTab.tsx` and `LilkaFreeWizard.tsx`. Operational-agent additions no longer appear in the failure list.
2. `sqlite:file:test/integration/server/marketplace/tenancy-billing.integration.test.ts`: expected Pro capability list omits the existing `cloud_sharing` capability.
3. `sqlite:file:test/unit/server/lilka/common/enums/provider-name.enum.test.ts`: expects 35 enum members, receives 36 after LilkaFree.
4. `sqlite:test/unit/server/shared/ports`: expects direct model creation for every provider; LilkaFree is a cognitive-router facade and correctly rejects direct AiPort construction under its existing contract.

No unrelated expectation, source file, quality baseline or lint suppression was changed to green those failures. Formatting of the ignored `.specs/lessons.json` remains a local-only reconciliation; the unrelated lessons store is not newly committed. Exact staged files and staged whitespace checks define this repair's commit boundary; shared dirty work is not swept into the commit. Global T32 gate closure and independent feature validation remain open.
