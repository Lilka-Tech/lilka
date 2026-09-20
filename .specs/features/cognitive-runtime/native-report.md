# Native/history/desktop validation: PASS on macOS arm64

Executed **53 Bun tests with 473 assertions, 28 Rust unit tests**, and the rebuilt desktop runtime smoke. No failures or skips remain in the commands listed below. Runtime rebuild used cached local native dependencies and Bun bundling; no Electron application packaging, benchmark, soak, external model or external API credential was used.

## Reproduced and corrected regressions

### Desktop server could not boot

Freshly rebuilding `dist-lilka-runtime` from current source caused Nest to stop before `/health`: `UnknownDependenciesException` for `ElectronSafeStorageAdapter`, dependency index 0 (`Object`). TypeScript's optional structural constructor argument was not marked optional for Nest.

`src/server/lilka/secrets/outbound/adapters/electron-safe-storage.adapter.ts:19` now applies `@Optional()`. Lazy Electron loading and fail-closed encryption behavior remain intact. New test `test/unit/server/lilka/secrets/electron-safe-storage.adapter.test.ts` recreates the bundled Object metadata, compiles the Nest provider without Electron, asserts unavailable encryption/refusal to persist a plaintext value, and checks explicitly supplied safeStorage round-trip. Metadata is restored after the test.

Preserved failing reproduction: `native-secret-before.log`. Passing unit gate: `native-secret-catalog.log`. Current runtime rebuild and full smoke: `native-desktop-build.log`, `native-desktop-smoke.log`.

### Opt-in real-provider tests still assumed removed MemPalace execution and obsolete fixture signatures

The current catalog rejects `MemoryBackendKind.INVESTIGATIVE`; the enum remains for legacy data compatibility, but it is not a selectable/installed runtime contract. `history-real-providers.integration.test.ts` and `history-reassessment-real-providers.integration.test.ts` still tried executing it. Both now exercise the supported real ai-memory backend. The three declared tests remain, with operational isolation, typed readback, provenance reuse/rejection, deletion authorization, durable replacement/removal, lease checks and restart recovery assertions preserved. Retired MemPalace-only branches were removed as directed; unsupported-backend rejection is verified by the existing catalog unit test.

The reassessment fixture additionally passed `history` into the new `CurationBatchService` constructor slot and returned a raw task instead of the current `{ task }` envelope. It now instantiates the real batch service and returns the actual use-case shape. Expected `partial`, persisted unknown application intent, no duplicate mutation, successful resume and completed state assertions are unchanged.

Preserved before logs: `native-real-provider-before.log`, `native-reassessment-before.log`. Final real local provider gate: `native-real-providers.log`, **3 passed / 99 assertions**. Installed local binary: `/Users/caleul/.lilka/runtimes/memory/operational/2.0.3/ai-memory`. All records lived in fresh temporary stores and SQLite databases; no model generation or API key was needed.

### Follow-up fixture quality correction

The Jev persisted harness's per-question choice dispatch was split into a small routing function and fixed choice table. No scenario changed. Its eight persisted E2E cases passed again (`jev-e2e-after-refactor.log`). This repeat is not counted in the native totals.

## Executed gates

Paths below are relative to the repository root. Logs are under `/tmp/lilka-global-checks/`.

| Command / enabled suite | Result | Log |
|---|---|---|
| `bun run test:bounded -- cargo test --offline --manifest-path src/infrastructure/native/harness-fs/Cargo.toml` | 16 Rust pass, 0 ignored | native-harness-cargo.log |
| Same command for `src/infrastructure/native/computer-use/Cargo.toml` | 4 Rust pass, 0 ignored | native-computer-cargo.log |
| Same command for `src/infrastructure/native/test-runner/Cargo.toml` | 8 Rust pass, 0 ignored | native-runner-cargo.log |
| `LILKA_CHECKPOINT_NATIVE_BINARY=$PWD/output/native/harness-fs/harness-fs.node LILKA_HISTORY_OBSERVER_TEST=1 bun run test:bounded -- bun test test/integration/server/lilka/history-observer-timing.integration.test.ts` | 14 pass / 123 assertions | native-observer.log |
| Same native binary env, `bun run test:bounded -- bun test` with `history-checkpoint-native`, `history-storage-process-race`, `history-storage-inventory`, `history-storage-admission` integration files | 9 pass / 117 assertions | native-storage.log |
| Same native binary env with `history-desktop-spool`, `history-private-storage`, `history-status-outbox`, `history-status-delivery` integration files | 17 pass / 100 assertions | native-spool.log |
| Same native binary env plus `LILKA_NATIVE_LOCK_TEST_BINARY=$PWD/src/infrastructure/native/harness-fs/target/debug/deps/lilka_harness_fs-5a60a429a721e328`, `history-storage-busy-native.integration.test.ts` | 1 pass / 5 assertions | native-busy.log |
| `LILKA_HISTORY_CRON_TEST=1 bun run test:bounded -- bun test test/integration/server/lilka/history-scheduled-restart.integration.test.ts` | 1 pass / 7 assertions; real minute tick after SQLite reopen | native-cron.log |
| `LILKA_HISTORY_REAL_PROVIDERS=1 bun run test:bounded -- bun test test/integration/server/lilka/history-real-providers.integration.test.ts test/integration/server/lilka/history-reassessment-real-providers.integration.test.ts` | 3 pass / 99 assertions | native-real-providers.log |
| `LILKA_HISTORY_PACKAGED_RUNTIME=$PWD/dist-lilka-runtime bun run test:bounded -- bun test test/integration/server/lilka/history-packaged-native.integration.test.ts` | 1 pass / 11 assertions | native-packaged.log |
| `bun run test:bounded -- bun test test/unit/server/lilka/secrets/electron-safe-storage.adapter.test.ts test/unit/server/lilka/modules/memories/domain/services/memory-runtime-catalog.service.test.ts` | 7 pass / 11 assertions | native-secret-catalog.log |
| `bun run test:bounded -- bun run build:desktop-runtime` | PASS; current-source runtime rebuilt | native-desktop-build.log |
| `bun run test:desktop-runtime` | PASS; core 79.5 MiB, Copilot 263.2 MiB | native-desktop-smoke.log |
| `bun run test:bounded -- bunx tsc --noEmit --pretty false` | PASS | native-typecheck.log |
| Biome with repo config over five edited/new files | PASS, no fixes remaining | native-format.log |

The lock test executable is produced by `cargo test` and its exact filename appears in the harness Cargo log; derive the filename again if the compiler/config changes.

## Proven runtime behavior

- Native file containment rejects redirected stores and SQLite recovery siblings; checkpoint content and bounded binary reads cross the real Node-API boundary.
- Concurrent writers respect physical storage quotas; lock contention prevents writes until the native lock-holder exits, and unrelated owners remain independent.
- Desktop spool and status outbox preserve identities across restart and lost HTTP receipts, deliver only currently authorized generations, and expire offline content.
- Observer timing tests use a synthetic Electron/capture host plus the actual native filesystem. They do not capture the user's screen or claim real accessibility permission coverage.
- Scheduled reassessment reopens its on-disk SQLite database, restores consent, and dispatches from the actual minute clock.
- Real ai-memory process tests preserve user isolation and provenance and recover durable unknown mutation intents after provider/SQLite disconnect without a second mutation.
- Desktop smoke validates bundled native addon loading, bundled Copilot executable version, health with fresh and existing DBs, dynamic endpoint reporting, project CRUD, PDF extraction/retrieval, theme bootstrap, filesystem root isolation, and PTY creation/write/resize/destroy.

## Remaining platform limits

Linux-only opt-ins `LILKA_HISTORY_LINUX_ISOLATION`, `LILKA_HISTORY_LINUX_PROVIDERS`, and `LILKA_HISTORY_LINUX_AX` are guarded by `process.platform === 'linux'`; they were not claimed as Mac validation. Windows native behavior also requires its platform runner. Actual desktop UI/screens and Cursor/Kiro flow review are owned by the separate UI agent. No real Jev quality/performance or external LLM behavior is claimed.

## Source changes and generated artifacts

Source changes owned by this follow-up:

- `src/server/lilka/secrets/outbound/adapters/electron-safe-storage.adapter.ts`
- `test/unit/server/lilka/secrets/electron-safe-storage.adapter.test.ts` (new manifest entry)
- `test/integration/server/lilka/history-real-providers.integration.test.ts`
- `test/integration/server/lilka/history-reassessment-real-providers.integration.test.ts`
- Small choice-dispatch simplification in `test/fixtures/cognitive-runtime/persisted-runtime-harness.ts`

No commits were made by this worker. Existing `src/infrastructure/native/test-runner/src/junit.rs` changes were preserved. The new temporary Cargo target under `src/infrastructure/native/computer-use/target` was moved to `/tmp/lilka-global-checks/native-computer-use-unit-target`, preserving the evidence without adding build artifacts to the source diff. Current desktop output remains in the ignored `dist-lilka-runtime` directory. All suite-owned stores and subprocesses use their normal teardown.
