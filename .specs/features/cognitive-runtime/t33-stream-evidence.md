# T33 streamed terminal outcomes — PASS

Before any substantive output, error finish rejects as cognitive_engine_generation_failed, while empty stop/EOF or whitespace-only output rejects as cognitive_engine_empty_output. The existing route authorizes any retry/fallback; without the error trigger a second listed engine is not called. Buffered metadata from the failed attempt is discarded. Reasoning is visible output but cannot replace a final answer or tool call.

After visible text, reasoning or a tool call, an invalid terminal outcome propagates with error_after_output and no replay. No failed engine emits completed, and raw provider error text is absent from telemetry. The same checks apply to terminal chunks and EOF.

- RED: `/tmp/lilka-cognitive-t33-stream-red.log`: 14 existing tests pass, 11 new tests fail.
- GREEN: `/tmp/lilka-cognitive-t33-stream-green.log`: 25 pass / 97 assertions.
- Clean affected runtime/integration gate: `/tmp/lilka-cognitive-t33-clean-regression.log`: 55 pass / 263 assertions / 6 files.
- Clean full check and build: `/tmp/lilka-cognitive-t33-clean-check.log`, `/tmp/lilka-cognitive-t33-clean-build.log`, both exit 0, no quality baseline changes.
- Independent unchanged reproducers all exit 0: `/tmp/lilka-cru-stream-error-repro-after.log`, `/tmp/lilka-cru-empty-stop-repro-after.log`, `/tmp/lilka-cru-empty-eof-repro-after.log`.

Assertion evidence: test/unit/server/lilka/modules/cognitive-runtime/cognitive-model-router.test.ts:320 checks recovered second-engine text, exact engine order and requested/rejected/fallback/requested/completed lifecycle; :329 checks terminal failure with no fallback; :345 checks published text/tool call failure without replay; :362 checks reasoning-only terminal rejection. Source retains existing cancellation/deadline handling and provider configuration.
