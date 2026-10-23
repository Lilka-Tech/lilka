# PERF42 — reproduced before transport fix

Command: `bun --no-env-file test/harness/desktop/runner/run-isolated-tests.mjs test/harness/desktop/scenarios/agents/transport-retention-baseline.test.ts`

Result: 1pass/8assert, real private fileSQLite + ExecutionJournalService + ConversationGenerationRunService + installed Fastify/tRPC. Evidence `/private/tmp/lilka-quality-WvBqPR/artifacts/output.log` and `test-suite.json`.

The actual serialized Web Response was held at Fastify onSend with nonempty unread body, while replay retained-byte credit had already returned to baseline (delta0). Releasing the barrier delivered all76008 expected canonical characters. No model/provider/inference was called. The source readReplayPage remained the pre-transport implementation.

The initial60000-character seed exceeded the existing trace sanitizer's20000-character event bound; fixture corrected to19000-character strings before the successful proof. Sanitizer and oracle were unchanged. The first H01 invocation used Node accidentally; it failed before tests because this runner expects Bun flags. The successful proof used Bun with --no-env-file.

Historical repro source is stored as transport-retention-baseline.before.ts.txt here. It deliberately asserts old broken behavior and is not a permanent regression. Its replacement `test/harness/desktop/scenarios/agents/transport-replay-http.test.ts` asserts the reverse: page credit remains held while actual serialized response/body exists, and is released only after real transport/handler/producer settlement. Keep both historical evidence and the new positive regression.
