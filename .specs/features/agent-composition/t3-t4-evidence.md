# T3/T4 — editable conversation agency and reviewed consequences

Status: implementation and focused gates passed; real decision understanding remains blocked by missing Jev credentials. This is evidence for T3/T4, not a declaration that all feature acceptance criteria or all regression paths passed.

## Implemented behavior and access

The existing Agency model now owns `conversationProcessing`. Installing the versioned Conversation Processing seed creates an ordinary project agency, project-local decision and drafting participants, one existing graph step, an explicit advisor grant and an ordinary inactive `conversation-end` trigger. Processing itself also starts inactive. Manual tests use the same processor as the registered `process_conversation` tool; the tool takes its source from the immutable task trigger rather than model-provided arguments. No historical replay is activated by installation.

Policy includes editable instructions, subjects, independent evaluations, selected-label probability thresholds, route criteria, destination, review/automatic policy, expected result, novelty criterion, participants and limits. Scope-dependent consequences are assessed separately for each subject, so relevance to two subjects does not imply durable consequences for both. The strictest threshold of a route's referenced evaluations also bounds its scoped consequence questions. All selected original evidence is retained, including later corrections. Source and novelty candidate context have explicit size bounds; no source is silently truncated.

The seed intentionally leaves the writer model/ACP and knowledge/instruction destinations unconfigured. Missing participant, model and Jev credential diagnostics remain visible. A generative writer is never silently selected or invoked for catalog-only/no-action processing.

Durable memory and instruction proposals use existing Improvements/review. Memory targets the actual project ai-memory store, and instructions target the actual project agent. Expected content versions block stale target overwrite. Stable event/consequence identities are checked before probabilistic novelty: retry or appending conversation text cannot resurrect a rejected consequence or create another copy of that same consequence. Changed context/policy marks a pending proposal as requiring reconciliation; Apply rejects before mutation. Different messages expressing equivalent information are compared against authorized existing memories/notes/proposals before drafting.

Existing Agency versions and project snapshot/portable projection/import/remapping preserve the process configuration. Copying an agency remaps copied participants, disables processing, and leaves knowledge destinations requiring explicit configuration in the receiving project. Reinstalling the seed preserves user edits.

## Implementation evidence

| Outcome | Source |
| --- | --- |
| Editable persisted contract and refined seed routes | `src/server/shared/types/conversation-processing.ts:8`, `:160` |
| Ordinary agency/participants/step/trigger installation | `src/server/lilka/agencies/outbound/seed/conversation-processing.seed.ts:38` |
| Independent subject and scoped consequence questions; score semantics | `src/server/lilka/agencies/domain/conversation-processing.ts:6` |
| Configured decision invocation, original context, partial persistence | `src/server/lilka/agencies/application/services/conversation-processing.service.ts:105` |
| Stable consequence keys, rejection retention and reconciliation requirement | `src/server/lilka/agencies/application/services/conversation-processing.service.ts:252` |
| Source-aware proposals, novelty bound, explicit advisor call and reported usage | `src/server/lilka/agencies/application/services/conversation-processing.service.ts:485` |
| Review prevents stale source/policy or target application | `src/server/lilka/improvements/domain/services/improvement-proposal-applier.service.ts:43` |
| Actual project store reads/writes and version conflict detection | `src/server/lilka/improvements/domain/services/memory-proposal-target.service.ts:30` |
| Portable references rather than host-local participant IDs | `src/server/shared/portable/conversation-processing.schema.ts:1` |
| Trigger-source tool boundary | `src/server/lilka/tools/outbound/tools/lilka/conversation-processing.tools.ts:1` |

## Deterministic gates and what they prove

Latest focused domain/processing/versioned-proposal gate: **25 passed, 0 failed, 109 assertions**. This includes the final pre-eligibility reconciliation correction. Earlier field-only TypeORM metadata update retest: **15 passed, 0 failed, 77 assertions**.

```sh
bun test \
  test/unit/server/lilka/modules/agencies/domain/conversation-processing.test.ts \
  test/integration/server/lilka/agencies/conversation-processing.integration.test.ts \
  test/integration/server/lilka/improvements/versioned-proposals.integration.test.ts
```

Decision and writer answers in the persisted processing fixture are controlled test doubles. The SQLite entities, source loading, policies, handoff, proposal creation, idempotency, partial retry and review guards are actual application components. These tests establish control behavior, not Jev understanding:

- Simultaneous decision/complaint with independent subjects and one memory plus one instruction proposal: `conversation-processing.integration.test.ts:209`.
- Both subjects relevant but durable consequence only for A: `:243`.
- Source over budget calls no engine; novelty candidates over budget add no engine or writer call: `:254`, `:357`.
- Decision-only records clear missing capability with zero generative calls; trivial evidence uses one decision call and zero delegations: `:275`, `:294`.
- Partial failure retries only failed consequence, preserves successful proposal: `:308`.
- Prior equivalent information suppresses a new-message duplicate; pending and rejected original consequences remain stable after appended acknowledgment even when novelty returns yes: `:364`, `:390`.
- Changed-context pending proposal cannot Apply; status/content remain unchanged: append test and durable-yes → retraction → durable-no test at `:420`. Reconciliation runs before classification, including when no destination remains eligible.
- Writer handoff contains original later correction; malicious source cannot change project, destinations or tool permission: `:447`.
- Cross-project source, inactive automatic processing and self-generated source reject before inference: `:468`.
- Reinstall retains customized rules, participants and activation: `:493`.
- Editable `expectedResult` reaches the actual advisor handoff unchanged: first persisted processing test.

Additional gates before the final isolated fixes:

- Eight-file processing/target/schema/tool suite: **31 passed, 0 failed, 115 assertions**; subsequent additions are in the current gate above.
- Portability/project snapshot/reference/version/tool regression set: **28 passed, 0 failed, 111 assertions**.
- Real isolated ai-memory `2.0.3` test: absent target, applied body readback, idempotent replay and stale overwrite rejection all passed (`test/integration/server/lilka/improvements/memory-proposals-real.integration.test.ts:15`).
- Existing effective instructions test proves global auto-apply cannot bypass `requiresReview`, target drift blocks old proposal, and a newly reviewed current-version proposal applies exactly once (`test/integration/server/lilka/improvements/versioned-proposals.integration.test.ts:15`).
- Snapshot → actual portable files → import → reference remap roundtrip retains customized processing policy (`test/integration/server/lilka/agencies/conversation-processing-portable.integration.test.ts:15`).

## Real local writer and actual reviewed application

Command:

```sh
LILKA_PROCESSING_REAL_WRITER=1 bun test test/integration/server/lilka/agencies/conversation-processing-real-writer.integration.test.ts
```

**1 passed, 0 failed, 17 assertions** with LM Studio `qwen/qwen3-4b` at `127.0.0.1:1234`. The unmodified refined seed writer instructions were used; the test only supplied its explicit engine and temperature. Jev HTTP responses were controlled protocol fixtures, clearly separate from actual generative inference. The actual advisor executor enforced its persisted grant and bounded context. Actual proposal/review services and actual ai-memory performed mutations only in an ephemeral project; both effective targets were read back after authorized Apply. No production memory or instructions were changed.

Measured process run: **9,831 ms**, **2 decision fixture requests**, **2 actual generative requests/delegations**, **2,154 reported input tokens**, **561 reported output tokens**. These are representative single-run measurements, not performance guarantees. Trivial control fixture processing required one decision call and no writer; there is no measured real-Jev trivial latency.

Resulting memory retained only adoption of the evidence checklist before staging releases. The instruction proposal was:

> Ensure all required information is requested without repeating previously answered clarifications within the same task.

Both were pending before review, then applied to the real isolated project memory and agent instructions. Exact output and metrics are preserved in `conversation-processing-real-writer-evidence.json`. Earlier weaker output-contract variants failed semantic assertions (unnecessary recap or failure to address repeated clarification); the editable seed output contracts were refined before this passing run. A single passing synthetic local-model scenario does not establish universal semantic accuracy.

## Remaining limits and explicit nonclaims

- T3/T4 did not validate real Jev inference. The environment lacked its credential; protocol fixtures do not satisfy that integration requirement. The broader feature's real Jev validation remains open until the credential is configured.
- Actual Kiro/Cursor integration evidence belongs to the runtime worker/root report, not these processing fixtures. This document does not claim the processing agency ran on either ACP.
- The tool registration and ordinary graph/trigger composition are present; these T3/T4 tests do not claim a real-Jev-triggered agency graph end-to-end run.
- Event granularity is the configured bounded message window, with each focal message evaluated in that full window. Several independent consequences may reference the same event; semantic extraction of several separately editable sub-message spans is not implemented.
- Changed-context pending consequences are explicitly blocked for reconciliation rather than silently rewritten. The previous artifact can be reviewed/rejected and a new correction message can produce its own scoped consequence.
- The existing knowledge note review path is reused. T3/T4's strongest real mutation proof covers memory and instructions; it does not claim broad Knowledge Lab semantic validation.
- No blanket “no regressions” claim is justified by these gates. The root/verifier records wider selected regression, browser, build and engine evidence separately.
