# Canonical journal-backed transcripts — backend writer validation

The V27 ACP pressure campaign stopped at the existing 8 MiB transcript retention fence. The fixture emitted native output while the application retained complete transcript arrays. This was a bounded capacity failure, not evidence of an unbounded raw-reader queue or a memory leak. The original private database was removed by campaign cleanup; no exact failing tool index is asserted.

The new path keeps the 8 MiB per-run working-set fence and the shared 32 MiB aggregate. A working set externalizes non-control stream parts once its small inline threshold is crossed. Every registered observed/partial/provider array participates in that transition. Protocol controls, errors and failed tool results remain available to runtime decisions. Shared objects are charged as objects plus additional array references. Narrative strings, bounded metadata and newly created copies receive credit before allocation using a non-encoding estimator. ACP mapper and tool-input state have independent bounded ownership and clear after their actual prompt/connection cleanup.

Canonical messages retain either their ordinary legacy inline array or exactly one version-1 `journal-transcript-reference`. A reference contains the exact execution and committed trace-event watermark; task references also identify the input message that owns the model-call family. Its canonical message stores an atomic execution/model-call anchor. A last prepared attempt without payload cannot replace the last pinned batch anchor.

New response batches atomically store a private original JSON representation and a redacted diagnostic representation. The private fields are `canonicalBody`, `canonicalDigest` and `canonicalByteLength`; ordinary ORM selection and append return summaries omit them. The writer verifies original and redacted digests on idempotent retry. A reference never silently promotes legacy redacted batches to original canonical content. Mixed/missing private data fails explicitly. An all-legacy bounded inline fallback is permitted only without an existing canonical reference.

The diagnostic ledger migration permits precisely those three additive columns. It compares the previous signature against the current schema with only those columns removed, accounts only the original-body/digest byte delta, preserves row counts and existing configured limits, and rebuilds the affected triggers inside the schema transaction. Other drift remains an error. Restart and a second migration do not recount old row overhead.

Conversation success/failure, task terminal persistence and persisted inline children adopt committed references under an owner. Inline child terminal identity remains stable. A previously completed canonical assistant wins over late cancellation. The separate orphan-recovery and bounded reader work is documented by its own tests. Context/fallback/compaction consumers must explicitly materialize under context credit, or fail before another inference. Export uses a separate paged spool owned by the parent implementation; public detail pages use the redacted representation with an explicit label.

## Executed local evidence

`backend-writer-focused.log` records 46 passed tests and no failures under the private H01 runner:

- `test/harness/desktop/scenarios/backend/diagnostic-storage-budget.test.ts`: 11 cases in the final ledger retake, including safe total arithmetic and real legacy ledger upgrade, outer transaction rollback, preserved tight quota, exact raw-byte charge, idempotence/reopen and unrelated schema rejection.
- `test/harness/desktop/scenarios/backend/journal-transcript-source.test.ts`: 4 cases, including real SQLite 2,000 × 4,096-byte results represented by a pinned reference, raw/redacted distinction, owner rejection, context preflight and bounded working-set controls.
- `test/unit/server/lilka/modules/execution-traces/domain/services/execution-journal.service.test.ts`: 7 cases, including private original persistence, ordinary-selection/return omission and conflicting original digest rejection.
- `test/unit/server/lilka/modules/messages/domain/use-cases/generate-task-step-message.use-case.test.ts`: 9 cases.
- `test/integration/server/lilka/messages/inline-child-journal.integration.test.ts`: 10 cases, including actual SDK cancellation, held SQL settlement, independent children, connection restart, global principal scope and a 2,000 × 4,096-byte completed inline transcript. The latter keeps one canonical reference and survives a late cancellation without duplicate assistants or terminal downgrade.
- `test/unit/server/lilka/modules/messages/outbound/adapters/acp-tool-input-tracker.test.ts`: 6 cases.

`backend-ledger-final.log` supersedes the ledger slice with 11 passed cases after the final safe-integer guard; no other source changed in that retake.

These are local source/SQLite/SDK-fixture results. They do not establish packaged V28 acceptance. The actual ACP 2,000 × 4 KiB campaign, cancellation/restart, final global typecheck and full CI must be run against the rebuilt package before those variants are accepted. Native Windows/Linux runtime gates remain separate.
