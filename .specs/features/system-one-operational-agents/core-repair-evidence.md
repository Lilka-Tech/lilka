# Core verification repairs

## T26

Tests-first failure: the public entry test failed to import the absent production composition root. The MCP exposure assertion then failed with an empty tool set. Both now pass.

| Acceptance outcome | Assertion evidence | Spec outcome | Covered |
| --- | --- | --- | --- |
| Public start constructs closed runtime, executes and persists result | `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:244` `expect(run.status).toBe('completed')`; :246 `expect(f.effects).toEqual([{ query: 'read project status' }])`; :248 `expect(JSON.parse(f.messages[1].text).outcomes).toContainEqual(...)` with exact result | S1OA-07/13/14, selected tool yields persisted native observation | Yes |
| Helper supplies following action | same file :230 `expect(f.effects).toEqual([{}, { query: 'read my project status', accountName: 'caleul' }])`; :231 exact argument source map | S1OA-08/09, prior result drives next arguments | Yes |
| No generative invocation | same file :235/:247/:273/:292 `expect(f.generativeCalls()).toBe(0)` plus exact completed effects/output above | S1OA-11 | Yes |
| Live authority revocation | same file :272 `expect(f.effects).toEqual([])`; :274 exact `capability_missing` conclusion | S1OA-12 | Yes |
| Required input persists | same file :284 status `waiting_input`; :285 exact folder schema | S1OA-10 | Yes |
| No capability and open compatibility | same file :303 exact `abstained`; :310 generative executor; :311 one generation | T26 boundary and compatibility | Yes |
| Explicit closed MCP stays executable | `test/unit/server/lilka/modules/messages/outbound/adapters/tool-set-builder.adapter.test.ts` direct MCP test asserts `Object.keys(closedTools)` equals `['myserver_tool', 'myserver_query']` and returned `{}` | S1OA-07, transport-neutral exposure | Yes |

Reverse mapping: every added production-entry assertion belongs to S1OA-07/08/09/10/11/12/13/14 or T26 compatibility; MCP additions belong to S1OA-07. No unrelated tests were added. Tests use existing Bun locations and real HTTP codec composition; source assertions include returned/persisted state, not only callback counts. Adequacy: PASS for T26's scoped deliverable; full acceptance remains verifier-owned FAIL.

## T27

Tests-first: disjoint intersection produced `{allowed:[],denied:[]}` and failed the expected `denyAll:true` assertion. Added explicit deny-all state without changing legacy empty-list semantics.

| Acceptance outcome | Assertion evidence | Spec outcome | Covered |
| --- | --- | --- | --- |
| Disjoint merge restricts all tools | `test/unit/server/shared/cognitive/effective-cognitive-policy.test.ts:17` exact filter; :18 `[false,false,false]`; :19–20 empty name/record filters | S1OA-16 monotonic authority | Yes |
| Subsequent merge preserves restriction; legacy stays unrestricted | same file :22 `expect(filterToolRecord({read:{}},next)).toEqual({})`; :23 exact legacy `{read:{}}` | S1OA-16 compatibility | Yes |
| Production catalog and live effect deny-all | `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts:237` zero effects; :239 exact `abstained`/`capability_missing` | S1OA-12/16 | Yes |

Reverse mapping: all seven policy assertions map to S1OA-16 and three public assertions map to S1OA-12/16; no extras. Existing Bun conventions retained. Adequacy PASS; independent feature verdict remains FAIL.

## T28

| Acceptance outcome | Assertion evidence | Spec outcome | Covered |
| --- | --- | --- | --- |
| Adapter/domain composition preserves nonuniform scale | `test/unit/server/lilka/modules/cognitive-runtime/laya-score-composition.test.ts:13` `expect(normalized).toEqual(...)` includes expected 71, legend IDs/values, `{low:0.1,mid:0.2,high:0.7}`, confidence 0.8 and qualified disposition | S1OA-03 | Yes |
| Malformed scale/distribution cannot normalize | `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts:110` `await expect(adapter.decide(...)).rejects.toThrow(/decision_/)` for five distinct malformed payloads | S1OA-06 | Yes |

Tests-first composed codec threw `decision_distribution_candidates_mismatch:relevance`. Domain expectation now uses weighted configured values, not raw index expectation. Reverse mapping: one new exact payload assertion maps to S1OA-03; one added invalid payload maps to S1OA-06. The existing wrong wire-index expectation was corrected under the explicit verifier repair task, preserving all kinds/confidence assertions. Adequacy PASS; 26 tests/65 assertions and typecheck pass.
