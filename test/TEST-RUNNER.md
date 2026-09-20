# Lilka test runner

This document describes how Lilka schedules and executes the repository test suite.

## Manifest

`test/test-manifest.json` lists test batches derived from the same roots as the legacy full suite. Regenerate it with:

```bash
bun run test:manifest
```

Set `LILKA_REGENERATE_MANIFEST=true` to force regeneration before a run.

## Rust orchestrator (`lilka-test-runner`)

The Rust binary lives at `output/native/test-runner/release/lilka-test-runner` after `bun run build:test-runner`.

### Build

```bash
bun run build:test-runner
```

Requires the Rust toolchain (`cargo`).

### Wrapper

```bash
bun test/scripts/run-test-runner.mjs <command> [options]
```

The wrapper builds the binary when it is missing, then forwards arguments unchanged.

### Commands

#### `schedule`

Print the batches selected for the current shard as JSON (respects `LILKA_TEST_SHARD_INDEX`, `LILKA_TEST_SHARD_COUNT`, and `LILKA_FULL_SUITE_START`).

```bash
bun test/scripts/run-test-runner.mjs schedule
```

#### `run`

Execute manifest batches with a Tokio worker pool. Each batch runs through the bounded Bun wrapper:

```bash
bun test/scripts/run-bounded-command.mjs bun --config=src/infrastructure/repo/bunfig.toml test --concurrency=N <paths>
```

Outputs:

- JUnit XML: `reports/test/junit.xml` (one `<testsuite>` per batch)
- JSON summary: `reports/test/summary.json`

```bash
bun test/scripts/run-test-runner.mjs run
```

#### `verify-coverage`

Ensure the union of batch `files` matches `totalFiles` and that `totalBatches` is consistent.

```bash
bun test/scripts/run-test-runner.mjs verify-coverage
```

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `LILKA_TEST_MAX_WORKERS` | `4` | Parallel batch workers |
| `LILKA_TEST_SHARD_INDEX` | `1` | 1-based shard index |
| `LILKA_TEST_SHARD_COUNT` | `1` | Total shard count |
| `LILKA_FULL_SUITE_START` | `1` | Skip batches before this 1-based index |
| `LILKA_TEST_RUNNER` | auto | `rust` forces Rust; `node` forces JS pool |
| `LILKA_TEST_TIMEOUT_MS` | `600000` | Passed through to bounded command |
| `LILKA_TEST_MAX_RSS_MIB` | `2048` | Passed through to bounded command |

Shard assignment uses a stable SHA-256 hash of each batch `id`.

### Full suite integration

`bun test/scripts/run-full-suite.mjs` uses the Rust runner when the binary exists (or when `LILKA_TEST_RUNNER=rust`). Set `LILKA_TEST_RUNNER=node` to use the JavaScript worker pool instead.

```bash
bun run test
```

This runs `build:test-runner`, then the full suite preamble (native harness build + cargo tests), manifest load/regeneration, Rust batch execution, and finally the unified mutation suite.

## Mutation testing

Mutation runs as the last stage of the full suite (unless `LILKA_TEST_RUN_MUTATION=false` or `LILKA_TEST_STAGE=sharded-only` for sharded CI jobs).

The unified entry point is `test/scripts/run-mutation-suite.mjs`. It runs, in order:

1. **TypeScript (Stryker)** — knowledge-labs targets from `test/stryker.config.mjs` (`concurrency: 4`, `timeoutMS: 120_000` per mutant). Reports: `reports/mutation/mutation.html`, `reports/mutation/mutation.json`.
2. **Native harness-fs (cargo-mutants)** — `src/infrastructure/native/harness-fs` with config in `.cargo/mutants.toml`. Reports: `reports/mutation/harness-fs/`.

Each stage is wrapped in the bounded command watchdog (`LILKA_TEST_TIMEOUT_MS`, `LILKA_TEST_MAX_RSS_MIB`).

### Commands

```bash
# Full mutation suite (Stryker + harness-fs)
bun run test:mutation

# Native harness-fs only
bun run test:mutation:native
```

`cargo mutants` must be installed for native mutation (`cargo install --locked cargo-mutants`).

### Nightly CI

`.github/workflows/mutation-nightly.yml` runs daily at 03:00 UTC (and on `workflow_dispatch`) with `LILKA_TEST_TIMEOUT_MS=1800000` and `LILKA_TEST_MAX_RSS_MIB=4096`, uploading `reports/mutation/` and `reports/test/` artifacts.
