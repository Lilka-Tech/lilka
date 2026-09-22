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
