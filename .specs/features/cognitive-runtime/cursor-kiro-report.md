# Cursor, Kiro and browser validation

Status: complete for the local browser/UI scope. The repository-default Chromium entrypoint passed **222/222**, and the separate ACP UI stub suite passed **2/2 concurrently** with the Code harness. Both used `--retries=0`, with zero failures, flaky tests or skips. Full Firefox passed **222/222** before the infrastructure-only isolation repair and final test-helper refinement; afterward the focused Firefox suite passed **10/10** and three deterministic Chromium race regressions passed **15/15** (five repetitions each). Failed diagnostic runs below are preserved and are not reported as green. Root owns the separate global unit/integration/typecheck/quality gate and canonical regression/spec records.

## Real reviewer invocations

The installed `/Users/caleul/.local/bin/cursor-agent` and `/Users/caleul/.local/bin/kiro-cli` were invoked using their existing authenticated sessions. Help/status discovery preceded invocation (`cursor-agent --help`, `status`; `kiro-cli --help`, `--help-all`, `chat --help`, `whoami`). No app-under-test API token was needed, and no credential is included in this report.

Both tools performed initial source review, then screenshot review, then a final delta review after the actual narrow-layout fix and stronger browser assertions. Delta review argv and exact human prompt are reproducible in `/tmp/lilka-global-checks/run-ui-delta-reviews.py` and `/tmp/lilka-global-checks/ui-delta-review-prompt.txt`:

```sh
python3 /tmp/lilka-global-checks/run-ui-delta-reviews.py cursor
python3 /tmp/lilka-global-checks/run-ui-delta-reviews.py kiro
```

The script uses Cursor `--print --mode ask --trust --output-format text --workspace /Users/caleul/Documents/Work/Projects/lilka` and Kiro `chat --no-interactive --trust-tools=fs_read`. The prompt permits only source/log/image reads and forbids edits, shell, services, secrets, remote app APIs and benchmarks. Logs: `cursor-initial-review.log`, `kiro-initial-review.log`, `cursor-final-review.log`, `kiro-final-review.log`, `cursor-delta-review.log`, `kiro-delta-review.log`.

Both final reviewers actually opened all five requested PNGs with their image readers and independently confirmed: full 390px agent row; visible invalid-JSON feedback; loaded post-delete Guides; project menu with checked item; restored panels/composer with no lingering tooltip. Both concluded **no remaining concrete regression in their inspected scope**. Kiro retracted its initial incorrect claim that strategy orchestration never branched after reading AiAdapter/middleware. Cursor's earlier banner/default concerns were rejected by the actual resolver, product intent and new assertions. Its crop concern led to the confirmed vertical crop repair below. Initial Cursor memory-injection concern was forwarded to root for runtime validation; it is not resolved by screenshots.

## Isolation and browser

Firefox headless uses the repository's installed `@playwright/test` and browser, as the user explicitly requested E2E files. CLI-wrapper discovery hit the repo's Bun-only npm override syntax and then a different required Firefox revision from `/tmp`; using the existing runner avoided changing dependencies.

Three separate Nest test containers (chat, agency, Code) use real tRPC and **SQLite `:memory:`**, via `test/shared/lilka-sqlite-test-db.ts`; these are Nest dependency-injection containers, not Docker or production databases. Each process has its own in-memory database. Chat uses a `mkdtemp` project folder; Code cases create and clean temporary git repos. The two-project switcher test creates an isolated temporary git folder/project and deletes both in `finally`.

The first default Chromium attempt exposed shared writable test state/cache. The harness owner repaired all four servers (chat, agency, Code and ACP UI) to initialize a private data directory and Vite cache before setup imports. The final standard runner started all four servers with private state. `/tmp/lilka-global-checks/ui-four-servers-isolated.json` captured simultaneous listeners on 5174/5175/5176/5178 at `2026-09-19T10:32:53.335432Z`; ACP ran during the Code phase. No shared-cache failure recurred.

An earlier Code test process (PID 96093) had written the operational computer-history bridge. Process/startup evidence established ownership; root removed only that stale test-owned bridge and recovered the legitimate development backend. The final validation used a new baseline for its bridge (owner PID 36298), then proved unchanged PID, modification time, size and SHA-256 both during four-server concurrency and after completion. No token value was printed or included in artifacts. Details are in `owned-process-evidence.md`, `ui-operational-bridge-baseline.json`, `ui-four-servers-isolated.json` and `ui-final-cleanup.json`; root owns `development-bridge-recovery.json`. No backup of a bridge predating the test overwrite was available, so recovery is not described as restoration from backup.

`MockAiAdapter` isolates browser streaming. Browser cases prove saved settings, real DB readback, rendered tools, workflow UI and persistence. They do not prove Jev decision effects: those are covered by T7's actual-adapter/local-HTTP stub integration tests. No real Jev, generative-model token or benchmark is used.

## Commands and results

```sh
bun run test:bounded -- playwright test --config src/infrastructure/repo/playwright.strategies.config.ts
# 10/10 passed (strategies + harness), ui-focused-final.log.
bun run test:bounded -- playwright test --config src/infrastructure/repo/playwright.strategies.config.ts harness-layout
# 3/3 passed after adding loaded-region persistence assertion, ui-harness-loaded-final.log.
bun run test:bounded -- playwright test --config src/infrastructure/repo/playwright.strategies.config.ts harness-layout --grep 'project switcher and sliding'
# 1/1 passed after settled menu/sidebars capture, ui-menu-settled.log.
bun run test:bounded -- bun test test/unit/client/lilka/features/chat/agent-msg-comment-wiring.dom.test.tsx test/unit/client/lilka/features/chat/context-window-control-focus.dom.test.tsx test/unit/client/lilka/features/projects/HarnessGeneralContent.refresh.dom.test.tsx
# 7 passed / 26 assertions, ui-dom-fixes.log.
bun run test:bounded -- bun test test/unit/client/lilka/features/console/views/AgentsView/config-tab-decision.dom.test.tsx test/unit/client/lilka/features/memories/history-panel-ingestion-editor.test.ts
# 5 passed / 34 assertions, ui-config-unit.log.
LILKA_TEST_TIMEOUT_MS=1200000 LILKA_TEST_MAX_RSS_MIB=6144 LILKA_TEST_MAX_PROCESSES=70 bun run test:bounded -- playwright test --config /tmp/lilka-global-checks/full-ui.config.ts --project code
# 52 passed / 1 failed: Monaco synthetic insertText duplicated input; ui-code-fixed.log.
LILKA_TEST_TIMEOUT_MS=600000 LILKA_TEST_MAX_RSS_MIB=6144 LILKA_TEST_MAX_PROCESSES=70 bun run test:bounded -- playwright test --config /tmp/lilka-global-checks/full-ui.config.ts --project code --grep 'edits project code'
# Same exact disk assertion passed with normal keyboard events; ui-monaco-keyboard.log.
LILKA_TEST_TIMEOUT_MS=2400000 LILKA_TEST_MAX_RSS_MIB=6144 LILKA_TEST_MAX_PROCESSES=70 bun run test:bounded -- playwright test --config /tmp/lilka-global-checks/full-ui.config.ts
# First 222 run: 221 passed/1test-race failure (12.2 min), ui-global-final.log.
# After fixing and reproducing that case 5/5: clean final 222/222 passed (11.7 min), ui-global-verified.log.
# JSON stats: expected 222, unexpected 0, flaky 0, skipped 0, duration 700669.878ms.
```

`full-ui.config.ts` imports the tracked base config, overrides Firefox, sets retries 0, uses 1 worker, writes `output/playwright/full-suite-results.json` and failure traces. `ui-full-inventory.log` lists 222 tests / 34 files. The first 222 run completed all 53 Code and 25 Agency tests successfully. Previous counts 218/220 omitted the new real project-navigation case and/or two of the three existing Work smokes now added to the main config. Old interrupted/failed runs (`ui-full-initial.log`, `ui-full-final.log`, `ui-code-fixed.log`, `ui-global-final.log`) must never be presented as green. The successful full Firefox run reran all 222 against the fixed product source. Final Chromium below additionally proves the later infrastructure and test-helper repairs.

Focused formatting used `biome check --config-path src/infrastructure/repo/biome.json --write` and passed; global `git diff --check` passed. Root runs the final full formatter/lint/typecheck gates. Locale owner reports i18n 9 tests / 16,378 assertions passed with no allowlist widening.

## Flow inventory and evidence

| Flow | Assertion source |
| --- | --- |
| Three strategies on the same Agent | `chat/execution-strategies.e2e.test.ts`: exact persisted ID/strategy/backend/mode and reload controls |
| Legacy default and null strategy with authority | No-backend defaults to System2Only; configuring Fake+Authority with null strategy resolves System2First; clearing backend resets mode |
| Invalid decision policy | Save `{thresholds:{default:0.91}}`, input invalid JSON, error visible, original stored object unchanged |
| Responsive settings 1440/820/390 | Strategy control bounds/minimum width; no document overflow; complete agent-row bounds within list |
| Chat streaming/replay | Configured System1First agent, deterministic response visible, reload still displays persisted response |
| Guide types and filtering | Create, rename, reload, slug/name, on-demand filter, delete, loaded-region reload absence; narrow controls visible |
| Switcher and sidebars | Menu checked item and Escape; actual second isolated project navigation/back; hide/restore both panels, settled bounds, composer enabled |
| Tool cards | `chat/chat-fixture.ts` `expectToolCall` asserts actual raw-name title, expanded card and referenced details; 112 chat call sites + 3 Code = 115 |
| Lifecycle, errors, attachments, replay, subagents | Existing chat suites retained; tool assertions strengthened rather than matching fake prose |
| Agency workflows | Sequencing, parallel branches, routing, retries, repetition, cancellation, sub-agencies; existing agency suites |
| Code/editor/workspace | Editor tabs/save/readback, filesystem watch/create/rename/deep paths, file content search, git badges/external commit, panel resizing and attachments, Work agency execution |

Eight extra read-only page navigations covered Guides, Memories, Chronicles, Knowledge, Linked agents, Tasks, Agency Workshop and General settings. `flow-inventory.jsonl` records URLs, visible text and zero pageerrors for all 8. This is page-render evidence, not CRUD evidence for every subsystem.

## Reproduced findings and disposition

1. **Fixed product localization:** missing English compaction-focus messages broke its DOM flow. Added 3 EN messages; retained original focus/request payload checks. Strategy/Guides/Chronicles raw JSX moved into the existing catalog, with PT/ES supplied by the locale owner; no legacy allowlist expansion.
2. **Fixed stale DOM fixtures:** AgentMsg no longer renders generic `Tool Call`; it presents `Run Shell` with raw ID title. The test now expands the real card and checks input/output. HarnessGeneral fake lacked current portable-migration endpoints and incorrectly adopted/moved the test folder; add endpoints, explicit declined-adoption fixture and current portable-root label while preserving old/new path assertions.
3. **Fixed stale E2E tool selectors:** inline tool cards have no mandatory `Show activity details`, and friendly labels replaced raw visible names. Real screenshots showed cards. Shared actual-card/disclosure checks now cover 115 calls without weakening any scenario.
4. **Fixed stale agency form selector:** current primary action is `Run`; Code agency tests and Work smoke used `Run task`. Both now select exact `Run`. Four Work agency flows passed in the fresh Code run.
5. **Fixed confirmed 390px layout regression:** selected Workshop explorer's 200px maximum left the list 24px high while a 54px agent row extended from 152 to 206; list ended 176. `ui-narrow-before.log` is RED with 206 > 176. `HarnessLayout.tsx:62` raises selected narrow explorer maximum to 240px. Same full-row bound assertion is GREEN in `ui-narrow-after.log`, both full browser suites, the focused final suite, and the final screenshot. Cursor and Kiro independently confirm complete row after the fix.
6. **Strengthened screenshot timing:** initial sidebar/menu captures occurred during slide/compositor transitions. Wait complete panel bounds and take stable menu-element screenshot before full-page capture. Move focus to composer and wait tooltip `::after` opacity 0. No source change was needed for these capture effects.
7. **Strengthened deletion persistence:** checking absent Guide name immediately after reload could pass on loading screen. Now wait for loaded Guide-types region before asserting absence; screenshot shows `No custom Guide types yet.`. This was test coverage correction, not a product delete defect.
8. **Adjusted browser input simulation:** existing Work smoke's synthetic `keyboard.insertText` produced duplicated inserted text in Monaco under Firefox. Normal `keyboard.type` events pass the same exact persisted-file assertion. This is classified as a simulation-specific result; real clipboard/IME paths remain outside this smoke and no production fix is claimed.
9. **Rejected prior static hypotheses:** always-on System1First authority/fallback/ACP guidance is intended; null strategy with authority resolves System2First. New browser assertions and resolver/source support this. Kiro's initial no-branch claim was retracted after broader source review.
10. **Fixed streaming-selector race:** in the first 222 run, partial tool failure showed file_read inline before completion regrouped both tools into a closed disclosure. The helper had checked for a group only once before completion, so it never opened the final group. `ui-stream-regroup-before.md` and `.trace.zip` preserve the failure. The helper now re-resolves the current UI presentation and opens only a closed disclosure until the actual tool card is visible; a 250 ms fake chunk delay forces this transition. Waiting only for the composer was insufficient because persistence regrouping occurs later; that discarded attempt is not claimed as a fix. The unchanged failure case with explicit delay passed 5/5 in 24.2s (`ui-stream-regroup-after.log`).

11. **Fixed test-harness cache/state collision:** Chromium initially passed all 144 chat and 25 agency cases, then Code failed before page mount. Its trace shows 504 `Outdated Optimize Dep` for the shared `node_modules/.vite/deps/@react-oauth_google.js` dependency. `ui-chromium-cache-before.trace.zip`, `.md` and `-results.json` preserve the reproduction. All four harnesses now initialize private state and cache directories. The exact default Chromium command subsequently passed 222/222 while ACP UI simultaneously passed 2/2, with four listener processes captured and the real bridge unchanged.
12. **Fixed the remaining tool-card remount race (T11/REG020):** after initial visibility, persistence could remount/collapse the activity before an attribute read that was outside the retry. The entire card lookup, closed-only disclosure expansion, expanded-state assertion, `aria-controls` read and referenced-details assertion now run inside one bounded retry, with short individual timeouts. The helper preserves actual input/output checks and IDs and never intentionally toggles an already-open disclosure. Two additional mock streams pause 250 ms after the first tool result to exercise the transition deterministically. The original multiple-tool, calculate-output and partial-failure cases passed five repetitions each (15/15), followed by the clean 222 Chromium run. The discarded intermediate run is preserved in `ui-card-remount-before.log`, `.trace.zip`, `-results.json` and `-exits.json`; it is not green. No product runtime was changed for this repair.

## Visual inspection

This agent opened current PNGs with `view_image`: `execution-strategy-1440.png`, `820.png`, `390.png`, `execution-strategy-chat.png`, `invalid-decision-policy.png`, `guides-390.png`, `guides-after-delete.png`, `workspace-sidebars.png`, `project-switcher.png`, `project-switcher-menu.png`, and `flow-resources-guides.png`. At 390px the whole selected agent row now fits, labels/controls stack, help wraps and Guide action controls remain available. The loaded delete screen, invalid policy feedback, open switcher, settled sidebars and enabled composer are visible. Paths are under ignored `output/playwright/`.

## Limits and pending external validation

Real Jev calibration/network behavior, actual ACP/Copilot execution, remote cloud subscriptions, OAuth/MFA, marketplace purchases, recording hardware and other real remote providers remain unvalidated externally. No benchmark ran. The chat harness intentionally lacks GitStatusModule and has an empty folder, so `Git status unavailable`/`No visible files` in chat screenshots is not a production finding; the separate Code suite verifies real Git/filesystem behavior. Code Vite's cloud subscription proxy targets an absent localhost3001 service; local agency flows complete, but cloud subscription delivery is not claimed. Responsive selected-agent bounds use a one-agent fixture; long scrolling lists and native Electron window behavior are outside these screenshots.

A separate preexisting contract hypothesis remains open: createProject without a folder returned 500 wrapping a BadRequest although its DTO appears optional. This is not a switcher defect. The switcher test uses a valid temporary git folder and passes; no create-project behavior was changed. Three React setState warnings appeared during concurrent HMR earlier in the session; none recurred in the frozen-source clean Guide flows, so they are recorded as inconclusive development evidence rather than a reproduced product regression.


## Final commands and results

The tracked main config defaults to Chromium; browser compatibility is measured separately. Installed Chromium was confirmed before invoking the normal repository entrypoint. `/tmp/lilka-global-checks/run-isolated-browsers.py` starts the first command and starts the second when the Code phase begins:

```sh
PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/lilka-global-checks/ui-chromium-isolated-results.json LILKA_TEST_TIMEOUT_MS=2400000 LILKA_TEST_MAX_RSS_MIB=6144 LILKA_TEST_MAX_PROCESSES=70 bun run test:e2e --retries=0 --reporter=list,json --output=output/playwright/chromium-isolated-traces --trace=retain-on-failure
PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/lilka-global-checks/ui-acp-concurrent-results.json LILKA_TEST_TIMEOUT_MS=2400000 LILKA_TEST_MAX_RSS_MIB=6144 LILKA_TEST_MAX_PROCESSES=70 bun run test:e2e:acp-ui --retries=0 --reporter=list,json --output=output/playwright/acp-concurrent-traces --trace=retain-on-failure
```

| Evidence | Passed | Fail / flaky / skip | Duration | Result artifact |
| --- | ---: | --- | ---: | --- |
| Full Firefox, fixed product source before isolation/T11 | 222 | 0 / 0 / 0 | 700,669.878 ms | `ui-firefox-results.json` |
| Final focused Firefox, after isolation/T11 | 10 | 0 / 0 / 0 | 49,131.143 ms | `ui-t11-focused-firefox-results.json` |
| Three deterministic T11 cases, Chromium, five repetitions | 15 | 0 / 0 / 0 | 46,408.132 ms | `ui-t11-repeat-results.json` |
| Final default Chromium, after all repairs | 222 | 0 / 0 / 0 | 513,173.989 ms | `ui-chromium-isolated-results.json` |
| Separate ACP UI stub suite, concurrent with Code | 2 | 0 / 0 / 0 | 1,366.186 ms | `ui-acp-concurrent-results.json` |

All table artifacts are under `/tmp/lilka-global-checks/`. Final Chromium started `2026-09-19T10:26:54.769Z`; ACP started `10:32:53.176Z`. `ui-isolated-browser-exits.json` records both exit codes 0. Logs are `ui-chromium-isolated.log` and `ui-acp-concurrent.log`. The exact T11 repeated invocation was:

```sh
PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/lilka-global-checks/ui-t11-repeat-results.json LILKA_TEST_TIMEOUT_MS=600000 LILKA_TEST_MAX_RSS_MIB=6144 LILKA_TEST_MAX_PROCESSES=70 bun run test:e2e --project=chat --grep 'multiple tool calls in sequence render all|partial failure: first tool succeeds, second fails|tool-call with result: shows tool name and output' --repeat-each=5 --retries=0 --reporter=list,json --output=output/playwright/t11-repeat-traces --trace=retain-on-failure
bun run test:e2e:strategies
```

The full configuration contains 222 cases in 34 files: 144 chat, 25 agency and 53 Code. The ACP UI command adds two separate browser cases backed by its local service stub; it does not exercise an external ACP provider. Full Firefox was not repeated after changes confined to isolation and the test helper; the later focused Firefox and complete default Chromium results are reported separately, without relabeling the older Firefox evidence.

Browser JSON copies are preserved as `output/playwright/firefox-suite-results.json`, `chromium-suite-results.json` and `acp-concurrent-results.json`. Full Firefox PNGs are under `output/playwright/firefox-final/`; final Chromium copies are under `output/playwright/chromium-final/`. After the final Chromium run, this agent reopened `execution-strategy-390.png`, `invalid-decision-policy.png`, `guides-after-delete.png`, `project-switcher.png` and `workspace-sidebars.png` from that final directory with `view_image` at original resolution. They show the complete agent row, invalid-policy feedback, loaded empty custom-type state, checked project menu and restored panels/composer. No new concrete visual regression was found in those inspected screens. Cursor and Kiro's final visual review used the same fixed product layout; the subsequent changes were confined to test infrastructure/helper code.

## Completion and cleanup

The 24 tracked UI/source/test files listed in `ui-t11-final-source-fingerprints.json` retained identical SHA-256 values throughout the final run. Both runner sessions completed successfully. Final `lsof` found no listeners on 5174, 5175, 5176 or 5178, and `ps` found no remaining chat/agency/Code/ACP harness server process. Known owned temporary chat project directories were removed; the switcher fixture had already removed its own folder. Cleanup did not glob or delete unknown temporary projects. Private server runtime directories are handled by their owned shutdown cleanup. `ui-final-cleanup.json` records this inspection and confirms the legitimate bridge of PID 36298 retained its baseline metadata and digest. The real development backend was preserved.

This report closes local browser/UI validation and records its actual scope. Real Jev and other external-provider behavior remain the future validation boundary described above. No benchmark was performed.
