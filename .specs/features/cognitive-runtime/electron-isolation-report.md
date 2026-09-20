# T11 Electron test fixture

PASS: the complete Electron Main Process suite now passes with the isolated Bun worker environment: 23 tests, 54 assertions, zero failures. All 22 existing cases and their assertions remain unchanged.

The new `LILKA_DATA_DIR` supplied by the test wrapper exercises an existing production branch that calls `app.setPath`. The Electron mock lacked that API, so every case failed before reaching its behavioral assertions. Focused reproduction preserved at `/tmp/lilka-global-checks/electron-isolation-before.log`: 0 pass / 22 fail, all caused by `app.setPath is not a function`.

Only `test/unit/client/lilka/electron/main.test.ts` changed. Its mock now stores paths set through `setPath`, returns those paths through `getPath`, and resets that state between cases. A new test executes the existing Electron bootstrap with a private temporary directory and checks effective values instead of call counts:

- `test/unit/client/lilka/electron/main.test.ts:224`: userData equals `<isolated directory>/electron`.
- `test/unit/client/lilka/electron/main.test.ts:225`: logs equals `<isolated directory>/logs`.
- `test/unit/client/lilka/electron/main.test.ts:226`: bootstrap preserves the selected data-directory setting.

These assertions map to T11 / CRP-23, CRP-26, CRP-27. The test restores its synthetic process environment and cleans its owned directory. No production source, operational environment, credential, or runtime branch was modified or disabled.

Gates:

- `bun test/scripts/run-bounded-command.mjs bun --config=src/infrastructure/repo/bunfig.toml test ./test/unit/client/lilka/electron/main.test.ts`: 23 pass / 0 fail / 54 assertions. Log: `/tmp/lilka-global-checks/electron-isolation-after.log`.
- Biome check with the repository config: PASS.
- `git diff --check`: PASS.
- `bun run check`: EXIT 0, scores 100/94/66.6. Global check evidence: `/tmp/lilka-global-checks/electron-isolation-check.log`.

No commit was created by this worker. Final global test rerun belongs to the root task.
