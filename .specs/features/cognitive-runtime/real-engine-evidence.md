# Cognitive Runtime: execution evidence

Date: 2026-09-19. This report records the scenarios owned by the real-validation workstream. It is not the independent TCL completion verdict and does not replace the global regression/build or browser reports.

## Actual engines

| Engine | Configuration actually exercised | Result and boundary |
| --- | --- | --- |
| Cursor ACP | Existing local authenticated `cursor-agent acp`, version `2026.09.18-9a7762b` | Persisted/reloaded Agents in legacy, System 2 Only preset and custom policy modes; actual streamed response and persisted assistant message. |
| Kiro ACP | Existing local authenticated `kiro-cli acp`, version `2.16.1` | Same three persisted-Agent modes. Also used as the real loop engine while Qwen selected Knowledge under a custom policy. |
| LM Studio | Local `lilka-cognitive-qwen3-4b`, Qwen3 4B model, existing provider/model configuration | Actual loop, memory argument authoring, Knowledge selection and answers using persisted context. No paid API credential was introduced. |
| ai-memory | Installed official operational memory runtime, version `2.0.3`, temporary stores | Production MCP writes, backend process close/reopen, retrieval and use in a later Agent conversation. |
| Jev wire fixture | Synthetic loopback endpoint | Used for deterministic closed children/Agency scenarios through the real Jev adapter. These are runtime end-to-end proofs, **not evidence of a live Jev service**. |

## Persisted Agent scenarios

`test/integration/server/lilka/cognitive-runtime/real-persisted-agent.integration.test.ts` passed **6 tests / 60 assertions** after the invocation-guard changes. Each engine ran a legacy Agent, a System 2 Only preset and a custom policy. The tests create and reload Agent configuration, invoke the production conversation use case, consume the actual ACP stream, and read the persisted response. They assert zero fixture model/decision requests and no workspace mutations. Log: `/tmp/lilka-cognitive-real-persisted-agent-repeat.log`.

`test/e2e/lilka/cognitive-runtime/real-memory-lifecycle.e2e.test.ts` passed **1 test / 22 assertions** after extension to update and consolidate two facts. A configured recording-complete trigger launches a persisted Agent against the real local model. The Agent creates an operational USER-memory page through the production `MemoryTools` executor and `MemoryCurationAuditService`; a second trigger updates the deployment token on the same page and preserves a separate release code recovered from persisted memory. That release code is absent from the second trigger request, proving retrieval-based consolidation rather than repeating both values in the request. Both independent tasks have a completed audit write and persisted tool result. The gateway is closed and reopened, the Agent is reloaded, and a new conversation recovers the latest random deployment token and unchanged release code without receiving either value in its question. The response excludes the original deployment token. The configured writer has a completed cognitive event. Logs: `/tmp/lilka-cognitive-memory-consolidation-e2e.log` and final polling-safe repeat `/tmp/lilka-cognitive-memory-poll-real.log` (1 pass / 22 assertions). The poll explicitly excludes prior task IDs and checks cancellation before and after database reads; four separate regression tests prove that an old completed task cannot satisfy the new execution.

The memory fixture replaces only the tool-grant surface and store location: it exposes the actual operational-memory definition and passes trusted task/project context. It does not bypass the production curation audit, schema validation, configured engine, memory gateway or retrieval service. Chat writes were not used to circumvent the rule requiring a configured trigger task.

`test/e2e/lilka/cognitive-runtime/real-knowledge-lifecycle.e2e.test.ts` runs production lab creation, source addition, ingestion/publication, Agent binding, configuration reload, retrieval and context preparation. The persisted Agent answers with the random token from the bound document, not from the question. Unbound and irrelevant document tokens are absent from the prepared context and final answer. Four modes passed in the combined real gate:

- No selector, explicit `retrieval_order` fallback.
- Qwen as the configured Knowledge selector, with fallback set to error.
- No selector, explicit `skip`, producing `UNKNOWN`.
- Kiro ACP as loop engine and Qwen as Knowledge selector under one custom policy.

The combined memory-create/recovery and four Knowledge modes passed **2 tests / 71 assertions** in `/tmp/lilka-cognitive-real-context-final.log`. The subsequent memory-update/consolidation extension passed separately as recorded above. Retrieval in this environment was actual SQLite FTS5 lexical retrieval: the configured Ollama-style embedding endpoint was unavailable. This does not claim a live vector-embedding proof. The Knowledge observer delegates entirely to the production context adapter; it observes selected citations rather than supplying the answer.

## Children and Agency runtime scenarios

`test/e2e/lilka/cognitive-runtime/cognitive-children.e2e.test.ts` exercises persisted child configuration and the same production `AiContract`/SDK used by top-level Agents. A named child uses its own different model; two dynamic children inherit a frozen policy snapshot and execute concurrently; closed parallel/sequential plans call distinct child decision engines and return actual child tool results. Inference transport is deterministic and explicitly labelled as a fixture.

`test/e2e/lilka/cognitive-runtime/cognitive-closed-orchestration.e2e.test.ts` passed **3 tests / 29 assertions**. Its parent is itself a persisted closed Agent executed through the production conversation use case, capability resolver, tool builder and SDK. `DELEGATE` materializes the concrete `cognitive_delegate` executor; two permitted named children with different policies execute in parallel or sequence, record their finite effects, and return progress/results into the persisted parent stream. The test asserts all three engine identities and child attribution, with zero generative provider requests.

The same file executes a fully closed Agency through `Author → Review → Author → Review → Finalize → terminal`. Five production `send_task` calls preserve the exact runtime-supplied mission, the legal loopback runs twice, the task completes, and five workflow-transition events are persisted. No model generates a handoff instruction or argument. Log: `/tmp/lilka-cognitive-closed-orchestration-e2e.log`.

`test/e2e/lilka/cognitive-runtime/cognitive-agency.e2e.test.ts` also covers the generative-controller Agency path using explicit policies, production tool execution and persisted handoffs. Existing Agency integration regression covers additional traversal/recovery behavior; its inference boundary is a fixture, not a real model claim.

The final focused children/builder/System 1 boundary gate passed **46 tests / 183 assertions across 4 files**: `/tmp/lilka-cognitive-closed-final-gate.log`. Parallel runtime execution remains exercised; only fixture database creation is serialized because raw TypeORM seed writes otherwise bypass the existing SQLite write queue.

## Defects found and corrected by execution

1. Task model execution omitted `projectId` and `traceId` when calling `AiContract`. Actual memory-trigger execution first failed project lookup and then lacked its writer event. Both values now reach the existing runtime; explicit runs also avoid resolving disabled compression behavior.
2. The prompt parser interpreted the suffix of `notes/page.md` as the absolute attachment `/page.md`, corrupting a memory-tool argument before inference. Relative paths remain text, explicitly rooted attachments remain supported, and URL suffixes are not duplicated.
3. A memory writer invented `sourceIds: []` where no evidence IDs were supplied. The runtime now pins this explicit provenance field on the operational-memory contract and its historical investigative counterpart. Existing schema and curation validation remain mandatory; the writer cannot add or replace evidence IDs.
4. Typed JSON argument authoring and model-backed closed selection now request temperature zero. Malformed JSON and unauthorized selections still fail explicitly; no new automatic retry, parser relaxation or fallback engine was added.
5. The legacy System 1 tool-builder filter removed advisor declarations before the explicit-policy runtime could install closed child executors. Explicit closed policies now retain only granted declarations; legacy closed behavior, depth constraints and the private-curation allowlist remain enforced.
6. Concurrent fixture setup mixed raw repository transactions with serialized Agent mutations on one SQLite connection. Fixtures now create those rows sequentially while retaining actual parallel child execution tests.

7. The second real memory trigger could initially observe the prior completed task. The fixture now waits for a distinct task ID; it does not serialize or alter actual Agent execution.

The parser, memory-writer and model-decision focused gate passed **39 tests / 122 assertions** in `/tmp/lilka-cognitive-real-fixes-test.log`. Focused formatter checks and full TypeScript checks passed during integration; the orchestrator owns final global quality/build evidence.

## Reproduction

Run from the repository root with the configured local engines available:

```sh
LILKA_COGNITIVE_REAL_ENGINES=1 LILKA_TEST_TIMEOUT_MS=210000 bun run test:bounded -- bun test test/integration/server/lilka/cognitive-runtime/real-persisted-agent.integration.test.ts
LILKA_COGNITIVE_REAL_ENGINES=1 LILKA_COGNITIVE_LMSTUDIO=1 LILKA_COGNITIVE_LMSTUDIO_MODEL=lilka-cognitive-qwen3-4b LILKA_TEST_TIMEOUT_MS=420000 bun run test:bounded -- bun test test/e2e/lilka/cognitive-runtime/real-memory-lifecycle.e2e.test.ts test/e2e/lilka/cognitive-runtime/real-knowledge-lifecycle.e2e.test.ts
bun run test:bounded -- bun test test/e2e/lilka/cognitive-runtime/cognitive-children.e2e.test.ts test/e2e/lilka/cognitive-runtime/cognitive-closed-orchestration.e2e.test.ts test/e2e/lilka/cognitive-runtime/cognitive-agency.e2e.test.ts
```

## Explicit limits of this evidence

- Operational-memory creation, update, consolidation of two persisted facts and later use are real through `memory_write_page`. Live MCP discovery confirmed that Lilka authorizes `memory_write_page` and `memory_feedback` for writes; it exposes no atomic merge/append operation. The raw ai-memory 2.0.3 catalog also contains `memory_consolidate`, but that operation invokes its own configured LLM over session observations and is deliberately outside the ordinary gateway allowlist. It was inspected, not invoked or silently substituted for the configured writer. Catalog evidence: `/tmp/lilka-ai-memory-operation-capabilities.json` and `/tmp/lilka-ai-memory-raw-tool-catalog.json`.
- The memory lifecycle uses the USER store and a configured trigger. It does not by itself prove every project/private batch or memory-provider variation.
- Knowledge selection and exclusion are real; vector retrieval and broad multi-document ranking quality are not established by these scenarios.
- Closed child/Agency tests validate production orchestration against a deterministic decision transport, not a live Jev deployment.
- This report does not claim browser/UI end-to-end validation, full global regression status, or the independent TCL verifier result. Those require the corresponding separate evidence before feature completion.

## Final integrated repeat

The combined local/ACP command exhausted its overall 420-second process budget after 11 completed PASS cases (Knowledge, five persisted local-model cases, memory lifecycle and four model-adapter cases), before reaching its ACP files. No product deadline or assertion was relaxed. The remaining prerequisite and persisted Cursor/Kiro files then passed as a separate command: **9 tests / 76 assertions**, `/tmp/lilka-t29-real-acp-final.log`. The local-model files passed in their own process: **10 tests / 112 assertions**, `/tmp/lilka-t29-real-lm-final.log`. Together with the final memory lifecycle repeat (**1 / 22**) these completed gates prove 20 real-engine cases / 210 assertions. Original per-route/per-test deadlines remain unchanged.

Additional real Cursor memory-context proof passed 1 test / 6 assertions: `/tmp/lilka-t29-real-acp-memory-final.log`. This supplementary gateway/context/ACP boundary does not replace the full trigger/audit/write lifecycle proof above.

After semantic memory-output validation moved inside the configured attempt, the full actual trigger/audit/memory lifecycle was repeated again: **1 test / 22 assertions, PASS**, `/tmp/lilka-cognitive-memory-final-validation.log`.

## T30 boundary and result repeat

After ACP route validation became exhaustive, the old custom fixture’s unused ACP generation route was explicitly rejected (7 pass / 2 fail). The fixture now represents a supported custom external loop with a 60-second deadline, no fallback, disabled retrieval and disabled writes. It retains every original response/persistence assertion and additionally asserts those policy values. Final actual Cursor/Kiro prerequisite, legacy/preset/custom and later memory-use scenarios passed **10 tests / 90 assertions**: `/tmp/lilka-cognitive-acp-final-smoke-green.log`. No production validation was relaxed.

Closed-child result assertions now go beyond completed effects: each child tool generates an unpredictable UUID, and the exact output is asserted in the persisted parent delegation result and the next parent decision state. Parallel and sequential runs preserve both children’s values with zero generation. The combined child result/legacy regression passed **31 tests / 147 assertions** before the final collector refactor; final narrow/regression results are recorded in the delivery report.
