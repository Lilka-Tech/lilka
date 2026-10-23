# D05 independent review: context preparation, SQL history, export and P04

Real integration test `test/harness/desktop/scenarios/backend/prepare-context-sqlite.test.ts` instantiates PrepareConversationContextUseCase, ConversationHistoryWindowService, MessagesRepositoryAdapter, ContextCheckpointService and actual SQLite repositories/pointer tables. Only the compressor and model resolver are inert fixture boundaries; the tested paths do not dispatch a model. The logger records SQL.

Found and fixed:

1. Incoming request duplication. Active history is loaded before createUserConversationMessage, whereas lazy canonical history is read after persistence. The latter included the incoming message again alongside currentPrompt. Prepare now receives currentMessageId; the two normal generation callers supply userMessage.id. Canonical history removes that ID.
2. Manual compaction reused checkpoints whose sources were superseded. compactNow now validates the captured durable history before retaining an active checkpoint and restores earlier compacted messages when rebuilding without a usable checkpoint.

Integration assertions cover no checkpoint (one canonical SELECT), valid checkpoint (zero canonical SELECTs), superseded source (one canonical SELECT and summary discarded), incoming once, restoring earlier excluded rows, and manual compaction receiving existingCheckpoint=null with canonical eligible sources. The database independently confirms the current message is persisted and appears in the unfiltered canonical query, so the test covers the lazy-read ordering rather than only a mock input array.

Final H01 regression: 29 tests passed, 225 assertions, 1.418 seconds across prepare-context-sqlite, existing Prepare unit cases, history-sql, export-spool and setup-budget. Artifacts: `lilka-quality-T8v4FG/artifacts`.

P04 retained cleanup singleflight/deadline was re-reviewed; no additional material defect found. Export immutable spool, cancellation ownership and orphan/quotas were re-reviewed; existing adversarial regressions passed.

Remaining interpretation limits: component tests do not replace the final packaged run. Page/detail/export now share MESSAGE_PAYLOAD_FIELDS for model payloads and free-form metadata: authorName, finishReason, contextExclusionReason, supersessionReason and legacyTimestampPrecision. An oversized page field becomes NULL with an explicit presentation.detailAvailable reference; detail rejects before hydration, and export checks the 16 MiB per-row limit before reading content. Stored/canonical data remains unchanged. Contract-limited identifiers, enum fields and timestamps retain their normal projection. Root owns final global typecheck and acceptance reconciliation.

Final metadata-budget regression: 10 tests passed, 167 assertions, 1.51 seconds (`lilka-quality-Y6RJ5U/artifacts`). Includes 500 KiB authorName projected with a presentation reference and bounded page JSON, detail rejection, and a 17 MiB scalar metadata row rejected at export preflight. Sources frozen after these checks; root owns the final global typecheck.
