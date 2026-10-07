# Memory UI redesign and headless regression validation — 2026-10-05

Requested scope: strengthen automated regression coverage, update existing tests and checks, reproduce the Chronicle visual hierarchy in the new memory/engine/learning interfaces, and verify the actual UI with Playwright CLI headless.

## Implementation

- Reused `HistoryPanel`'s Chronicle hierarchy: 18px outer surfaces, 16px inset cards, 20px section titles, softer borders, consistent space and progressive disclosure. `MemorySection` shares the same styling across memory configuration, learning, Improvements automation, proposal lists and review dialogs. The existing Chronicle controls and capture policy remain intact.
- Memory content comes first. The engine opens collapsed with its active name/version visible. Learning feedback is independent, so collapsing the engine does not hide diagnoses. Internal configuration and synchronization JSON are disclosed on demand. Empty candidate pagination reads 0 / 0.
- Memory navigation uses explicit selected/focus states and file icons. The editor becomes one column in narrow windows. Principal injection keeps its native checkbox behavior, styled as a pill switch.
- Improved the common Improvements surfaces and skill/engine proposal review, preserving approval, validation, Escape handling, focus restoration and account protections. The review dialog uses available desktop width and fits a 480px window; proposal filters expose pressed state.
- Adopted React Bits SpotlightCard as a token-based shared surface, with reduced-motion and keyboard-focus behavior. Source attribution and upstream license are stored with the component. No heavyweight animated background or new package dependency was added.
- Headless inspection found the personal settings' fixed 216px project navigation plus 96px settings navigation clipping the memory panel at 480px. The project rail now compacts to icons with accessible labels, and personal settings navigation becomes a horizontally scrollable row in narrow windows. Other settings that use this same layout benefit too.

## Actual browser verification

Playwright CLI, Firefox headless, against `start-memory-learning-ui-fixture.ts`: real isolated Nest application, SQLite and Vite client, not mocked client mutations. No production account, shared project or model quota was used.

The replayable automated journey is `test/scripts/validate-memory-ui-playwright-cli.cjs`. Its 32 assertions passed, including principal/project/user persistence after reload; nested memory creation/tree/search; preview; principal injection off/on persistence; preservation of a dirty engine draft across collapse; prevention of unevaluated activation; independent seeded learning feedback; isolated skill package validation; user/project separation; 760px project and 480px user/dialog bounds; reduced-motion behavior; and zero browser page errors. Three writes are deliberately held before reaching SQLite to verify that editing, navigation and new paths stay protected until the actual write acknowledgement.

The durable result is `memory-learning-ui-regression-2026-10-05.json`. Visual evidence is in `output/playwright`: project before/after, engine, narrow personal page, learning feedback and improvement review. UI test development failures (incorrect role/ambiguous Close locator, async server-confirmed checkbox state and same-value replay) were retained there as attempts; selectors wait for actual server state rather than hiding product failures.

Replay while the owned fixture runs on port 5144, from a directory outside the repository to avoid its existing npm override tag incompatibility:

```sh
LILKA_MEMORY_UI_PORT=5144 bun test/scripts/start-memory-learning-ui-fixture.ts
# In another terminal, replace REPO and CLI with absolute paths.
bun -e 'process.stdout.write(require("REPO/test/scripts/validate-memory-ui-playwright-cli.cjs").toString())' > /tmp/memory-ui-cli-function.txt
CLI -s=memory-redesign open http://localhost:5144 --browser firefox
CLI -s=memory-redesign run-code --filename /tmp/memory-ui-cli-function.txt
CLI -s=memory-redesign close
```

Use CLI `--filename` for the generated function. Passing this long source as an argument caused an immediate runner exit 137; the file interface executes successfully. This is a runner transport limitation, not a browser validation result.

## Checks and integrity

- Client build and `generate:ci` passed. The build reports the existing large-chunk warning.
- The actual runtime/agent UI tests affected by dependency cleanup passed separately: runtime matrix 2 tests / 34 assertions; delegated generation 2 / 2. Agent runtime identity resets deliberately preserve edited selection across unrelated query refreshes; the model-kind effect now declares its actual dependencies.
- Biome now reports zero errors. It still reports inherited warnings/informational diagnostics. Safe source/test formatting and import ordering were applied to explicit files. Generated `temp` scratch output is excluded like existing `dist`/`output` directories.
- Frozen v9 sources retain exact bytes and hash assertions. Formatter/import sorting are disabled only for the eight immutable acceptance files, while parsing/linting remain enabled. Raw evidence JSON receives no formatting rewrite, preserving recorded digests and failures; this does not disable functional checks or change the rubric, baseline or grading.
- Global automated suites and architecture checks are recorded by the separate automated and architecture validation artifacts. Repository-health ratchet results must be read separately; a green browser journey does not imply this global gate passed.

## Independent review and regression fixes

The independent review found three concrete gaps in existing memory/improvement flows, all corrected during this pass:

1. A completed save could clear a newer editor draft while a request was in flight. The memory editor now marks busy state, makes title/body read-only, and disables file navigation/new paths until persistence completes. The account generation guard and server revision checks remain in place.
2. Draft selection could discard a dirty engine document without confirmation. Switching drafts now requires confirming discard; create/rollback actions cannot replace a dirty draft; draft selection/editor are protected while mutations run. Collapsing the panel still preserves edits.
3. Skill validation may automatically apply the package under the configured approval policy. Validation now refreshes proposals and skills, so the review changes to Applied and removes Apply/Reject controls rather than showing a stale pending proposal.

`MemoryMutationGuards.dom.test.tsx` supplies three separate regressions using actual deferred mutation promises: 3 tests / 34 assertions pass. The real Firefox journey additionally holds each memory write before forwarding to the isolated backend, asserts read-only/navigation/new-path guards, waits for an acknowledged successful RPC and settled editor state, and only then reloads SQLite-backed content. This avoids interpreting an in-flight disabled Save button as successful persistence.

The automatic-application branch was exercised separately in the owned fixture: enabling its existing approval setting, validating the synthetic skill package, and reading back Applied with no remaining Apply control. The final screenshot is `output/playwright/memory-skill-autoapply-final.png`; the JSON readback accompanies this artifact. The fixture package is not production data.

The dark theme was also rendered through ThemeContext's stored-theme fallback, checking desktop project and 480px private-memory bounds. This proves token-based rendering, not installation through the Appearance catalog (that unrelated catalog is not part of the isolated chat-server fixture). Readback is `memory-learning-ui-dark-readback-2026-10-05.json`; screenshots are `memory-project-dark-final.png` and `memory-user-dark-narrow-final.png` in `output/playwright`.

## Global quality boundary

The source/runtime/build/test checks are distinct from `check-repo-health`. Structural dependency work removed eight actual cycles and raised Fallow from 66.2 to 67.1, meeting the existing minimum. The unchanged ratchet still rejects new diagnostics from the complete accumulated implementation; the exact multiset is recorded in `memory-learning-quality-ratchet-gap.json`. It includes two diagnostics in strict frozen acceptance sources, so those cannot be edited while retaining the existing acceptance identity. Neither the grading baseline nor health baseline was lowered. This is an open overall completion gate, not a test failure or a claim of universal absence of regressions.

## Final consolidated results

The final complete regression run regenerated the manifest and passed **1280/1280 batches, 1379 files, 7071 tests and 86225 assertions**, with zero failures and 85 explicit conditional skips. Native Cargo tests passed 17/17. These counts include the new mutation-guard tests; focused results are not added again. Exact evidence: `memory-learning-automated-full-suite-complete-2026-10-05.json`.

Typecheck, runtime policy, client build, generation, Biome (zero errors), Knip, dependency-cruiser and diff checks passed. The final `bun run check` still fails solely at the repository-health ratchet: **355 unmatched diagnostics**, categorized as 36 client, 144 other-server, 150 memory/improvements/skills and 25 tests. React/Nest/Fallow scores are 100/94/67.1. This remains an open gate; passing tests does not establish universal absence of regressions.

The light-theme desktop overview was read back from the actual isolated project memory route and captured in `output/playwright/memory-final-overview.png`. The remaining Hook confirmation uses the current explicit Decision graph/executionSequence fixture and checks actual terminal response plus persisted script trace; its final result belongs to the automated regression artifact.
