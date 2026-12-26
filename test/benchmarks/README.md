# Lilka Harness Benchmarks

Reproducible, apples-to-apples benchmarking infrastructure for evaluating production Lilka (`lilka-meta`: `lilkagent` with pure progressive discovery, Code Mode, and the natively seeded `Lilka Harness Engineer` skill) against peer coding harnesses (`claude-code`, `goose`, `opencode`, `codex`, `gemini-cli`, `aider`, `openhands`, `cline`, `dsh`, and `cursor-cli`) across three complementary layers.

## Evaluation Architecture

1. **Layer 1 — Harbor Single-Task Benchmarks (`test/benchmarks/harbor/`)**
   - Standardized container evaluations on `terminal-bench@2.0`, `swebenchpro@1.0`, `featurebench-lite@1.0`, and `swe-bench-verified`.
   - `lilka_agent.py` runs production `lilka run` (`lilka-meta`, progressive discovery) with `--output ndjson` and `--trace-out /logs/agent/lilka-trace.json`, translating the canonical trace schema into Harbor `AgentContext` token/USD metrics, ATIF-v1.4 `trajectory.json`, and `lilka_meta` self-authoring telemetry.
   - `dsh_agent.py` evaluates `@deepseek-ai/dsh` on the exact same provider, model, and `--base-url` endpoint and emits the identical normalized metric structure.
2. **Layer 2 — Stateful Multi-Task Amortization (`test/benchmarks/suites/stateful/runner.ts` & `test/benchmarks/adapters/multi-harness-runner.ts`)**
   - Executes ordered task sequences `t = 1..N` inside one persistent workspace per harness, preserving each harness's native persistence surface symmetrically:
     - Lilka (`lilka-meta`): `.agents/`
     - Claude Code (`claude-code`): `CLAUDE.md`, `.claude/`
     - Codex (`codex`): `AGENTS.md`
     - OpenCode (`opencode`): `AGENTS.md`, `.opencode/`
     - Gemini CLI (`gemini-cli`): `.gemini/`
     - Aider (`aider`): `.aider.conf.yml`
     - Goose (`goose`): `.goose/`
     - OpenHands (`openhands`): `.openhands/`
     - Cline (`cline`): `.clinerules/`
     - Cursor CLI (`cursor-cli`): `.cursor/rules/`
     - DSH (`dsh`): `.dsh/`
   - Runs deterministic verifiers after each task, records git diffs and forbidden-path checks, and outputs per-step `t = 1..N` amortization records.
3. **Layer 3 — Multi-Constraint Invariants (`test/benchmarks/suites/invariants/runner.ts`)**
   - Evaluates deterministic constraints (`command`, `forbidden_paths`, `required_files`, `json_schema`) against a workspace without short-circuiting.
   - Detects **false-positive completions** (the agent exited 0 or claimed completion while one or more invariants failed).

## Baseline Caching Registry (`test/benchmarks/baselines/`)

Unchanged competitor baselines are stored under `test/benchmarks/baselines/<suiteId>/<model>/<harness>.json` and managed by `test/benchmarks/adapters/baseline-cache.ts`:

- **Default behavior (`--use-baselines`, default `true`)**: `multi-harness-runner.ts` and `run-harbor-suite.ts` automatically load cached runs for any non-`lilka-meta` harness with sufficient matching tasks (`>= maxTasks`) instead of re-executing unchanged competitor harnesses, logging `[bench] cache-hit harness=<h> suite=<s> model=<m> runs=<n>`.
- **Automatic write-through**: whenever a non-`lilka-meta` harness executes fresh (cache miss or `--force-rerun`), its verified runs are saved to `test/benchmarks/baselines/<suiteId>/<model>/<harness>.json`.
- **`lilka-meta` always runs fresh**: Lilka itself is never served from or persisted into the baseline cache so every benchmark iteration measures current Lilka code.
- **Bypassing cache**: pass `--force-rerun` or `--no-cache` (or `--use-baselines false`) to re-execute all requested harnesses.

## Apples-to-Apples Methodology

- **Cohort Separation (`test/benchmarks/config.yaml`)**:
  - `controlled_same_model`: `lilka-meta`, `claude-code`, `goose`, `opencode`, `codex`, `gemini-cli`, `aider`, `openhands`, `cline`, and `dsh` share identical model, provider, base URL, and container limits.
  - `end_to_end_product`: `cursor-cli` is reported in a separate section because it couples harness orchestration, indexing, and routing.
- **Cache-Aware USD Pricing**:
  - Both Python adapters and `test/benchmarks/analyze.ts` compute effective USD using `test/benchmarks/config.yaml`:
    - `uncachedInput = max(0, inputTokens - cachedInputTokens - cacheWriteTokens)`
    - `usd = (uncachedInput * input_per_1m + cachedInputTokens * cache_read_per_1m + cacheWriteTokens * cache_write_per_1m + max(outputTokens, reasoningTokens) * output_per_1m) / 1_000_000`
- **Production Seeded Harness Skill (`src/server/lilka/skills/outbound/seed/harness-engineer.skill.ts`)**:
  - `lilkagent` natively receives the production `Lilka Harness Engineer` skill in `lilka-meta` runs (no separate benchmark-only `--skills-dir` override), kept strictly free of benchmark or dataset leakage terms.

## Quickstart

### 1. Container Runtime Installation (Harbor)

`test/benchmarks/harbor/install-lilka.sh.j2` installs `lilka-cli-linux-<arch>.tar.gz` into `/opt/lilka-cli`, symlinks `/usr/local/bin/lilka`, configures Bun (or uses pre-bundled Bun when `LILKA_CLI_INCLUDE_BUN=1`), sets `LILKA_DISABLE_BACKGROUND_MODEL_SYNC=true` and `LILKA_DISABLE_DEFAULT_HOOKS=true`, and pre-warms `/opt/lilka-data` and `/opt/lilka-agents` via `lilka bootstrap`.

Linux x64/arm64 and macOS arm64 CLI tarballs are built and smoke-tested by `.github/workflows/cli-runtime-release.yml`.

### 2. Layer 2 Multi-Harness & Stateful Runners

```bash
# Multi-harness Layer 2 run (loads cached competitor baselines, runs lilka-meta fresh)
bun run test/benchmarks/adapters/multi-harness-runner.ts \
  --suite hard-stateful \
  --harnesses lilka-meta,claude-code,goose,opencode,codex,gemini-cli,aider \
  --model gemini-3-flash-preview \
  --report-name hard-bench-next

# Dry-run single stateful suite without calling external APIs
bun run test/benchmarks/suites/stateful/runner.ts \
  --suite path/to/stateful-suite.json \
  --harness lilka-meta \
  --provider anthropic \
  --model claude-sonnet-4-5 \
  --dry-run \
  --out test/benchmarks/results/layer2-lilka-meta.json
```

### 3. Layer 3 Invariant Verifier

```bash
bun run test/benchmarks/suites/invariants/runner.ts \
  --suite test/benchmarks/suites/invariants/sample-suite.json \
  --workspace /path/to/workspace \
  --trace /path/to/lilka-trace.json \
  --out test/benchmarks/results/layer3-invariants.json
```

### 4. Aggregate Analysis & Report Generation

```bash
bun run test/benchmarks/analyze.ts \
  --input test/benchmarks/results \
  --config test/benchmarks/config.yaml \
  --out-dir test/benchmarks/reports
```

Generates `test/benchmarks/reports/summary.json`, `test/benchmarks/reports/report.md`, and `test/benchmarks/reports/dashboard.html` with `pass@1`, `pass^k`, invariant violation rate, false-positive completion rate, cache-aware USD, `firstTurnInputTokens`, Self-Authoring ROI, Pareto frontier analysis, and Layer 2 amortization curves.

## Running Automated Tests

```bash
# TypeScript benchmark infrastructure & baseline cache tests
bun --config=src/infrastructure/repo/configs/bunfig.toml test \
  test/unit/benchmarks/benchmark-infra.test.ts \
  test/unit/benchmarks/gemini-protocol-bridge.test.ts \
  test/unit/benchmarks/harbor-suite-and-harnesses.test.ts \
  test/unit/benchmarks/baseline-cache.test.ts \
  test/unit/benchmarks/hard-stateful.test.ts \
  test/unit/benchmarks/hard-stateful-v2.test.ts

# Python Harbor adapter tests (stdlib unittest, no external deps)
python3 -B -m unittest discover -s test/benchmarks/harbor/tests -v

# Biome lint & format check
bunx biome check --diagnostic-level=error --config-path src/infrastructure/repo/configs/biome.json test/benchmarks/ test/unit/benchmarks/
```
