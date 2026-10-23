# A03 independent review and bounded replay campaign

2026-10-21. No packaged app was launched by this reviewer.

A confirmed terminal race was corrected in ConversationGenerationSubscribeGuardService: a terminal run still present in memory must reach subscribe, which drains its retained window before checking active status. Returning continueLive=live.isActive closed the subscription before unseen terminal chunks could drain. A regression verifies terminal live state does not consult storage and continues subscription.

Independent file SQLite regression conversation-journal-replay.test.ts verifies run-scoped replay, provisional A absent before commit, committed AB exact, an exhausted cursor receiving later C, rejected foreign execution epochs in both directions, rejected ambiguous/missing scope, empty unrelated run, and terminal empty drain. The test uses the real ExecutionJournalService and TypeORM SQLite file in the private H01 environment.

The dedicated --bounded-replay campaign unloads the actual renderer at about:blank after a committed short prefix, emits 24 distinct 16-KiB chunks while the provider remains held, and checks the whole detached prefix in SQLite. It paginates the normal replay API independently, demands exact prefix bytes and liveFromEventIndex > 0 as evidence of real ring eviction. After reopening the renderer it requires an actual HTTP replay response containing the evicted first event, the explicit deferred-preview notice, and bounded DOM text. Final SQLite output must match every byte, retain committed batch IDs/digests, and the strict provider fixture must complete one request. The live UI intentionally does not render the entire large output.

Local H01 validation: 11 tests passed, 57 assertions, four files, 830ms. Artifacts: /private/tmp/lilka-quality-xvngJb/artifacts. Includes three bounded-replay tests, one of which exercises the actual loopback SSE provider fixture and barriers; four guard tests; one SQLite replay test; three CLI mode contracts.

The packaged campaign remains an independent acceptance gate. The 180-second dedicated CLI command is:

    bun --no-env-file test/harness/desktop/runner/quality-smoke-cli.mjs <absolute-app-path> <absolute-receipt-path> --outer-seatbelt-only --bounded-replay

Review notes: provisional bytes can be discarded on cancellation before journal commit, so durable replay must not claim all live bytes were durable. Frontend now treats the journal as authoritative after a gap rather than accumulating a second live queue. Closed input forms are independently driven by the latest-run query, confirmed with the frontend owner; they do not depend on retaining historical closed-input-request chunks.
