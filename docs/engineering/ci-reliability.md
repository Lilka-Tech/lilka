# CI reliability and cost

## Decided
- Keep GitHub Free and hosted validation runners; production VPS is deploy-only.
- Work in isolated branch codex/ci-reliability from 3fa70952e.
- Main publication must follow same-SHA validation. No product or marketplace launch policy changes.
- Preserve four shards, process isolation and crash-only retry.

## Evidence before implementation
- Last failed CI: 34844888313, SHA bcd9b59d80b679f93f3f0130aaa9ee945e95d17e, Bun 1.4.0.
- Quality passed, all four shards failed. Native tests repeated in every shard.
- September Actions usage queried on 2026-09-15: $7.078834011 gross, $0 net after discounts (organization-wide).
- Local Docker client is present but daemon was unavailable at initial inspection.

## Current status
- Decided: coordinator, same-SHA gate, selective validation, immutable promotion and rollback are implemented.
- Validated: general suite on macOS and Linux; PostgreSQL/media separately; native mutation; smoke and packaged runtime on three hosted platforms at `52b5d3ed`.
- Open: final revision's hosted checks, final delivery and comparable runner consumption. Do not merge/promote this draft based on partial evidence.
- External blocker: Actions rejected artifact uploads with "Artifact storage quota has been hit". GitHub reports recalculation every 6–12 hours. No paid infrastructure or VPS CI fallback was introduced.

## Validation log
- Initial tooling tests (previous investigation): 18 passed on macOS/Bun 1.4.2.

## Implementation evidence
- Isolated Linux/Bun 1.4.0 reproduction: 12 pass / 10 fail in media tests without ffmpeg/pandoc. Installing pandoc produced 6/6 office tests green. A standalone original agents E2E passed (5 tests); the old hosted setup timeout is contention-sensitive, not a universally failing assertion.
- Clean current checkout initially failed imports: a referenced conversation migration was untracked in the original workspace. Copied that existing implementation unchanged into this branch.
- First full current macOS run: 952/1013 batches green, 61 failed. Subsequent corrections and revalidation are in progress.
- Real macOS build: renderer 857833 bytes, core 83092146, Copilot 275977741, largest installer 283694907. Unsigned local packaging; no signature claim.
- TypeScript mutation initial measurement: 280 mutants, completed in 2m42s; per-module floors recorded in mutation-baseline.json. Surviving mutants remain quality debt.
- Language-loading proposal rejected for current source: only one English catalog exists. Preserve synchronous offline fallback; measure viewer/runtime budgets instead.
- Quality baseline is measured from this clean checkout's analyzer reports. Full-suite green and final baseline review remain required before promotion.

## Stage 1 validation (2026-09-15)
- General isolated suite: 1009/1009 process batches passed on macOS/Bun 1.4.2, with no crash retry in this successful run. PostgreSQL and media are intentionally separate.
- Dedicated PostgreSQL 16: 10 tests passed, including HTTP authentication/tenant isolation, quota concurrency and migration rollback/reapply. The fixture now upgrades to the current schema after checking migration 1500.
- Real media tools: 22 tests passed with ffmpeg, Whisper and pandoc.
- Native runner: 6 Rust tests passed, including a pipe-capacity regression test for concurrent stdout/stderr draining.
- Rollback simulation on Linux passed for website and API. This uses controlled curl/docker fixtures, not production health failures.
- Native cache defect reproduced: Linux ELF was reused by macOS because the local cache keyed only source. Platform, architecture, Bun, Rust compiler, flags and build script now enter the fingerprint; copies use atomic rename.
- Native mutation baseline: Linux ARM64/Rust 1.98.1/cargo-mutants 25.3.1, 433 mutants in 3m39s: 206 caught, 213 missed, 14 unviable. Viable detection score 49.1647%; floor 49. Linux x64 hosted comparison remains open.
- Coverage baseline is measured Bun LCOV from the successful general suite. Line hits are unioned per source line. Bun emits aggregate FNF/FNH rather than function identities, so function coverage uses the maximum observed count per file (conservative across batches). This does not claim whole-program coverage.
- Production audit: 676 packages checked; no high/critical vulnerabilities (5 findings below the selected high threshold).
- New Work UI smoke verified code editing persisted on disk, message/response rendering and file attachment. The initial expanded UI exposed a nested-file external update defect and obsolete Cowork panel fixtures; subsequent corrections are recorded below. Promotion requires the full UI job.
- Type and static cleanup includes existing broken contracts, safe formatting/import sorting, removing unused internal components/dependencies, and moving shared cron formatting out of a feature directory. No analyzer threshold was raised; the moved function retains its previous diagnostic baseline under its new path.

## Hosted validation and follow-up
- Draft PR: https://github.com/Lilka-Tech/lilka/pull/43 (base `dev`). Hosted run: https://github.com/Lilka-Tech/lilka/actions/runs/35010642452, commit `52b5d3ed730f74ed2429803e100119c42eb893ef`.
- Quality, native Rust and version preparation passed. Shards 2 and 4 passed all tests; artifact upload made those jobs fail. The final `CI required` gate failed and `deliver` was skipped, as required.
- Linux/macOS/Windows all built installers and passed runtime smoke before and after packaging. Linux and Windows then correctly rejected absent initial budget files; their measurements below now establish real floors. Signing was optional under the existing policy; this is not evidence of signed artifacts.
- Bun 1.4.2 reproduction: a test sleeping 5100ms failed at 5000ms with the custom bunfig, despite its existing 30000ms setting; explicit `--timeout=30000` passed. Both batch runners now forward the existing configured budget. Search-performance assertions retain their original limits.
- Cloud image failed on optional Nest imports. The Docker build now externalizes the same optional imports as the app build. Rebuilt image ran against dedicated PostgreSQL and returned `health=ok`, `ready=ready` locally.
- cdxgen 11.11 generated an empty document for Bun. Pinned `@cdxgen/cdxgen@13.1.0` read only a copied package.json/bun.lock and generated 1515 components / 1516 dependency entries; non-empty validation remains mandatory.
- cargo-mutants rejected an unsupported `--target-dir` argument. Removing it exposed one nondeterministic caught/missed result in explicit OS-lock release. A new test keeps a cloned file descriptor alive and verifies that dropping the owner explicitly unlocks it. Full rerun: 433 mutants, 206 caught, 213 missed, 14 unviable, 49.1647%, unchanged floor 49.
- Full Linux validation after fixes: 1009/1009 batches passed as the image's unprivileged `bun` user, with PostgreSQL/media still separate. The reproduction container needed `procps`; root bypasses chmod-based denial tests, so root execution is not valid evidence for those cases. The server-workflow fixture now creates its own Git repository instead of depending on the mounted worktree's external `.git` pointer.
- Initial successful macOS coverage remains in `coverage-baselines/darwin.json`; the successful Linux measurement is in `coverage-baselines/linux.json`. Platform-only terminal sandbox paths explain the generation difference. No existing platform floor was lowered. Windows coverage baseline remains unmeasured; general hosted JS coverage runs on Linux.
- Compaction reduced the local coverage folder from about 70 MiB to 1,878,950 bytes over 2060 sources. A before/after comparison produced identical module metrics. This measures report storage, not runner-cost savings.
- Native ACP filesystem and permission protocol tests run on Linux; only the real macOS terminal sequence is conditional. Linux also verifies explicit rejection of unsupported native terminal sandbox execution.
- UI: nested-file reload regression reproduced and fixed by watching only the visible editor's parent directory. Ten editor/Work tests passed. Twenty affected chat tests passed after opening the current Activity disclosure instead of assuming expanded tools. A real Work agency smoke selected an agency, created a task, ran two steps and rendered completion.
- Legacy Cowork panel fixtures were migrated to current Work navigation and project-owned agents. Removed-panel-specific Home/End, Shift resize, synthetic legacy drag and old launcher assertions were replaced by current keyboard/pointer limits, real attachments, panel visibility, routing and persisted task history. Cancellation remains covered by agency execution tests; no product controls were added to satisfy obsolete selectors.

### Hosted bundle measurements (`52b5d3ed`)

| Platform | Initial JS bytes | Core bytes | Copilot bytes | Largest installer bytes |
| --- | ---: | ---: | ---: | ---: |
| Linux x64 | 857861 | 101563540 | 312329865 | 315449791 |
| macOS arm64 | 857861 | 83074874 | 275977741 | 283681293 |
| Windows x64 | 857866 | 107165711 | 296149967 | 244665129 |

Limits are +5% per component; existing absolute limits remain. Current floors measure the included dependencies; they do not imply that all bundle optimization opportunities have been exhausted.

### Storage and runner consumption
- Large website/API/desktop payloads upload only for main push/manual promotion. PR/dev still build and validate them, and keep small reports for seven days. Failed UI traces retain the same period.
- Bun/Electron/Cargo caches are separated from test outcomes; the mutation tool installation has its own versioned cache. Duplicate mutation setup steps were removed.
- First hosted run recorded 780 runner-seconds across four JS shards (162/191/195/232 seconds). Desktop jobs used 224 Linux, 188 macOS and 484 Windows seconds. These are wall times, not billed amounts. The jobs included failures and cold caches, so this is not an equivalent before/after comparison.
- GitHub Free cannot enforce the requested branch protection/rulesets for this private repository (API returned 403). The delivery gate blocks publication; administrative pushes/merges are not prevented by this configuration.

## Open before delivery
- Expanded UI passed locally (212/212, no retries, 8.5 minutes). The full UI job remains mandatory on main; hosted promotion remains unvalidated.
- Run final SHA through hosted Linux tests, Linux native mutation and all three desktop packages. Recheck coverage and artifact transport after the account quota clears.
- No production promotion has been performed. Real Docker API and HTTP website rollback tests passed against isolated services; this does not claim a production rollback.
- Coverage enforces per-module floors and every measured executable changed line in generation, persistence, filesystem, marketplace and billing. New changed critical files absent from LCOV fail. Bun still omits never-imported unchanged files; line execution alone is not proof of every business scenario. Mutation covers retrieval, SQLite persistence guards and native filesystem.
- Record equivalent successful runs before claiming savings. Current runs differ in workload, failures and cache state.

## Follow-up validation and decisions
- Real isolated rollback: promoted the built API image against dedicated PostgreSQL, then attempted an image returning not-ready. Promotion failed and restored the previous healthy image. A real HTTP website fixture rejected a mandatory route returning 404 and restored the previous release.
- Expanded agency suite: all 25 cases passed, including retry, dynamic skip, parallel branches, quality-gate feedback, repetitions, cancellation and sub-agencies. Fixtures now define reachable routes and a distinct terminal work step. The existing product rejects termination from a handoff step; no routing policy was changed to satisfy tests.
- Explorer regressions: the nested editor now watches its parent; Git badges refresh when returning from an external commit; the compact toolbar no longer clips clickable search results. Each failure was reproduced before its correction. Six targeted explorer/search cases passed across focused runs.
- Changed-line coverage found the untested team-leader forwarding path; a regression test now checks objective/task order, active project/conversation scope and cancellation signal forwarding. Current changed critical lines pass against the original checkout base.
- Persistence mutation measured 58 mutants: integrity 76.67% (floor 76), vector extension 57.14% (floor 57). Expanded TypeScript run measured 338 mutants across five files and passed every existing/new per-file floor. Mutation selection now limits retrieval/persistence work to impacted modules, with full fallback for shared changes or no base.
- Updated four-shard duration history from the successful 1009-batch Linux run. This is a scheduling input, not an estimate of billed savings.
- Superseded validation is cancelled per job, including main; delivery keeps its independent non-cancelling serialization. Cancelling an entire workflow could interrupt promotion and is intentionally avoided.
- JUnit summaries report actual test counts, failures, skips and reported duration for JS, PostgreSQL, media and UI. Process-batch summaries retain crash retry attempts separately.
- Inspected PDF, spreadsheet, Word, presentation and Markdown viewer strategies: all already use lazy imports. The only bundled translation catalog is English; no speculative language split was introduced.

- Final local expanded UI: 212/212 passed on fresh servers with CI mode and zero retries (8.5 minutes). The full UI stage has a 20-minute process budget versus 10 minutes for smoke; the per-test 60-second limit is unchanged. This accounts for the measured complete workload, not assertion retries.
- Final local checks: typecheck, lint, Knip, dependency rules, React Doctor 100, NestJS Doctor 94 and Fallow 66.1 passed without weakening floors; 43 CI-control tests passed. Linux follow-up tests also passed as a non-root user.
- Git rename regression test verifies both source and destination areas are selected. Missing/malformed impact outputs fail the final gate rather than silently exempting jobs.
- Same local commands now include native runner tests, PostgreSQL coverage before the coverage gate and validated SBOM generation. Account artifact quota still requires a hosted rerun result before any delivery claim.

## Hosted follow-up at `5c1fdc374`
- Run: https://github.com/Lilka-Tech/lilka/actions/runs/35017807253. Quality, native tests, website and audit/SBOM passed. PostgreSQL (10), media (22), real API image readiness/rollback and three desktop builds/runtime/budgets passed their validation steps; report uploads still hit the account quota.
- The fourth shard reproduced an actual search regression under concurrent load: warm queries reached 3.64 seconds against the existing 2-second budget. The fuzzy matcher repeated identical token comparisons. Deduplicating tokens preserves boolean matching and eliminated redundant work; all seven integration cases passed. Four simultaneous copies constrained to two Linux CPUs then passed with every query between 351 and 691 ms. Thresholds were not raised.
- The UI smoke reloaded directly into an agent URL and asserted the composer before cold startup completed. It now uses the existing readiness helper and selects the agent through Work, matching the validated UI flow.
- The complete UI also passed 212/212 under the CI process/memory watchdog (8.3 minutes).
- Cache correction: Bun package downloads and Electron downloads have separate keys; only desktop packaging restores Electron. The pinned cargo-mutants binary is saved immediately after successful installation, so a later test/report failure cannot force another installation.
- Mutation compilation explicitly enables Cargo incremental compilation, matching the locally validated runs. The Rust setup action otherwise exports `CARGO_INCREMENTAL=0`; test results remain uncached. Hosted timing comparison is pending.

- At `4019f908e`, the hosted Work smoke and optimized search passed. One unrelated plugin-integrity fixture exposed nondeterministic recursive directory enumeration: the same paths arrived in a different order. Both snapshots are now sorted before equality comparison; all four integration cases passed on Linux. File-preservation assertions and marketplace policy remain unchanged.
