# Browser regression evidence — 2026-09-19

This records the regular and focused Playwright regressions supervised by the real-validation workstream. It does not replace the independent verifier or the real provider/inference evidence.

## Executions

| Command | Browser | Result | Log |
| --- | --- | --- | --- |
| `bun run test:e2e` (already started by root; no duplicate run) | Chromium | 223 passed directly, 1 flaky passed on configured retry; 8.0 min | `/tmp/lilka-cognitive-browser-suite.log` |
| `bun run test:e2e:strategies` | Firefox | 12 passed, retries=0; 1.4 min | `/tmp/lilka-cognitive-strategies-browser-suite.log` |
| `bun run test:e2e:acp-ui` | Chromium | 2 passed; 3.5 sec | `/tmp/lilka-cognitive-acp-ui-browser-suite.log` |
| `bun run test:bounded -- playwright test --config src/infrastructure/repo/playwright.config.ts --project=chat --grep 'system_2_only: saves the same agent and survives reload' --repeat-each=3 --retries=0` | Chromium | 3 passed, retries=0; 44.9 sec | `/tmp/lilka-cognitive-strategy-chromium-repeat.log` |

All three commands started by this worker exited 0. The original regular run finished and released its servers before the focused runs. Focused runs were sequential. Test listeners 5174/5175/5176/5178 were absent after teardown. User development port 5173 and LM Studio 1234 were not stopped or changed.

## Initial autosave flake

The first regular `system_2_only: saves the same agent and survives reload` attempt observed all persisted legacy fields unchanged (`executionStrategy: null`, `decisionModelId: null`, `decisionMode: none`) after editing. Its error snapshot also showed the editor section collapsed again. The next attempt passed.

Filesystem timestamps show writes to `src/client/lilka/i18n/en.ts`, `pt.ts`, and `es.ts` at 14:50:09, during this attempt. Root confirmed it removed unused translation keys at that instant while the regular run was active. A Vite reload during the 800 ms debounced save explains the lost pending edit; this is a grounded explanation, not a captured browser reload trace. No trace was recorded for that first attempt.

The same behavior then passed in the clean Firefox suite and three independent Chromium repetitions without concurrent Client writes or retries. No product autosave change, timeout increase, assertion weakening, or retry configuration change was made.

Initial error artifact is preserved at `output/playwright/cognitive-regular-initial/chat-execution-strategies.-317bb-e-agent-and-survives-reload-chat/error-context.md`. Strategy JSON report is `output/playwright/strategy-results.json`.

## Console observations and boundaries

- The regular code/Agency tests logged connection refusals for `cloudTasks.subscribeAgencyCloudTasks` at localhost:3001. The code fixture routes `/api-trpc` to that default Cloud endpoint, while `useAgencyKanban` enables its Cloud subscription whenever live synchronization is enabled. This is an unavailable optional Cloud endpoint in this isolated local harness; no Cloud backend behavior was proved. All affected UI assertions passed.
- The Firefox guide create/edit/delete test emitted one React warning about updating `GuideTypeManager` while `HarnessLayout` renders. Creation, rename, reload, filtering, narrow layout, deletion, and reload assertions passed. Static inspection did not establish an offending render-time update. Those files have no changes from this workstream. The warning is reported as an unresolved diagnostic, not claimed fixed or silently discarded.
- Strategy tests use the actual browser, tRPC, and isolated SQLite with a mock inference adapter. ACP UI uses real components with a stub service. These prove UI/configuration and rendering behavior, not live inference. Actual Cursor/Kiro and LM Studio proof is documented separately in `real-engine-evidence.md`.

## Changed files

No product source, test source, config, dependency, index, or commit was changed by this browser-validation task. This evidence document is scratch-only until root integrates it. Browser-generated artifacts/logs are the only other outputs. Existing dirty work was preserved.
