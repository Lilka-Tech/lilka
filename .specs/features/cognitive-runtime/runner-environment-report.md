# Database environment isolation — verified 2026-09-19

## Reproduced regression

The global PostgreSQL-enabled run passed its `DATABASE_URL` to every batch. Modules select column types at import time, so SQLite suites received PostgreSQL `jsonb` metadata before opening their own database. `/tmp/lilka-global-checks/global-tests.log` preserves the failures in `test/e2e/marketplace/auth.e2e.test.ts` and `test/integration/server/lilka/tool-publication-version.integration.test.ts`.

## Implemented

- Rust runner removes `DATABASE_URL` with `Command.env_remove` for every tier except exact `postgres`, before spawning the bounded worker. The runner's own environment remains unchanged.
- Node fallback clones the environment and removes the same variable for non-PostgreSQL batches. PostgreSQL receives the original values; all other environment entries remain available.
- Unknown or omitted tiers do not receive a PostgreSQL connection. No production database, entity, or TypeORM behavior was changed.
- New `test/unit/scripts/test-worker-environment.test.ts` verifies the pure environment operation plus the actual Node pool and bounded worker. A temporary child process receives only a synthetic URL, then runs six separate tier probes without mutating the test suite's own environment.
- Rust tests spawn the compiled test executable for six tiers, verify the executed probe count, preserve another variable, and confirm the parent variable is unchanged.

## Validation

All completed with no real external service, external token, or benchmark:

- `bun run test:bounded -- bun test test/unit/scripts/test-worker-environment.test.ts test/unit/scripts/test-shard-filter.test.ts`: **6 tests, 34 assertions passed**, including six nested worker probes. Log: `runner-environment-bun.log`.
- `cargo test --offline --manifest-path src/infrastructure/native/test-runner/Cargo.toml`: **10 tests passed, 0 ignored**. Log: `runner-environment-rust.log`.
- `bunx biome check --config-path src/infrastructure/repo/biome.json test/scripts/lib/test-worker-pool.mjs test/unit/scripts/test-worker-environment.test.ts`: passed. Log: `runner-environment-biome.log`.
- `bun run typecheck`: passed. Log: `runner-environment-typecheck.log`.
- `bun run build:test-runner`: release binary rebuilt successfully. Log: `runner-environment-build.log`.
- Actual rebuilt runner with a synthetic `DATABASE_URL` in its parent environment ran the original marketplace auth E2E, the original tool-publication SQLite integration suite, and a PostgreSQL inheritance probe: **3/3 batches passed, no skipped/cached batch**. Log: `runner-environment-original-regressions.log`; machine summary: `runner-environment-summary.json`; mini manifest: `runner-environment-manifest.json`.

The parent agent should regenerate the canonical manifest to include the new unit test, then run its full PostgreSQL-enabled global check. Source files are ready and were not committed by this worker.
