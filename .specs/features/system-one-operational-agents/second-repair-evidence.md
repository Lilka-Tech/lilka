# Second repair evidence

Author evidence only; independent validation remains FAIL.

## T33

Assumption: presentation declarations describe data and confer no execution authority. Files: session result persistence, collection projector, executor observation metadata, native renderer, production MCP harness and acceptance tests. Success: persisted MCP output reaches a native table; undeclared fields never enter display outcomes; unknown collections retain raw fallback.

| Criterion | Exact assertion | Outcome |
| --- | --- | --- |
| S1OA-22/23/27 production native table | `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:66` `expect(markup).toContain('<table>')`; :67 Ticket header; :68 ticket cell | Actual persisted MCP output renders a table |
| Declared-field projection | same file :75 `expect(JSON.stringify(native)).not.toContain('assignee')` | Undeclared field absent from all display outcomes |
| Three presentation kinds | `test/unit/server/lilka/modules/messages/domain/services/operational-collection.test.ts:13` `expect(projectOperationalCollection(...)).toEqual(...)` | Exact safe rows for table/list/cards |
| Unknown data fallback | same file :26 `expect(projectOperationalCollection('obs', value)).toEqual(...)` | Raw fallback retains original data |

Reverse mapping: production assertions map to S1OA-22/23/27; projector assertions map to S1OA-23. No unanchored tests. Payload values and native markup are asserted, not call counts. Existing test locations and bounded runner follow tasks.md. Adequacy A/B/C/D PASS. No tests removed/skipped/weakened. Gate: 6 pass, 0 fail, 84 assertions across production, projector and native DOM tests (`/tmp/s1oa-t33.log`).

## T34

Assumption: an effect failure concludes with preserved successful observations and retry guidance. Files: executor, result schema/persistence/renderer and public fixture/test. Success: revocation names read_status, provider failure names loop, partial tool failure preserves the identity helper output.

| Criterion | Exact assertion | Outcome |
| --- | --- | --- |
| S1OA-24 failure identity, partial state, recovery | `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:60` `expect(result.outcomes.at(-1)).toMatchObject(...)` | Exact operation/capability, partialResult and retry for all three real run paths |
| Production rendering | same test :67 `expect(markup).toContain(operation)`, :68 `expect(markup).not.toContain('Operation: runtime')`, :71 `expect(markup).toContain('status_backend_unavailable')` | Persisted conclusion renders identity/reason/partial helper |

Reverse mapping: every new assertion belongs to S1OA-24. Adequacy A/B/C/D PASS: persisted payload and renderer values asserted; no test weakened/skipped; existing domain/DOM conventions followed. Gate: 22 pass, 0 fail, 126 assertions (`/tmp/s1oa-t34.log`).

## T35

Assumption: non-loop selection operations use the existing DecisionOrchestrator candidate planner. Their declared question kind must match that planner (currently choice), rather than an invented score preview. Tool-argument previews accept selectedToolName because argument choices depend on the selected tool. Files: provider capabilities/catalog/API DTO, shared orchestrator request builder/materializer inspection, session state, Agent inspection API and public tests.

| Criterion | Exact assertion | Outcome |
| --- | --- | --- |
| S1OA-01 full provider catalog | `test/integration/server/lilka/cognitive-runtime/operational-contract-api.integration.test.ts:13` `expect(...decisionContract).toEqual(...)` | Protocol/kinds/batch/unknown context/confidence/availability from installed registered provider |
| S1OA-01 known context | `test/unit/server/lilka/modules/cognitive-runtime/cognitive-engine-catalog.service.test.ts:72` `expect(descriptor.decisionContract).toEqual(...)` | Declared 4096-token limit and calibrated semantics |
| S1OA-19 non-loop contracts | API test :37 `expect(item.contract).toHaveProperty('wire.questions')`, :38 `expect(item.contract).toHaveProperty('normalization')` | Actual planner/codec mappings for six configured decision operations |
| Shared production wire | API test :46 `expect(h.stub.requests.find(...)).toEqual(toolPreview.wire)` | Production DecisionOrchestrator HTTP request equals public preview |

Reverse mapping: catalog assertions are S1OA-01; side-effect-free exact contract assertions are S1OA-19. Adequacy A/B/C/D PASS for decision-operation scope; generative-only operations do not have a System 1 wire contract. No test weakened/skipped. `/tmp/s1oa-t35.log`: 43 pass, 0 fail, 133 assertions across provider catalog, public integration and existing orchestration regressions.

## T36

Assumption: authorized tool-backed capabilities are the executable catalog authority. Runtime-authored schema metadata (`x-capability-kind`) preserves semantic kind; it never makes an unpermitted tool executable. Native knowledge/memory/filesystem definitions declare their kind; existing advisor/subagent and agency origins preserve agent/workflow identity. Public tests register capabilities through the real registry, persist permissions and then inspect the live composition. They do not feed fabricated arrays into the proposal builder.

Generic `x-argument-source` declarations use a discriminated schema and the existing resolver/guard. Missing input still suspends. Persisted provenance now retains schema version. The browser duplicate key was caused by sibling ClosedRunInput and ConversationWorkspacePicker sharing the conversation UUID; the input key now has a component prefix.

| Criterion | Exact assertion | Outcome |
| --- | --- | --- |
| S1OA-07 all authorized kinds | `test/integration/server/lilka/cognitive-runtime/operational-catalog.integration.test.ts:21` `expect(new Set(materialization.map(...))).toEqual(new Set([...]))` | Exact tool/MCP/filesystem/knowledge/memory/agent/workflow set through public live inspection |
| Authority remains live | same file :30 `expect(new Set(remaining.map(...))).toEqual(new Set(['tool','mcp','filesystem','knowledge']))` | Denied semantic capabilities removed |
| S1OA-09 full nine-source tuple | `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:28` `expect(Object.fromEntries(...)).toEqual({...})` | Exact value/source/sourceId/version/evidence persisted after guarded execution |
| Input precedes effect | same file :19 `expect(f.effects).toEqual([{}])`; :45 `expect(f.effects).toEqual([{}, {...}])` | Helper runs first, missing input prevents target effect, resumed values match exact effect args |
| Resolver provenance | `test/unit/server/lilka/modules/cognitive-runtime/closed-argument-resolver.service.test.ts:65` exact nine-element tuple assertion | All supported closed sources retain validatedAgainst and provenance |
| Native operational UI keys | `test/e2e/lilka/chat/closed-operational.e2e.test.ts:41` `expect(duplicateKeys).toEqual([])` | Zero duplicate-key console warnings on both actual browser flows |

Reverse mapping: public catalog assertions map to S1OA-07/21; tuples and guarded effects to S1OA-09/10/12; console and same-run browser to S1OA-22/24. Adequacy A/B/C/D PASS for these repair criteria: payload values asserted at actual public/persistence boundaries, no unanchored tests or weakened assertions, existing repository placement/runner conventions followed. Focused: 20 pass, 0 fail, 108 assertions. Final production/catalog refresh after narrowing native declarations: 2 pass, 0 fail, 50 assertions.

## Final gates and limits

| Gate | Result |
| --- | --- |
| Feature aggregate | **1152 pass, 18 existing opt-in skips, 0 fail, 3970 assertions, 152 files**; `/tmp/s1oa-round2-aggregate.log` |
| Public production + native renderer | **5 pass, 0 fail, 80 assertions**; `/tmp/s1oa-round2-public.log` |
| Firefox wide/narrow operational and strategy/layout regression | **6 pass, 33.6s**, zero duplicate React key warnings; `/tmp/s1oa-round2-browser-clean.log` |
| TypeScript | **PASS**, `bun run check` reaches lint; `/tmp/s1oa-round2-check-final.log` |
| Build | **PASS**, client/website/server after final UI-key fix; `/tmp/s1oa-round2-build-final.log` |
| Owned source lint | **PASS**, `/tmp/s1oa-owned-lint.log` |
| Global check | **FAIL**: 14 unrelated formatting errors in `.specs/lessons.json`, Secrets source/tests and `apply-project-snapshot.use-case.ts`; `/tmp/s1oa-round2-lint-errors.log`. No owned repair source errors. |
| Full suite, mutation disabled | **1249/1253 batches pass**; same four unrelated residuals: i18n raw JSX, billing cloud_sharing expectation, provider count 35 vs 36, LilkaFree direct port construction; `/tmp/s1oa-round2-full.log` |

Manifest: 1354 files/1253 batches, exactly three new repair files. Counts overlap and are not summed. Fresh authenticated remote Jira/Laya was not rerun by this local repair worker. Independent `validation.md` remains FAIL; no feature-complete claim. T32 global Build gate remains open.
