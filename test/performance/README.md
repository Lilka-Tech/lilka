# Lilka Performance & Quality Harness

A self-contained toolkit under `test/performance/` for collecting **RAM/CPU
metrics**, running **micro** and **macro** benchmarks, detecting **memory
leaks**, running **load/concurrency** sweeps, and scoring **evals** — so we can
find where Lilka can be improved with evidence instead of guesswork.

> This harness is measurement-only. It does **not** modify `src`. It imports real
> Lilka code (via the `@/` path alias) and exercises it; if a target's signature
> changes, the import fails loudly, which keeps the harness honest.

## TL;DR

```bash
# Cheap, deterministic suites (safe to run anywhere, seconds):
bun run test:bounded -- bun test/performance/run-all.mjs

# Add the heavier stack-level suites (bootstrap, load, leak):
bun run test:bounded -- bun test/performance/run-all.mjs --all

# Individual suites:
bun run test:bounded -- bun test/performance/micro/pure-functions.bench.mjs
bun run test:bounded -- bun test/performance/micro/schema-validation.bench.mjs
bun run test:bounded -- bun test/performance/micro/git-parsing.bench.ts
bun run test:bounded -- bun test/performance/micro/project-snapshot.bench.ts
bun run test:bounded -- bun test/performance/eval/deterministic.eval.ts
bun run test:bounded -- bun test/performance/client/render.bench.tsx
bun run test:bounded -- bun test/performance/macro/server-macro.bench.ts
bun run test:bounded -- bun test/performance/macro/trpc-procedure.bench.ts
bun run test:bounded -- bun test/performance/load/concurrency.bench.ts
bun run test:bounded -- bun --smol test/performance/memory/leak-detection.ts
```

Reports (JSON + Markdown) are written to `test/performance/reports/`
(git-ignored). Baselines live in `test/performance/baselines/` (tracked).

## Why these test types

| Type | Question it answers | Where the cost shows up in Lilka |
| --- | --- | --- |
| **Microbench** | How fast is a hot pure function, per op? | Redaction, git-branch sanitizing, mime resolution, tool digest, Zod validation, **git porcelain parsing**, **project-snapshot serialize/validate** — run on every request/tool-call/git refresh/sync. |
| **Macrobench** | How costly is the wired stack (bootstrap + a request + a domain use-case + **a tRPC procedure**)? | Server cold start, Fastify+Nest round-trip, TypeORM read/write throughput, tRPC query/mutation cost. |
| **Client render** | How costly is the React render/reconciliation path? | Large lists in the renderer (conversation sidebar), re-render on prop change. |
| **Memory leak** | Does repeating an operation retain memory unboundedly? | Long dev sessions and boot/shutdown churn (the existing `diagnose-dev-memory` observes this at the process level). |
| **Load / concurrency** | Where does throughput saturate and tail latency blow up? | Concurrent tRPC/HTTP handling on the local backend. |
| **Eval (deterministic)** | Did a pure evaluator's behavior change? | Quality gate verdicts, branch-name normalization, secret redaction. |
| **Eval (live-LLM, opt-in)** | Is a model-backed evaluator still good enough? | Memory extraction/consolidation (nondeterministic; budgeted, manual). |

## Directory layout

```
test/performance/
├── README.md                     ← this file
├── run-all.mjs                   ← orchestrator (bounded child processes)
├── lib/                          ← shared, dependency-free utilities
│   ├── stats.mjs                 ← percentiles, stddev, CoV, linear regression
│   ├── resource-sampler.mjs      ← process.memoryUsage/cpuUsage, ps group RSS, forceGc
│   ├── bench-runner.mjs          ← warmup + measure + CPU/mem attribution
│   ├── reporters.mjs             ← JSON + Markdown report writers
│   ├── baseline.mjs              ← capture baseline + noise-aware regression diff
│   ├── eval-runner.mjs           ← classification / transform / safety scoring
│   └── args.mjs                  ← tiny CLI flag parser
├── fixtures/
│   ├── git-porcelain.mjs         ← synthetic `git status` output at scale
│   └── project-snapshot.ts       ← scalable valid ProjectSnapshot v8 builder
├── micro/
│   ├── pure-functions.bench.mjs  ← redaction, git-branch, mime, path, digest, quality-gate
│   ├── schema-validation.bench.mjs ← Zod safeParse hot path
│   ├── git-parsing.bench.ts      ← GitStatusPorcelainParser at repo scale + prefix pipeline
│   └── project-snapshot.bench.ts ← snapshot v8 serialize / redact / validate
├── macro/
│   ├── macro-harness.ts          ← boots the in-memory NestApp + measures bootstrap
│   ├── macro-app.ts              ← glob-free NestApp bootstrap (brace-expansion workaround)
│   ├── server-macro.bench.ts     ← bootstrap dist + HTTP + use-case throughput
│   └── trpc-procedure.bench.ts   ← real tRPC client: query/mutation procedure cost
├── client/
│   └── render.bench.tsx          ← React render/re-render cost (happy-dom + react-dom)
├── memory/
│   └── leak-detection.ts         ← post-GC heap slope for pure ops + app cycles
├── load/
│   └── concurrency.bench.ts      ← closed-loop concurrency sweep + saturation
├── eval/
│   ├── datasets/                 ← committed golden datasets (JSON)
│   ├── deterministic.eval.ts     ← scores pure evaluators against golden data
│   └── live-llm.eval.ts          ← opt-in scaffolding for model-backed evals
├── baselines/                    ← committed baseline snapshots (tracked)
└── reports/                      ← generated JSON/Markdown reports (git-ignored)
```

## Suites in detail

### Microbenchmarks (`micro/`)

Pure, CPU-bound, deterministic. Each case is warmed up (JIT settle), then
measured over a fixed iteration count. Reports per-op latency percentiles,
ops/sec, coefficient of variation (CoV), CPU%, and heap delta.

- `pure-functions.bench.mjs` — real targets: `summarizeToolArgs`,
  `redactSecrets`, `summarizeCommandWithArgs`, `sanitizeGitBranchName`,
  `suggestBranchNameFromTitle`, `prefixGitStatusEntries`, `MimeHelper`,
  `PathHelper.expandUserHome`, `customToolDigest`, `QualityGateEvaluator.evaluate`.
- `schema-validation.bench.mjs` — `ToolArtifactV1Schema` / `ToolPackArtifactV1Schema`
  `safeParse` (valid + invalid) and `canonicalToolArtifactValue`.
- `git-parsing.bench.ts` — `GitStatusPorcelainParser.parse` across scales
  (100/1k/5k entries), both wire formats (NUL-terminated + line-delimited),
  quoted paths, and the combined parse→`prefixGitStatusEntries` pipeline. Uses
  synthetic porcelain from `fixtures/git-porcelain.mjs`, so it models large /
  monorepo checkouts without a real repo.
- `project-snapshot.bench.ts` — schema v8 hot path: `projectSnapshotByteLength`,
  `JSON.stringify`/`parse`, `redactProjectSnapshotValue`, and
  `ProjectSnapshotSchema.parse` (preprocess redaction + migration + validate)
  across small/medium/large fixtures from `fixtures/project-snapshot.ts`.

```bash
bun run test:bounded -- bun test/performance/micro/pure-functions.bench.mjs --iterations=5000
bun run test:bounded -- bun test/performance/micro/git-parsing.bench.ts --scales=100,1000,10000
bun run test:bounded -- bun test/performance/micro/project-snapshot.bench.ts
bun run test:bounded -- bun test/performance/micro/pure-functions.bench.mjs --update-baseline
bun run test:bounded -- bun test/performance/micro/pure-functions.bench.mjs --fail-on-regression
```

### Macrobenchmarks (`macro/`)

Boots an in-memory app equivalent to the e2e suite (NestJS + Fastify + TypeORM
sqlite `:memory:`) and measures three things:

1. **Cold bootstrap** latency distribution over N boots + RSS delta per boot.
2. **HTTP round-trip** against the real `/health` route via `fetch`.
3. **Use-case throughput**: `CreateProviderUseCase` (insert) and
   `QueryProvidersUseCase` (select) against sqlite.

> **Why `macro/macro-app.ts` instead of the shared `createE2EApp`.** Two
> app-boot blockers existed under Bun (both now fixed at the repo level):
>   1. TypeORM's `entities` glob → minimatch@9 → `brace-expansion.default` threw,
>      because the repo pinned brace-expansion@5 (ESM, no `default`). Fixed with a
>      **version-scoped nested override** `"minimatch@9>brace-expansion": "^2.0.2"`
>      in `package.json`, which returns brace-expansion@2 to the minimatch@9 that
>      TypeORM/glob use, while keeping @5 everywhere else (CVE fix preserved).
>   2. `moduleRef.createNestApplication()` defaulted to `@nestjs/platform-express`
>      (not installed — the app is Fastify). Fixed by passing `FastifyAdapter`
>      explicitly in the shared `test/e2e/lilka/setup.ts`.
>
> `macro-app.ts` still exists because it mounts the real `DesktopHealthController`
> (so `/health` returns 2xx for the HTTP/load benches) and registers entities via
> `autoLoadEntities` only — a self-contained, glob-free boot. With the repo fixes
> in place it is equivalent to `createE2EApp`, just with the health route wired.



```bash
bun run test:bounded -- bun test/performance/macro/server-macro.bench.ts \
  --boots=5 --http-iterations=500 --usecase-iterations=500
```

`trpc-procedure.bench.ts` drives **real tRPC procedures** through the official
`@trpc/client` (`httpLink` to the in-memory `/trpc`, the same path the renderer
uses) — measuring per-procedure cost including input/output Zod validation and
JSON encoding, for both queries (`queryProviders`, `queryUserSettings`) and a
mutation (`createProvider`). This is heavier and more representative than the raw
`/health` route in the server macrobench.

```bash
bun run test:bounded -- bun test/performance/macro/trpc-procedure.bench.ts \
  --query-iterations=500 --mutation-iterations=300
```

### Client render (`client/`)

`render.bench.tsx` mounts a **real Lilka component** (`ConvItem`, the
conversation sidebar row) via `happy-dom` + `react-dom/client` + `act` — the same
setup as the client unit tests — and measures initial mount of a large list,
re-render/reconciliation on prop change, and teardown. It isolates component
render cost in a fast headless environment, complementing the CDP-based
`workspace-navigation-performance-smoke.mjs` which measures full Electron
route-to-paint end-to-end.

```bash
bun run test:bounded -- bun test/performance/client/render.bench.tsx --rows=500 --rerender-iterations=100
```

### Memory-leak detection (`memory/`)

Repeats an operation for many iterations, forces GC at checkpoints, and fits a
linear regression to the **post-GC** heap series. A flat post-GC line = healthy;
a positive slope with high r² = suspected leak. Also runs app boot/shutdown
cycles to catch handle/listener/module leaks in the wired stack.

Run with an exposed GC so the post-GC series is meaningful:

```bash
bun run test:bounded -- bun --smol test/performance/memory/leak-detection.ts        # Bun.gc
# or
node --expose-gc test/performance/memory/leak-detection.ts  # global.gc
```

Without an exposed GC it still runs but reports `gc unavailable` and downgrades a
positive slope to `inconclusive`.

### Load / concurrency (`load/`)

A closed-loop generator: `concurrency` workers fire requests back-to-back for a
fixed duration against the in-memory backend. Sweeps multiple concurrency levels
and estimates the **saturation point** (where added concurrency stops improving
throughput while tail latency climbs).

```bash
bun run test:bounded -- bun test/performance/load/concurrency.bench.ts \
  --levels=1,4,16,64,128 --duration-ms=3000
```

### Evals (`eval/`)

- **Deterministic** (`deterministic.eval.ts`): scores pure evaluators against
  committed golden datasets. Expected metric is `1.0`; any drop is a real
  regression. Shapes: classification (quality-gate verdict), transform
  (branch-name normalization), safety (redaction leak check).
- **Live-LLM** (`live-llm.eval.ts`): opt-in scaffolding for model-backed
  evaluators (memory extraction/consolidation). **Skipped by default** — it
  would spend provider tokens. Enable with `LILKA_EVAL_LIVE=true`.

```bash
bun run test:bounded -- bun test/performance/eval/deterministic.eval.ts --fail-under=1.0
LILKA_EVAL_LIVE=true bun test/performance/eval/live-llm.eval.ts
```

> The golden datasets encode current expected behavior. On the very first run,
> verify the `expected` values against the live helper output and adjust any that
> reflect an intentional design choice rather than a bug — then commit them as
> the reference. After that, treat mismatches as regressions.

## Baselines & regression detection

A **baseline** is a committed JSON snapshot of a suite's headline metrics
(ops/sec, p95, CoV). Comparison is **noise-aware**: a case is only flagged as a
regression when the delta exceeds both the tolerance (default ±15–20%) **and** the
measured coefficient of variation, so jitter is not reported as a regression.

```bash
# Capture / refresh a baseline (explicit — never automatic):
bun run test:bounded -- bun test/performance/micro/pure-functions.bench.mjs --update-baseline

# Fail CI when a regression is detected:
bun run test:bounded -- bun test/performance/micro/pure-functions.bench.mjs --fail-on-regression
```

## Safety & good measurement hygiene

- **Always guard heavy suites with the watchdog**: `bun run test:bounded -- <cmd>`.
  It terminates the process group on `LILKA_TEST_TIMEOUT_MS` (default 10 min) or
  `LILKA_TEST_MAX_RSS_MIB` (default 2048 MiB). `run-all.mjs` does this for you for
  the heavy suites.
- After running stack-level suites, check for orphaned `bun`, Electron, Vite and
  Lilka server processes (per `AGENTS.md`). The macro/load/memory suites close
  the app and `process.exit` on a short timer to avoid lingering handles.
- Benchmarks are only as trustworthy as they are stable. Treat any case with
  **CoV > ~10%** as noisy — increase `--iterations`, close background apps, and
  pin CPU frequency if you can. Compare runs from the same machine/runtime; the
  `environment` block in every report records runtime, platform, arch and cores.
- Numbers are **relative**, not absolute SLAs. Use them to compare a change
  against a baseline on the same host, and to find the biggest offenders to
  optimize first.

## Interpreting a report

Each suite writes `reports/<label>-<timestamp>.json` (full data) and
`.md` (summary + regression check). Read them as:

- **ops/sec ↑ better, latency/CoV ↓ better** for benches.
- **slope KiB/iter ≈ 0** for memory (with `verdict: ok`); a `suspected-leak`
  verdict means positive slope + high r² + GC available.
- **saturation concurrency** for load: adding workers past this point mostly
  grows tail latency.
- **metric = 1.0 / verdict pass** for deterministic evals; anything else lists
  the exact mismatching cases so you can triage immediately.

## What to add next (ideas)

- Full Electron client route-to-paint is already covered by
  `test/scripts/workspace-navigation-performance-smoke.mjs` (route-to-paint, long
  tasks over CDP) and the soak test — a natural companion to the headless
  `client/render.bench.tsx` here.
- More tRPC procedures in the procedure macrobench (agencies/tasks/messages) and
  larger payloads to probe serialization cost per router.
- Streaming/subscription procedures (tasks, terminal, messages) — measure
  time-to-first-chunk and sustained chunk throughput rather than request latency.
- Wire the live-LLM eval against a budgeted local model to score memory
  extraction quality over a golden conversation set.

## Review integration on dev

All orchestrated suites run through the bounded watchdog. A missing/incompatible baseline is inconclusive and fails `--fail-on-regression`; existing baselines are historical measurements, not acceptance thresholds across hosts. A normal run validates execution and records measurements, not a performance improvement. Per-operation CoV describes within-run dispersion, not confidence across independent runs.

The macro app uses only providers, models and user-settings by default. Its bootstrap time is not full Lilka/Electron startup. Happy DOM measures React work without browser layout/paint. Snapshot parse cases include structuredClone overhead. The optimization plan is historical hypotheses; do not remove redaction or validation based on these probes.

Live LLM evaluation remains unimplemented: disabled mode skips; explicitly enabled mode exits 2. No provider calls are performed. Load exits nonzero on HTTP/request failures.
