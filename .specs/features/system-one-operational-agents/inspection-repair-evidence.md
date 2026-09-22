# T31 inspection and native chat repair

Scoped checks pass. The aggregate gate remains FAIL with the same 45 shared-process failures recorded by T29/T30; T32 owns global reconciliation. The independent validation verdict remains FAIL.

Inspection now prepares a read-only closed session using the production catalog, argument resolver, question planner and adapter wire codec. It does not create a conversation, save a message, invoke inference or execute a tool. A supplied request produces the same Laya wire body used by execution. The response exposes each required field, its actual source or missing-input diagnostic, the current capability hash, deny-all scope, finite execution limits and the 0.5 completion probability threshold. Operations without a prepared contract explicitly show that fact instead of inventing candidates or response values.

Actual invocation traces include configured engine identity, question ID/kind, normalized answer, redacted contract, confidence, probability, authority threshold, duration and completion probability threshold. Separate helper and completion calls remain separate ordered entries. Effects record capability/proposal identity, fingerprint and argument provenance. Persisted operational messages preserve normalized decisions, tool calls and resolved argument provenance. Provider failures become inspectable operational failures with partial state.

The chat now polls the latest closed run, presents schema-derived input and resumes the same run/version. The native renderer presents score legends/distributions, noul probability, conclusions and optional raw inspection. Raw collection inspection preserves declared-field restrictions.

## Adequacy: requirement to assertion

Paths are repository-relative. P = `test/unit/server/lilka/modules/messages/domain/services/closed-conversation-production.test.ts`; E = `test/e2e/lilka/cognitive-runtime/production-operational.e2e.test.ts`; B = `test/e2e/lilka/chat/closed-operational.e2e.test.ts`.

| Requirement / acceptance outcome | Exact assertion evidence | Outcome |
| --- | --- | --- |
| S1OA-18/19 live required input and source, no inspection side effects | P:34–38 `expect(f.requests).toEqual([])`, `expect(f.messages).toEqual([])`, `expect(f.effects).toEqual([])`, `expect(preview?.materialization[0]?.requiredInput).toEqual(['folder'])`, `.arguments.query?.source).toBe('message_slot')` | PASS |
| S1OA-19 same production wire contract | P:51 `expect((preview?.contract as any).wire).toEqual(f.requests[0])`; E:41 compares API wire to persisted actual invocation wire | PASS |
| S1OA-18/20 authoritative bounds and deny-all | P:39 exact limits `{maxSteps:16,maxEffects:8,maxNoProgress:0,timeoutMs:30000}`; E:80–82 denyAll equals true and live capabilities equal [] | PASS |
| S1OA-20 unavailable executor/kind/invalid required source stops before inference or effect | P:16–24 `.rejects.toThrow(expected)` with exact `loop: decision_executor_unavailable`, `loop: decision_question_kind_unsupported:choice`, `query:schema_validation_failed`; effects and requests equal [] | PASS |
| S1OA-20 save validation is authoritative | `test/unit/server/lilka/modules/agents/inbound/routers/agent.router.test.ts:70` `.rejects.toThrow(code + ': ' + message)` for empty loop, unsupported kind and unavailable engine; :71 `expect(stored).toEqual(before)` | PASS |
| S1OA-20 unbounded execution cannot start | `test/unit/server/lilka/modules/cognitive-runtime/closed-agent-executor.service.test.ts:94` exact failed/unbounded_loop/zero steps/effects/empty observations | PASS |
| S1OA-20 unresolved input blocks the effect while retaining a valid resumable composition | P missing-input test asserts waiting_input and exact folder schema; B asserts waiting status and zero effects before submission | PASS |
| S1OA-25 invocation and effect identity, correct completion boundary | P:52 engine identity equality; P:90 ordered question IDs; P:96 exact noul/0.5/qualified completion; P:103 exact effect capability/proposal; P:117 separate helper invocation IDs; P:123 helper normalized answer | PASS |
| S1OA-22/24 native outcomes retain score/noul semantics and partial recovery | `test/unit/client/lilka/components/agent-msg/operational-result.dom.test.ts:187–199` exact `score: 71`, `high: 0.71`, `noul: 0.83`, `partial: mcp_timeout`, `Partial result`, `Recovery: retry`; existing same test covers choice/proposal/tool/observation/input | PASS |
| S1OA-23 declared fields remain bounded | same DOM file :231 `expect(tableHtml).not.toContain('must-not-render-in-table')`; raw fallback retains declared raw data | PASS |
| S1OA-24 provider failure retains operational state | executor test :108 failed/laya_http_503/zero effects/empty observations and stop entry, rather than an unhandled generation failure | PASS |
| S1OA-10/22/24 actual browser suspend/form/resume/result | B runs widths 1360/390, asserts visible form, waiting/zero effects, submits enum, visible completed conclusion/path, same runId, one effect, noul completion boundary, no horizontal overflow and completion after reload | PASS |

## Reverse mapping and conformance

| Assertions | Spec/task anchor | Keep |
| --- | --- | --- |
| P inspection, failure and trace additions; E API parity/deny-all additions | T31 first three done-when criteria; S1OA-18–21/25 | Yes |
| Router save state, executor bounds/failure assertions | T31 blocking matrix; S1OA-20/24 | Yes |
| Preview/native DOM additions | S1OA-19/22/23/24 | Yes |
| B and real HTTP/filesystem browser fixture | T31 last done-when criterion; S1OA-10/22/24/25 | Yes |

Assertions target returned, persisted and browser-visible values. Existing placeholder-preview assertions were replaced with actual supplied contract values because the approved repair explicitly removes fabricated contracts; outcome expectations were strengthened, not removed. The observation equality gained the newly persisted resolvedArguments field. No test was deleted, skipped or weakened. Existing Bun/Playwright locations and Firefox configuration are retained.

## Gates and ownership

- Focused adapter/domain/router/DOM: 67 pass, 0 fail, 257 assertions across 7 files (`/tmp/s1oa-t31-focused-final.log`).
- Public production transport plus SQLite restart/resume: 2 pass, 0 fail, 54 assertions (`/tmp/s1oa-t31-integration-final.log`). This is deterministic HTTP transport, not a new real-Laya/Broker run; T30 owns the real-provider evidence.
- Firefox: 6 pass, including both new operational chat widths, 30.6 seconds (`/tmp/s1oa-t31-browser-final.log`).
- TypeScript: bounded tsc passes. Task validator: 0 errors, 0 warnings.
- Aggregate cognitive/messages/integration: 1096 pass, 18 pre-existing skips, 45 failures, 3621 assertions across 147 files. Failure count matches the recorded T29/T30 baseline; this remains FAIL (`/tmp/s1oa-t31-aggregate-final.log`).
- Scoped formatting/import checks are applied with the repository Biome configuration. No threshold or manifest was weakened. Full check/build/suite and manifest regeneration remain T32.
- Existing dirty edits were present before T31 in OperationalResultView, AgentRuntimeOperationPreview, AgentRuntimeEditor and their DOM/router tests. These are feature files already introduced by prior tasks; inspected diffs contain their formatting and the T31 behavior above. HarnessBehaviors.module.css contains only the matching native-table layout rules for the runtime matrix, so those rules are included with the editor. Unrelated appearance, website, seeds, secrets, package and quality-ratchet edits are not included in T31. Generated tRPC server changes are limited to the inspection API contract.

Open for T32: mixed-composition dispatch/fallback; Agent create/update/DTO handling of explicit cognitivePolicy; all global gates; complete dirty-tree reconciliation. Independent verifier must re-check this implementation and the current report still remains FAIL.
