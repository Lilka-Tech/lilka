# Acceptance verification repairs

## T30 — public production transport acceptance

Decided: acceptance enters `MessageRouter.startConversationGeneration`, then the production `ConversationGenerationRunService` and `ClosedConversationSessionService`; Agent, project, provider, capability permissions, run state and messages live in SQLite. No replacement closed executor, resolver, catalog, effect guard, provider adapter or persistence repository is injected. The four prompts use one unchanged persisted configuration.

Tests-first failures exposed strict re-parsing of effective-policy metadata, rejection of every MCP/process effect, no native bounded folder search/project knowledge capability, punctuation poisoning knowledge lookup, and Laya's short encoder spending its context on opaque IDs/state metadata. Repairs preserve closed authority while enabling explicitly declared non-generative read-only MCP tools, exact guarded Git status, bounded no-symlink folder lookup, indexed knowledge lookup, compact semantic Laya input with bijective option IDs, helper selection for missing arguments, and typed completion decisions.

The deterministic MCP is an actual SDK McpServer over streamable HTTP, not a Map/replay callback pretending to be a transport. The test allows its one ephemeral HTTP URL in the instance security validator; production MCP security defaults are unchanged. Filesystem and Git operate on an actual temporary repository. Knowledge retrieval goes through production use cases and persisted published source chunks, including an unrelated distractor.

The real gate uses the same harness and actual local Laya endpoint. The MCP server's `read_tickets` request opens a nonce-bound wait; only then was registered Access Broker `atlassian-dgo-jira/jira_get` invoked with read-only JQL for current-user unresolved issues. Five sanitized issue records were delivered to that pending call. This is a live transport bridge, not a general Jira argument compiler or a preloaded evidence fixture. No Jira mutation/comment/message was performed. A completed live operation was `29859177-f199-4db1-83ea-4c987f5a9544`, started `2026-09-21T23:32:27.260Z` after pending request `2026-09-21T23:32:16.805Z`. The final rerun opened its pending request at `2026-09-21T23:34:10.019Z` and a fresh synchronous Broker query supplied the same five current results. Ticket contents are not committed here.

### Adequacy — sufficient coverage

Test paths below are rooted at the repository. `D` = `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts`; `R` = `test/e2e/lilka/cognitive-runtime/real-laya-operational.e2e.test.ts`; `A` = `test/unit/server/lilka/modules/cognitive-runtime/jev-decision-model.adapter.test.ts`.

| Criterion / spec outcome | Exact assertion evidence | Covered |
| --- | --- | --- |
| Four actual requests reach successful operational completion | D:28 `expect(results.map(({ persisted }) => persisted.closedTrace.at(-1)?.outcome)).toEqual(['done', 'done', 'done', 'done'])`; R:127 same assertion | Yes, S1OA-26..31 |
| One persisted effective policy and catalog throughout | D:25–27 exact set sizes `toBe(1)` and nonempty hashes; D:55 `expect(await h.db.getRepository(AgentEntity).findOneByOrFail({ id: h.agent.id })).toEqual(before)` | Yes, S1OA-26/30 |
| Helper result supplies actual MCP call arguments | D:29 `expect(h.mcpCalls).toEqual([{tool:'read_identity',args:{}},{tool:'read_tickets',args:{accountName:'current-user'}}])`; D:34/35 persisted outputs contain both returned ticket IDs | Yes, S1OA-08/27 |
| Actual folder is returned without following outside symlink | D:36 `expect(outputs[1]).toContain('/nested/regression-target')`; D:37 `expect(outputs[1]).not.toContain('outside-link')` | Yes, S1OA-28 |
| Actual Git state is read without mutation | D:38 `expect(outputs[2]).toContain('tracked.txt')`; D:39 `expect(results[2]!.gitAfter).toBe(results[2]!.gitBefore)` | Yes, S1OA-29 |
| Project knowledge includes source evidence and excludes unrelated persisted content | D:40/41 `toContain(h.source.id)` and `toContain('1235')`; D:42 `expect(outputs[3]).not.toContain('Bananas')` | Yes, S1OA-29 |
| Persisted trace has actual effects | D:43 `expect(results.every(({persisted})=>persisted.closedTrace.some(entry=>entry.kind==='effect'))).toBe(true)` | Yes, S1OA-13/31; exact engine/effect payload completeness remains T31 |
| No observed generation, unknown network route or opaque process in closed run | D:44/45 `expect(h.stub.modelRequests).toEqual([])` / `expect(h.generativeCalls).toEqual([])`; D:46 exact process-command set; D:53 empty generative HTTP route list; D:54 every actual fetch URL belongs to exact MCP/decision endpoint allowlist | Yes, S1OA-11/31 within instrumented production boundaries |
| Opaque MCP/processes stay blocked; disconnect revokes safe declaration | D:57–59 `.rejects.toThrow('opaque_mcp_tool')` / `.rejects.toThrow('opaque_process_execution')`; D:61 `expect(connection.canExecuteWithoutGeneration?.(h.mcp.id,'read_tickets')).toBe(false)` | Yes, S1OA-11/12 |
| Real typed codec uses adapter and normalizer | R:97 normalized kinds equal `['choice','score','noul']`; R:98 selectedId `jira` and qualified disposition; R:102 nonidentity score distribution; R:107 actual probabilityTrue and qualified disposition | Yes, S1OA-02/03/04 |
| Live authorized remote read enters persisted result | R:122 actual issue key matches `/^ECD-/`; R:123/124 integration/tool equality; R:126 `expect(outputs[0]).toContain(firstIssue!)` | Yes, S1OA-27 |
| Real unchanged harness handles all other transports | R:119/120 one policy/catalog hash; R:128–132 folder/Git/source/distractor assertions; R:133–136 zero generation/exact network allowlist | Yes, S1OA-26..31 |
| Short Laya wire IDs cannot change domain candidate identities | A:104 semantic goal/observations exact payload; A:105 exact alias criteria; A:109 exact normalized original IDs/probabilities | Yes, S1OA-02/06 |

### Adequacy — necessary coverage and guideline conformance

| Assertion group | Maps to | Keep |
| --- | --- | --- |
| D:14–28 and D:55 persisted completion/configuration | T30 first/third done-when; S1OA-26/30/31 | Yes |
| D:29–43 actual output/boundary assertions | T30 second/third done-when; S1OA-08/13/27/28/29 | Yes |
| D:44–61 generation/process/network/authority assertions | S1OA-11/12/31 | Yes |
| R:97–110 typed normalization and R:118–136 real results | T30 fourth done-when; S1OA-02/03/04/26..31 | Yes |
| A:104–114 exact codec/identity assertions | S1OA-02/06 | Yes |

Payload checks inspect persisted results and returned normalized values, not merely invocation counts. Existing Bun test locations and bounded runner conventions are retained. No old assertion was weakened to pass; the former synthetic real-Laya gate was replaced by a stronger actual production-route gate. Existing qualification fixture files remain untouched. Scoped adequacy PASS; feature verification remains FAIL pending independent review.

### Gates and remaining work

- Focused deterministic production/adapter/System1 boundary suite: 32 pass, 0 fail, 123 assertions (`/tmp/s1oa-t30-finalfocused.log`).
- Final live Laya + during-run Broker acceptance: 1 pass, 0 fail, 21 assertions, 17.93 seconds (`/tmp/s1oa-real-production.log`). All four operational conclusions are DONE.
- TypeScript: `bun run test:bounded -- bunx tsc --noEmit --pretty false` PASS.
- Owned-file Biome check: exit 0, 17 files, 18 warnings, no errors or automatic fixes; task validator: 0 errors, 0 warnings.
- Broad cognitive/messages/integration: 1091 pass, 18 skip, 45 fail, 3589 assertions. Failure count matches T29's 45 existing shared-process failures; this is NOT a green aggregate gate (`/tmp/s1oa-t30-aggregate.log`).
- Existing Firefox strategies browser: 4 pass. This is not the new operational suspend/resume browser coverage; that remains T31.
- No full build/check/full-suite claim is made by T30; T32 owns reconciliation. Validation.md stays verifier-owned FAIL.

Open for T31: exact shared runtime/preview planner, visible completion thresholds and helper/completion invocations, engine/effect identity, live argument coverage, denyAll editor/API parity, all native outcomes, operational browser wide/narrow. The current session uses a 0.5 completion-probability boundary and excludes previously completed proposal IDs; these must be made explicit in inspection rather than hidden. Network fetch, AiPort resolution, model endpoint and ExecHelper processes are instrumented; broader alternate executor route instrumentation is still a T32 strengthening opportunity, not a claim that every possible process/network primitive has been intercepted.
