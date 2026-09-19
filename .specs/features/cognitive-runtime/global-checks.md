# Global validation — 2026-09-19

Final gate after the hardening fixes: **PASS for global checks, the complete non-benchmark Bun suite and browser suites**. This includes T10 isolation/goal assertions and T11 Electron mock/streaming assertion corrections. The fresh independent SDD verifier records acceptance in `validation.md`. Scope is the current working checkout: pre-existing user changes remain intact and were included in execution, but unrelated changes are not absorbed into these commits.

## Executed checks

| Check | Result | Evidence under `/tmp/lilka-global-checks/` |
| --- | --- | --- |
| `bun run check` | PASS: runtime policy, typecheck, Biome lint, Knip, dependency-cruiser, repository health | `check-t11-final.log`, `quality-report.md` |
| Complete Bun suite with local PostgreSQL and macOS native/history opt-ins | **5,965 passed, 0 failed, 5 platform skips; 1,119/1,119 batches passed**, all uncached, one attempt | `global-complete-tests.log`, `global-complete-summary.json` |
| Complete Chromium browser suite | **222/222 passed, no retries, failures or skips**, 8.6 minutes | `ui-chromium-isolated.log`, `ui-chromium-isolated-results.json` |
| ACP UI Chromium component harness | **2/2 passed concurrently with Code**, service stub; inline controls and connected-account rows | `ui-acp-concurrent.log`, `ui-acp-concurrent-results.json` |
| Server runner bundle | PASS: 2,145 modules, 7.94 MB entrypoint | `runner-build-final.log` |
| JUnit XML parser | PASS: 1,119 batch testcases, zero failures; valid XML | `global-complete-junit.xml` |
| Real local Jev unit/integration/persisted E2E gate | 120 tests / 423 assertions passed in nine suites | `t7-final.log`, `jev-report.md` |
| Same-Agent three-strategy smoke | PASS, real local HTTP/SSE, SQLite and temporary file effects | `jev-smoke-final.log` |
| Native Rust suites | 30 distinct tests passed: harness-fs 16, computer-use 4, final test-runner 10 | `native-report.md`, `runner-environment-report.md` |
| Desktop runtime rebuild and smoke | PASS: fresh/existing DB, health, projects, PDF, theme, containment and PTY | `native-desktop-build.log`, `native-desktop-smoke.log` |
| Generated router checks | `bun run generate:check` PASS; no generated delta | `generate-check.log` |
| Lilka client, web harness and website builds | PASS | `client-build.log`, `web-harness-build.log`, `website-build.log` |
| Workflow lint and website assets | `actionlint` and `bun run check:website-assets` PASS | `actionlint.log`, `website-assets.log` |
| Dependency audit | `bun audit --production --audit-level=high` PASS; five lower-severity advisories remain | `dependency-audit.log` |
| Firefox | Earlier complete suite 222/222 passed; final-source focused suite 10/10 passed after T10/T11 | `ui-firefox-results.json`, `ui-t11-focused-firefox-results.json` |
| Streaming stability | Three repaired scenarios passed five repetitions each: 15/15 | `ui-t11-repeat-results.json` |
| Actual Cursor/Kiro reviews | Both installed CLIs reviewed source/evidence and five final screenshots; scope and limitations explicit | `cursor-kiro-report.md` |
| Fresh independent verifier | 259 tests / 841 assertions, global check, 27 ACs and eight behavioral mutants killed | `/tmp/lilka-final-verifier/`, `validation.md` |

The quality gate retains score floors 100/94/66.1; final scores are 100/94/66.6. Its accepted baseline contains 121 individually reviewed diagnostics with behavioral assertion references in `quality-review.md`. Biome still emits 439 warnings and 65 informational diagnostics; NestJS Doctor reports four accepted errors and 856 warnings. PASS means the configured gate succeeds, not zero analyzer findings. Score floors, thresholds and test assertions were preserved. Knip additionally recognizes the wire-compatible `DEGRADED` enum member through the existing exception mechanism; that targeted compatibility exception is documented in `quality-report.md`.

## Reproduce the final Bun run

Use a dedicated local test PostgreSQL database. This run used a disposable PostgreSQL 16 container and an isolated database, never application or production data. `DATABASE_URL` is injected only into PostgreSQL-tier children by both runners.

```sh
CI=true LILKA_REGENERATE_MANIFEST=true \
LILKA_TEST_RUN_MUTATION=false LILKA_TEST_EXCLUDE_BENCHMARK=true \
LILKA_TEST_MAX_WORKERS=3 \
LILKA_CHECKPOINT_NATIVE_BINARY="$PWD/output/native/harness-fs/harness-fs.node" \
LILKA_HISTORY_OBSERVER_TEST=1 LILKA_HISTORY_CRON_TEST=1 \
LILKA_HISTORY_REAL_PROVIDERS=1 \
LILKA_HISTORY_PACKAGED_RUNTIME="$PWD/dist-lilka-runtime" \
LILKA_NATIVE_LOCK_TEST_BINARY="<compiled harness-fs test executable>" \
bun run test
```

Provide `DATABASE_URL` through the local test environment. Build the native addons and desktop runtime first; derive the lock test executable from the local Cargo output. The installed operational ai-memory binary was exercised in temporary stores. Full-suite mutation is disabled here because the configured Stryker command targets unrelated knowledge/database suites; the SDD verifier performs scoped isolated behavioral mutations separately. Benchmark is explicitly excluded. Reusable local Jev commands and fixture options are in `test/fixtures/cognitive-runtime/README.md`.

The indexed manifest includes all tracked test files (1,211), including the two new isolation suites. The executed working manifest also includes the user's pre-existing untracked compact-context DTO suite, which remains uncommitted with that work. This distinction does not hide a skipped batch.

## Platform and external limits

Five existing individual tests skip on macOS: Linux synthetic GTK/AT-SPI accessibility, Linux process/descendant launcher enforcement, Linux operational ai-memory restart/isolation, Linux packaged launcher, and the negative OS-enforcement case for an unsupported platform. No test batch was skipped. Windows behavior is not inferred from macOS execution.

Actual Jev compatibility/calibration/latency, remote generative providers, ACP/Copilot execution, cloud subscriptions/OAuth/MFA, hardware capture and native Electron window layouts still need their respective environments. The browser harness exercises real application routing/persistence with fake generation; separate runtime E2E covers actual local Jev wire requests and effects.

Cursor/Kiro noted a pre-existing project-without-folder contract hypothesis (optional DTO versus error response). It is recorded as unconfirmed scope outside the successful temporary-folder project navigation, not classified as a newly reproduced regression. All confirmed regressions and their verification are in `regressions.md`.

An incidental preflight command with an invalid absolute Bun test path unexpectedly started the package runner and was interrupted early. It is not counted as a gate; the last observed batch was skills E2E. Its overwritten log cannot prove absence of benchmark execution in that incidental attempt, although no benchmark was observed. Official global runs explicitly exclude benchmark. See `preflight-review.md` for the exact boundary and the subsequent isolated red/green repro.

The final global Bun run preserved the legitimate development bridge byte-for-byte and retained its owner, mtime and mode (`final-operational-bridge-after-bun.json`). The local development backend had been verified idle, restarted through its existing supervisor and returned healthy with its own bridge before this baseline (`development-bridge-recovery.json`). The disposable PostgreSQL container was stopped after the completed mixed-tier suite; Colima is returned to its original stopped state.

The final concurrent Chromium/ACP run also preserved that legitimate bridge's digest, owner and mtime. All four test servers stopped, owned temporary projects were removed, and all 24 frozen UI/harness source files retained their hashes (`ui-final-cleanup.json`). Final screenshots and both reviewer transcripts are indexed in `cursor-kiro-report.md`.

After the independent report was written, TCL's `lessons.py` recorded project-local candidates L-004–L-008, grounded in the surviving goal mutation, credential-isolation gap, concurrent Vite cache failure, Electron path fake and streaming remount race. Existing lessons were preserved; candidates are not promoted to confirmed guidance without recurrence in another feature.
