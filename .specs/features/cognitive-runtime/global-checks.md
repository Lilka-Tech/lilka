# Global validation — 2026-09-19

Author gate after the hardening fixes: **PASS for global checks and the complete non-benchmark Bun suite**. Browser completion and the fresh independent SDD verifier are recorded separately before final acceptance. Scope is the current working checkout: pre-existing user changes remain intact and were included in execution, but unrelated changes are not absorbed into these commits.

## Executed checks

| Check | Result | Evidence under `/tmp/lilka-global-checks/` |
| --- | --- | --- |
| `bun run check` | PASS: runtime policy, typecheck, Biome lint, Knip, dependency-cruiser, repository health | `check-final-quality.log`, `quality-report.md` |
| Complete Bun suite with local PostgreSQL and macOS native/history opt-ins | **5,959 passed, 0 failed, 5 platform skips; 1,117/1,117 batches passed**, all uncached, one attempt | `global-verified-tests.log`, `global-verified-summary.json` |
| JUnit XML parser | PASS: 1,117 batch testcases, zero failures; valid XML | `global-verified-junit.xml` |
| Real local Jev unit/integration/persisted E2E gate | 120 tests / 423 assertions passed in nine suites | `t7-final.log`, `jev-report.md` |
| Same-Agent three-strategy smoke | PASS, real local HTTP/SSE, SQLite and temporary file effects | `jev-smoke-final.log` |
| Native Rust suites | 30 distinct tests passed: harness-fs 16, computer-use 4, final test-runner 10 | `native-report.md`, `runner-environment-report.md` |
| Desktop runtime rebuild and smoke | PASS: fresh/existing DB, health, projects, PDF, theme, containment and PTY | `native-desktop-build.log`, `native-desktop-smoke.log` |
| Generated router checks | `bun run generate:check` PASS; no generated delta | `generate-check.log` |
| Lilka client, web harness and website builds | PASS | `client-build.log`, `web-harness-build.log`, `website-build.log` |
| Workflow lint and website assets | `actionlint` and `bun run check:website-assets` PASS | `actionlint.log`, `website-assets.log` |
| Dependency audit | `bun audit --production --audit-level=high` PASS; five lower-severity advisories remain | `dependency-audit.log` |
| Firefox and Cursor/Kiro | Ten focused browser cases passed; final complete run tracked in `cursor-kiro-report.md` | `ui-global-verified.log` |

The quality gate retains score floors 100/94/66.1; final scores are 100/94/66.6. Its accepted baseline contains 121 individually reviewed diagnostics with behavioral assertion references in `quality-review.md`. Biome still emits 439 warnings and 65 informational diagnostics; PASS does not mean zero advisory findings. No rules or thresholds were disabled to obtain the result.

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

The indexed manifest includes all tracked test files. The executed working manifest also includes the user's pre-existing untracked compact-context DTO suite, which remains uncommitted with that work. This distinction does not hide a skipped batch.

## Platform and external limits

Five existing individual tests skip on macOS: Linux synthetic GTK/AT-SPI accessibility, Linux process/descendant launcher enforcement, Linux operational ai-memory restart/isolation, Linux packaged launcher, and the negative OS-enforcement case for an unsupported platform. No test batch was skipped. Windows behavior is not inferred from macOS execution.

Actual Jev compatibility/calibration/latency, remote generative providers, ACP/Copilot execution, cloud subscriptions/OAuth/MFA, hardware capture and native Electron window layouts still need their respective environments. The browser harness exercises real application routing/persistence with fake generation; separate runtime E2E covers actual local Jev wire requests and effects.

Cursor/Kiro noted a pre-existing project-without-folder contract hypothesis (optional DTO versus error response). It is recorded as unconfirmed scope outside the successful temporary-folder project navigation, not classified as a newly reproduced regression. All confirmed regressions and their verification are in `regressions.md`.
