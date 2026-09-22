# Second repair evidence

Author evidence only; independent validation remains FAIL.

## T33

Assumption: presentation declarations describe data and confer no execution authority. Files: session result persistence, collection projector, executor observation metadata, native renderer, production MCP harness and acceptance tests. Success: persisted MCP output reaches a native table; undeclared fields never enter display outcomes; unknown collections retain raw fallback.

| Criterion | Exact assertion | Outcome |
| --- | --- | --- |
| S1OA-22/23/27 production native table | `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts:66` `expect(markup).toContain('<table>')`; :67 Ticket header; :68 ticket cell | Actual persisted MCP output renders a table |
| Declared-field projection | same file :75 `expect(JSON.stringify(native)).not.toContain('assignee')` | Undeclared field absent from all display outcomes |
| Three presentation kinds | `test/unit/server/lilka/modules/messages/domain/services/operational-collection.test.ts:17` `expect(projectOperationalCollection(...)).toEqual(...)` | Exact safe rows for table/list/cards |
| Unknown data fallback | same file :26 `expect(projectOperationalCollection('obs', value)).toEqual(...)` | Raw fallback retains original data |

Reverse mapping: production assertions map to S1OA-22/23/27; projector assertions map to S1OA-23. No unanchored tests. Payload values and native markup are asserted, not call counts. Existing test locations and bounded runner follow tasks.md. Adequacy A/B/C/D PASS. No tests removed/skipped/weakened. Gate: 6 pass, 0 fail, 84 assertions across production, projector and native DOM tests (`/tmp/s1oa-t33.log`).

## T34

Assumption: an effect failure concludes with preserved successful observations and retry guidance. Files: executor, result schema/persistence/renderer and public fixture/test. Success: revocation names read_status, provider failure names loop, partial tool failure preserves the identity helper output.

| Criterion | Exact assertion | Outcome |
| --- | --- | --- |
| S1OA-24 failure identity, partial state, recovery | `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:24` `expect(result.outcomes.at(-1)).toMatchObject(...)` | Exact operation/capability, partialResult and retry for all three real run paths |
| Production rendering | same test `expect(markup).toContain(operation)`, `expect(markup).not.toContain('Operation: runtime')`, `expect(markup).toContain('status_backend_unavailable')` | Persisted conclusion renders identity/reason/partial helper |

Reverse mapping: every new assertion belongs to S1OA-24. Adequacy A/B/C/D PASS: persisted payload and renderer values asserted; no test weakened/skipped; existing domain/DOM conventions followed. Gate: 22 pass, 0 fail, 126 assertions (`/tmp/s1oa-t34.log`).

## T35

Assumption: non-loop selection operations use the existing DecisionOrchestrator candidate planner. Their declared question kind must match that planner (currently choice), rather than an invented score preview. Tool-argument previews accept selectedToolName because argument choices depend on the selected tool. Files: provider capabilities/catalog/API DTO, shared orchestrator request builder/materializer inspection, session state, Agent inspection API and public tests.

| Criterion | Exact assertion | Outcome |
| --- | --- | --- |
| S1OA-01 full provider catalog | `test/integration/server/lilka/cognitive-runtime/operational-contract-api.integration.test.ts:16` `expect(...decisionContract).toEqual(...)` | Protocol/kinds/batch/unknown context/confidence/availability from installed registered provider |
| S1OA-01 known context | `test/unit/server/lilka/modules/cognitive-runtime/cognitive-engine-catalog.service.test.ts:72` `expect(descriptor.decisionContract).toEqual(...)` | Declared 4096-token limit and calibrated semantics |
| S1OA-19 non-loop contracts | API test `expect(item.contract).toHaveProperty('wire.questions')`, `expect(item.contract).toHaveProperty('normalization')` | Actual planner/codec mappings for six configured decision operations |
| Shared production wire | API test `expect(h.stub.requests.find(...)).toEqual(toolPreview.wire)` | Production DecisionOrchestrator HTTP request equals public preview |

Reverse mapping: catalog assertions are S1OA-01; side-effect-free exact contract assertions are S1OA-19. Adequacy A/B/C/D PASS for decision-operation scope; generative-only operations do not have a System 1 wire contract. No test weakened/skipped. `/tmp/s1oa-t35.log` records provider catalog, public integration and existing orchestration regressions.
